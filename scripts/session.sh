#!/bin/bash
# Runs as the signed-in user, never as the display manager.
set -euo pipefail
umask 077
root="$HOME/.local/share/finalform-test"
cd "$root/current"
electron="$PWD/node_modules/electron/dist/electron"
unset FINALFORM_PREVIEW_DISPLAY FINALFORM_PREVIEW_AUTHORITY
mode=${1:-login}
case "$mode" in
  login) unset DISPLAY WAYLAND_DISPLAY XAUTHORITY ;;
  --preview|--check) ;;
  *) exit 2 ;;
esac
command -v Xwayland >/dev/null || { echo "Xwayland required" >&2; exit 1; }
backend=
if command -v gamescope >/dev/null; then
  devices=$(timeout 8 vulkaninfo --summary 2>/dev/null || true)
  if grep -Eq 'deviceType.*(DISCRETE_GPU|INTEGRATED_GPU|VIRTUAL_GPU)' <<<"$devices"; then
    backend=gamescope
  fi
fi
weston=weston
if [[ -z "$backend" ]]; then
  if command -v weston >/dev/null; then
    backend=weston
  elif [[ -x "$root/bin/weston" ]]; then
    weston="$root/bin/weston"
    backend=weston
  fi
fi
if [[ -z "$backend" ]]; then
  echo "Install Gamescope with hardware Vulkan and vulkan-tools, or Weston for compatibility." >&2
  exit 1
fi
[[ -x "$electron" && -f dist/index.html ]] || { echo "Incomplete release" >&2; exit 1; }
echo "FinalForm session: $backend"
if [[ "$mode" == --check ]]; then exit 0; fi
if (( EUID == 0 )); then exit 1; fi
# Hold the deployment lock in the parent only, never in games or stores.
exec 9>"$root/lock"
flock -n 9 || { echo "Deployment or console session in progress" >&2; exit 1; }
if systemctl --user is-active --quiet finalform-test.service; then
  echo "Close the desktop launcher before starting a session." >&2
  exit 1
fi
old=$(readlink "$root/current")
source "$old/scripts/updates.sh"
select_update login
export GAME_CONSOLE_MODE=1 FINALFORM_SESSION="$backend"
run_session() (
  cd "$1"
  electron="$1/node_modules/electron/dist/electron"
  export XDG_CURRENT_DESKTOP=FinalForm
  client=("$electron" --ozone-platform=x11 .)
  if [[ "$backend" == gamescope ]]; then
    gamescope -- "${client[@]}" 9>&-
  else
    # Keep X11 game windows and the launcher under Weston's kiosk shell.
    # Keep a visible host window independent of the game's fullscreen changes.
    preview=()
    if [[ "$mode" == --preview && -n "${DISPLAY:-}" ]]; then
      export FINALFORM_PREVIEW_DISPLAY="$DISPLAY" FINALFORM_PREVIEW_AUTHORITY="${XAUTHORITY:-}"
      preview=(--backend=x11 --width=1280 --height=720)
    fi
    "$weston" "${preview[@]}" --no-config --shell=kiosk-shell.so --renderer=pixman --xwayland --idle-time=0 -- "${client[@]}" 9>&-
  fi
)
export FINALFORM_RELEASE="session-$$-$RANDOM"
if [[ "$target" != "$old" ]]; then
  run_session "$target" &
  child=$!
  for ((i=0; i<45; i++)); do
    kill -0 "$child" 2>/dev/null || break
    if [[ -f "$target/.ready" && $(cat "$target/.ready") == "$FINALFORM_RELEASE" ]]; then
      sleep 2
      kill -0 "$child" 2>/dev/null || break
      promote_update
      wait "$child"
      exit $?
    fi
    sleep 1
  done
  # Never start a second compositor over a slow or unresponsive one.
  if kill -0 "$child" 2>/dev/null; then wait "$child"; exit $?; fi
  wait "$child" || true
fi
run_session "$old"
