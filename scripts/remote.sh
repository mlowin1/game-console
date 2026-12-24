# Executed by bash on the Linux target. Standard input carries only the archive.
set -euo pipefail
umask 077
root="$HOME/.local/share/finalform-test"
unit=finalform-test.service

check() {
  [[ $(uname -s) == Linux && $EUID != 0 ]] || { echo "Use a non-root Linux desktop account"; exit 1; }
  for tool in node npm tar flock systemctl systemd-run journalctl; do
    command -v "$tool" || exit 1
  done
  node -e 'if (Number(process.versions.node.split(".")[0]) < 24) throw Error("Use Node 24 or newer")'
  systemctl --user show-environment | grep -E '^(DISPLAY|WAYLAND_DISPLAY)=.+' ||
    { echo "Sign in to the Linux desktop and import its display into systemd --user."; exit 1; }
  echo "Ready: $(uname -m), Node $(node -v)"
}

case "$1" in
  check) check; exit ;;
  logs) exec journalctl --user -u "$unit" -n 80 -f ;;
  diagnostics) uname -smr; df -h "$HOME"; node -v; npm -v; systemctl --user show "$unit" -p ActiveState -p Result -p MainPID; exit ;;
  status) readlink "$root/current" || true; exec systemctl --user status "$unit" --no-pager ;;
  login)
    # The desktop may still be exporting its display to the user manager.
    for ((waited=0; waited<30; waited++)); do
      if systemctl --user show-environment | grep -Eq '^(DISPLAY|WAYLAND_DISPLAY)=.+'; then break; fi
      sleep 1
    done
    ((waited < 30)) || exit 1
    ;;
  deploy|stage|apply|restart|rollback) check ;;
  *) exit 2 ;;
esac

mkdir -p "$root/releases"
exec 9>"$root/lock"
flock -n 9 || { echo "Exit the console session or wait for the current update"; exit 1; }
old=$(readlink "$root/current" || true)

start() {
  local dir=$1 token
  token="$(basename "$dir")-$$-$RANDOM"
  systemctl --user stop "$unit" 2>/dev/null || true
  systemctl --user reset-failed "$unit" 2>/dev/null || true
  # Native Wayland can ignore focus() after Discord takes the foreground.
  # Select XWayland only when the desktop exports both display protocols.
  set -- .
  local displays
  displays=$(systemctl --user show-environment | grep -E '^(DISPLAY|WAYLAND_DISPLAY)=.+' || true)
  if grep -q '^DISPLAY=' <<< "$displays" && grep -q '^WAYLAND_DISPLAY=' <<< "$displays"; then
    set -- --ozone-platform=x11 .
  fi
  systemd-run --user --collect --unit="$unit" --working-directory="$dir" \
    --setenv="FINALFORM_RELEASE=$token" --setenv=GAME_CONSOLE_MODE=1 \
    --setenv="PATH=$PATH" --property=PartOf=graphical-session.target --property=Restart=on-failure --property=RestartSec=3 \
    "$dir/node_modules/electron/dist/electron" "$@" || return 1
  for ((i=0; i<45; i++)); do
    if [[ -f "$dir/.ready" && $(cat "$dir/.ready") == "$token" ]] &&
       systemctl --user is-active --quiet "$unit"; then
      sleep 2
      systemctl --user is-active --quiet "$unit" && return 0
    fi
    sleep 1
  done
  return 1
}

case "$1" in
  deploy|stage)
    target=$(mktemp -d "$root/releases/$(date -u +%Y%m%dT%H%M%SZ)-XXXXXX")
    cd "$target"
    tar -xzf -
    if [[ -n "$old" && -x "$old/node_modules/electron/dist/electron" ]] &&
       cmp -s package-lock.json "$old/package-lock.json" && node -e '
         const a = require("./package.json"), b = require(process.argv[1])
         for (const k of ["dependencies","devDependencies","optionalDependencies","overrides"])
           if (JSON.stringify(a[k]) !== JSON.stringify(b[k])) process.exit(1)
       ' "$old/package.json"; then
      ln -s "$(readlink -f "$old/node_modules")" node_modules
    else
      deps=$(mktemp -d "$root/deps-XXXXXX")
      cp package*.json "$deps/"
      (
        cd "$deps"
        npm ci --include=dev --ignore-scripts --no-audit --no-fund
        node node_modules/electron/install.js
      )
      ln -s "$deps/node_modules" node_modules
    fi
    if [[ "$1" == stage ]]; then
      [[ -f "$old/scripts/updates.sh" && -f dist/index.html && -f electron/main.cjs ]]
      find dist electron scripts public package*.json -type f -print0 | sort -z | xargs -0 sha256sum > .manifest
      basename "$target" > "$old/.pending.tmp"
      mv -f "$old/.pending.tmp" "$old/.pending"
      echo "Staged: $target"
      exit 0
    fi
    ;;
  login)
    # Under the deployment lock, a second login must never interrupt play.
    if systemctl --user is-active --quiet "$unit"; then exit 0; fi
    target=$old
    ;;
  restart|apply) target=$old ;;
  rollback) target=$(readlink "$root/previous" || true) ;;
esac
if [[ "$1" == login || "$1" == restart || "$1" == apply ]]; then
  if [[ -f "$old/scripts/updates.sh" ]]; then
    source "$old/scripts/updates.sh"
    select_update "$1" "${2:-}"
  fi
  if [[ "$1" == apply && "${target:-}" == "$old" ]]; then exit 1; fi
fi
[[ -n "${target:-}" && -x "$target/node_modules/electron/dist/electron" ]] ||
  { echo "No usable release for $1"; exit 1; }

if ! start "$target"; then
  echo "Startup failed for $target"
  journalctl --user -u "$unit" -n 25 --no-pager || true
  systemctl --user stop "$unit" || true
  if [[ -n "$old" && "$old" != "$target" ]]; then
    echo "Restoring $old"
    start "$old" || echo "Recovery failed. Check console:logs."
  fi
  exit 1
fi
if [[ -n "$old" && "$old" != "$target" ]]; then
  if [[ -f "$old/scripts/updates.sh" ]]; then
    source "$old/scripts/updates.sh"
    promote_update
    rm -f "$old/.pending"
  else
    ln -sfn "$old" "$root/previous"
    ln -sfn "$target" "$root/current"
  fi
else
  ln -sfn "$target" "$root/current"
fi
echo "Healthy: $target"
