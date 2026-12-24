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

## Dedicated console login on Ubuntu

Sign in to Ubuntu and deploy normally first. In a terminal on the target,
install the compositors and check which one will run before registering the session.

```sh
sudo apt install --no-install-recommends gamescope weston vulkan-tools xwayland
cd ~/.local/share/finalform-test/current
bash scripts/session.sh --check
desktop-file-validate scripts/finalform.desktop
sudo install -m 0644 scripts/finalform.desktop /usr/share/wayland-sessions/finalform.desktop
```

The login picker entry is system-wide. Only select it for an account with a
deployed release. Keep Ubuntu available for maintenance. Sign out of Ubuntu,
select your user, choose FinalForm from the gear menu and sign in. Gamescope
requires hardware Vulkan. Software-only VMs use Weston with Pixman.
The desktop startup switch is independent. No automatic login is configured.

Use Options → Exit session to return to sign-in. Choose Ubuntu for deployments,
including rollbacks. The console session holds the deployment lock until exit.
For a nested preview, close the desktop FinalForm service while idle with
`systemctl --user stop finalform-test.service`, then run
`bash scripts/session.sh --preview` from the current release in a desktop
terminal. Exiting the preview returns to Ubuntu.

To remove the picker entry from Ubuntu, run
`sudo rm /usr/share/wayland-sessions/finalform.desktop`.

## Phase 3.5 VMware sleep check

On Linux, FinalForm checks systemd and DMI at startup. On VMware, open Quick
Settings and select Sleep (off). Verify the explanation appears with no
confirmation action. Return to Settings and check that Automatic sleep shows
Off with no timer choices. A saved interval stays in the database for physical
hardware. Restart and Shut down retain their usual checks.

This protection covers FinalForm requests only. Ubuntu power settings and
VMware host controls operate independently. Avoid guest suspend during testing.

## Phase 3.6 FinalForm updates

Install the first updater-capable release with `npm run deploy:console`.
For subsequent releases, set FINALFORM_HOST as above and run
`npm run console:stage` from the trusted development checkout. This runs
tests, builds the app and publishes a complete release over authenticated SSH.
The VM does not poll GitHub or download public releases. Staging leaves the
desktop launcher running. Exit a dedicated Gamescope or Weston session before
publishing because it holds the deployment lock.

Settings → System shows the running build and checks for a waiting build
every ten seconds while open. Automatic installation defaults on. A desktop
sign-in with startup enabled, `npm run console:restart` or a new dedicated
session checks the staged files against their SHA-256 manifest before use.
Sign-in leaves an already running launcher alone. The desktop Install & restart
action requires confirmation and blocks while games or transfers are active.
In a dedicated session, enable automatic installation and sign in again.

The launcher consumes a candidate once. On failed verification it keeps the
installed release. Desktop startup failure attempts to restore the old service.
A dedicated session keeps the old default until the new launcher signals ready.
If the new compositor hangs, exit the session and sign back in. Use
`npm run console:rollback` for a regression after a healthy desktop launch.
Build rollback does not revert launcher data. Staging another release replaces
the pending selection. Previous release directories remain on disk.

## Phase 3.7 In-game overlay

Use Settings → System → Preview overlay to check layout and real system audio
controls without a game. Launch a game from FinalForm and pause it in the game
first. Hold DualSense Create and press Options, or press Ctrl + Shift + F10.
Options by itself stays available to the game. The shortcut is registered
only while a tracked game is running and may be reserved by a compositor.

Use Up/Down to move, Left/Right to adjust volume or cycle outputs, and Cross
or Enter to select. Circle, Esc or Return to game closes the panel. Check the
game regains focus and that quitting the game clears the panel and restores
FinalForm. Audio changes affect the system. The overlay does not pause games
or intercept raw gamepad events. Exclusive fullscreen or a compositor can
prevent an external window from appearing. Try borderless mode in that case.
