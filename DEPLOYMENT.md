# FinalForm Phase 1 · Linux test deployments

Use the same procedure for a VM or the prototype. The Mac builds the UI and sends
a snapshot over SSH. No push to GitHub is needed. Development with
`npm run electron:dev` still uses Vite. Remote testing runs the compiled UI
in console mode under a transient systemd user service.

## Prepare the VM once

1. Sign in to the Linux desktop as a regular user. Use a guest with systemd,
   OpenSSH server, Bash, GNU coreutils, tar, flock, Node 24, npm and the desktop
   libraries needed by Electron. Allow SSH only on a trusted network. The first
   install needs internet access. The VM must be able to run sandboxed Electron.
2. In the guest terminal run `whoami` and `hostname -I`. Choose an address
   reachable from the Mac. For NAT port forwarding use an SSH config alias.
3. From the Mac verify the SSH host fingerprint against the VM before accepting
   it. Configure SSH key authentication for the same desktop user. Never share
   private keys or passwords. Use an SSH agent for passphrase-protected keys.
4. In the repository on the Mac, set the target for the current shell.
   Replace the example address or use an existing SSH alias.

```sh
export FINALFORM_HOST=mckenna@192.168.1.42
npm run console:check
```

The check needs Node and npm on the noninteractive SSH PATH. If the user
service lacks the display, run the following in the VM's graphical terminal
and retry the check.

```sh
systemctl --user import-environment DISPLAY WAYLAND_DISPLAY XAUTHORITY
```

## Test a change

Run `npm ci --ignore-scripts` once on the Mac with Node 24. Use
`npm run console:preview` to run tests, build and list the upload offline.
The snapshot includes the built UI and public assets, package manifests,
the window icon and tracked Electron runtime code including local edits.
Add new Electron source files to Git before deploying. Keep secrets out of
public assets and frontend builds. The account server, local .env files,
databases and Mac dependencies are excluded.

**Exit games and finish downloads first.** Restarting the service can stop
child processes. Run `npm run deploy:console` and wait for Healthy. Check the
library on the TV, launch a game, exit and confirm Play regains focus.

| Command | Purpose |
| --- | --- |
| npm run console:check | Verify SSH, Linux tools and desktop environment |
| npm run console:status | Show current release and service status |
| npm run console:logs | Follow the journal until Ctrl+C |
| npm run console:diagnostics | Show kernel, disk, Node and service state |
| npm run console:restart | Relaunch current build, including after a reboot |
| npm run console:rollback | Swap back to the previous healthy release |

The VM keeps snapshots and dependency directories under
`~/.local/share/finalform-test`. Identical manifests reuse dependencies.
Snapshots accumulate, so monitor disk space. The service restarts on crashes
during the session. It does not auto-start at login. To stop it in the VM run
`systemctl --user stop finalform-test.service`.

A fresh startup marker requires the renderer to retrieve the library and
the service to stay active. Failure within the 45-second startup check triggers
an attempt to restart the prior build if available. The first deployment has
no fallback. Code rollback does not undo database changes. The Electron profile
is FinalForm-Test under the guest's app config directory. Stores and installed
games still belong to the same Linux user. The account server is separate.

## Phase 1 follow-up

- Verify a real update, rollback, journal and controller focus on the Linux VM.
- Test controller disconnect and reconnect, installation progress and recovery.
- Extend structured readiness logs to game sessions and installer failures.
- Test the same workflow on the prototype before enabling unattended updates.

## Steam and alternate artwork

On the Linux test machine, store STEAM_WEB_API_KEY, STEAM_ID and
STEAMGRIDDB_API_KEY as KEY=value lines in
`~/.config/FinalForm-Test/launcher.env` (mode 600). Restart the launcher
after changing this file. Environment variables take precedence. The file
stays on the device across releases and rollbacks.

After the first complete, nonempty Steam account sync, manifests only
update installation status. Incomplete or empty responses keep the last
known ownership until a successful retry.

For a Linux test VM with limited 3D acceleration, set
`FINALFORM_EPIC_SOFTWARE_RENDER_IDS` in launcher.env to a comma-separated
list of Epic app IDs that need software OpenGL. This sets
`LIBGL_ALWAYS_SOFTWARE=1` only for those launches. Leave it unset on hardware
with working GPU acceleration. Software rendering can be slow.
