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
  deploy|restart|rollback) check ;;
  *) exit 2 ;;
esac

mkdir -p "$root/releases"
exec 9>"$root/lock"
flock -n 9 || { echo "Another update is in progress"; exit 1; }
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
    --setenv="PATH=$PATH" --property=Restart=on-failure --property=RestartSec=3 \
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
  deploy)
    target=$(mktemp -d "$root/releases/$(date -u +%Y%m%dT%H%M%SZ)-XXXXXX")
    cd "$target"
    tar -xzf -
    if [[ -n "$old" && -x "$old/node_modules/electron/dist/electron" ]] &&
       cmp -s package-lock.json "$old/package-lock.json" && cmp -s package.json "$old/package.json"; then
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
    ;;
  restart) target=$old ;;
  rollback) target=$(readlink "$root/previous" || true) ;;
esac
[[ -n "$target" && -x "$target/node_modules/electron/dist/electron" ]] ||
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
  ln -sfn "$old" "$root/previous"
fi
ln -sfn "$target" "$root/current"
echo "Healthy: $target"
