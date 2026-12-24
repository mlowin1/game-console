# Sourced with the deployment lock held. Only consume builds staged by the
# SSH publisher for this exact installed release. Never retry a failed boot.
select_update() {
  local mode=$1 expected=${2:-} id candidate
  target=$old
  [[ -f "$old/.pending" ]] || return 0
  if [[ "$mode" != apply && -e "$root/manual-updates" ]]; then return 0; fi
  id=$(cat "$old/.pending")
  if [[ "$mode" == apply && "$expected" != "$id" ]]; then return 0; fi
  mv -f "$old/.pending" "$old/.failed-update"
  candidate="$root/releases/$id"
  if [[ "$id" =~ ^[0-9]{8}T[0-9]{6}Z-[a-zA-Z0-9]{6}$ &&
        -d "$candidate" && ! -L "$candidate" && "$candidate" != "$old" &&
        -x "$candidate/node_modules/electron/dist/electron" ]] &&
     (cd "$candidate" && sha256sum -c .manifest >/dev/null); then
    target=$candidate
  else
    echo "Update unavailable or incomplete, keeping installed release" >&2
  fi
}

promote_update() {
  ln -sfn "$old" "$root/previous"
  ln -sfn "$target" "$root/current.next"
  mv -Tf "$root/current.next" "$root/current"
  rm -f "$old/.failed-update"
}
