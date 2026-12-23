# FinalForm controller audit

## Launcher controls

| Command | Behavior |
| --- | --- |
| D-pad or left stick | Move to a visible enabled control and scroll it into view |
| Select | Activate the focused control or open the on-screen keyboard |
| Back | Cancel the open dialog, leave game details, dismiss a message, clear a search, or return to the prior screen |
| Secondary | Cycle through enabled controls in document order within the current dialog or screen |
| Menu | Open account settings when no dialog is active |

Search and display name support letters, numbers, spaces and common punctuation.
Shift changes case. Back discards the draft. Search resets the store filter and
moves focus to a result or the empty-state action. Save applies the profile name.
Physical keyboards can still type directly in either field.

## Repeat the automated checks

After installing dependencies, run `npm test` and `npm run test:controller-ui`
with Node 24. The latter builds the UI and launches headless Chrome with a
temporary profile at 1280×720 and 1920×1080. Set CHROME_BIN to the executable
path for a nonstandard installation. The test serves only the build and test
fixture on loopback. It substitutes the Electron bridge with sample games and
store responses. No real accounts, controllers or games are needed.

The test visits Home, Library, Store, Media, Social, Downloads, Account and
Settings. It evaluates direction-based reachability of visible enabled controls
at sampled layouts and sends controller commands through the renderer subscription.
The interaction checks include all settings tabs, search, profile save and
cancel, failed downloads, artwork selection and reset, focus restoration after
a library refresh, and cancelling installation and removal. Both confirmation
dialogs must start on Cancel. A layout test cannot validate physical button
numbers, external application focus or the full range of live storefront states.

## Linux VM and prototype walkthrough

- Connect a DualSense before startup, then disconnect it while scrolling. Reconnect
  with Select held. Verify no action until release and a fresh press.
- From the couch, search for a title and leave its details. Verify the same card
  stays visible. Repeat with a large library and compact mode.
- Open the artwork picker, test a slow connection and cancel before loading
  finishes. Confirm the picker stays closed and focus returns to Change Artwork.
- Cancel both installation and removal. Then use a disposable test title for a
  real install, play, exit and removal. Verify focus on return from each client.
- Check connected services, the download recovery actions and any sign-in prompts.
  External browsers, store dialogs, media apps and system prompts control their
  own input. Record where they require a separate device or keyboard.

## VM checkpoint at the start of Phase 2

- The 720p and 1080p controller fixtures cover L1 between search and the sidebar,
  symbol entry, profile editing, navigation, Compact library and update rows.
- With an external app opened from FinalForm, wait for the mouse overlay. Check
  left stick movement, right stick scrolling, Cross click, Triangle keyboard,
  Circle to dismiss the keyboard, Create to toggle and Options to return.
  Verify that starting a game disables pointer input.
- The live VM rollback and roll-forward both passed health checks and retained
  93 owned titles. Failed-start recovery was exercised with the deployment fixture.
- Recheck physical reconnects while holding a button, external sign-in prompts,
  the mixed 20-minute session and reboot recovery on the test device. Signing out
  inside FinalForm is still provider-specific. Never sign out of a real account
  or uninstall a real title solely to run the automated checks.

## Game update checks

Open Downloads or the bell. Choose Update on a pending Steam patch or in
the game's details. Steam can revise the byte total after it starts. Verify
Requested changes to Updating and the row clears after completion. If Steam
does not start within one minute, check Steam downloads before retrying.

Settings → Downloads → Automatic game updates is off by default. With it
enabled, FinalForm checks every 30 seconds while focused, skips running and
launching sessions, and requests one pending build at a time, including
previously paused updates. Check the switch persists after restart. A build
already requested by FinalForm is not automatically requeued after a pause.
Turning the switch off does not cancel queued transfers or change store preferences. Existing Steam switch settings carry over.

Check that Epic and GOG updates target the installed copy from both Downloads
and game details. Verify progress, completion and manual retry. For EA, verify
Open EA opens the library. With automatic updates on, a pending patch should
open a closed EA client once while idle. EA controls downloads. Check again
after returning to refresh the status.

## Scheduled updates and download concurrency

In Settings → Downloads, select Automatic update hours to cycle through
daily windows in console time. Any time is the default. Verify that a window
excluding the current hour shows a waiting message in Downloads with automatic
updates on. Manual requests still work. Confirm that overnight windows span
midnight and active transfers continue past the end. The schedule only gates
requests made by FinalForm. Store clients may independently start downloads.

Toggle Reduce parallel downloads and verify both settings survive restart.
New Epic and GOG patches use one worker while enabled. This limits concurrency
without guaranteeing a particular network speed. Steam and EA use their own
client settings. Return both controls to their previous values after testing.

## Storage

Open Settings → Storage. Check drive capacity and available space against
`df -B1 "$HOME"`. Reserved blocks can make the sum of used and available
smaller than total capacity. Compare a game folder with `du -skx` (KiB).
Check that Refresh retains focus, installed copies appear largest first and
unavailable folders show no guessed size. Open a game, check the store in
the uninstall prompt, select Cancel and go back to the original row.

## Install libraries and moves

Settings → Storage cycles the default for new Epic and GOG installs. Home
uses ~/Games for Epic and ~/Games/GOG for GOG. The alternate home library
uses ~/Games/FinalForm with separate store directories. Both share capacity.
Connect a writable, executable ext4, ext3, XFS, F2FS or Btrfs filesystem under
/media, /run/media or /mnt and refresh. Check that the default survives
restart. A missing selected drive should prevent new managed installs.

Use a disposable game for moves. Select Move, choose the destination and
confirm. Linux requires rsync and GNU coreutils. Allow space for a complete
copy and keep the drive connected. Check launch, updates and size after
refresh. Steam and EA use their store clients. On failure inspect both
locations before retrying. An interrupted transfer may leave a hidden
.ff-move- directory or a second copy.

## Steam and EA storage trials

Steam uses client console commands. Select Add for a simple mounted drive
path, save, and verify that Steam lists the library before moving a game.
The saved FinalForm preference affects new installs only. Moves must be
confirmed by the destination manifest and absence of the old manifest.
If confirmation times out, check Steam before retrying. Use Steam Storage
for manual registration if the client ignores the command.

EA support is experimental for the dedicated Proton/Wine EA Games folder.
Exit EA and snapshot the VM before live testing. Changing the default
redirects the standard EA Games directory with Linux symlinks. Existing
games stay in their original folders, including the sibling .ff-original-
directory created during first setup. Do not delete those folders. Returning
to Home selects a home-backed directory and does not remove the links.
Keep the default drive and any per-game drives mounted. Verify real installs,
launch, updates, reboot, uninstall and return moves with a disposable title.
EA may still require its own installation prompt. Test a disconnected drive
only with the client closed and reconnect before launching or updating.

## Phase 2 install queue

From game details choose Install → Add to queue on two uninstalled games.
Check that nothing starts until Downloads → Start queue. Move the second
game to the front, restart FinalForm and verify the order. Remove an entry
without touching its files. Start the queue, then pause with a transfer in
progress. The active download should finish and the next game should wait.
Starting a queue persists across restarts while entries remain. A new empty
queue defaults to paused. FinalForm dispatches while focused and waits for
games, other installs and library moves. EA downloads require user action
in EA. Check that a failed request appears in Current and recent.

## Download speed and remaining time

Check an active install in Downloads and game details. Steam needs at least
two seconds of changing byte counts. Check that pausing, staging or losing
the status feed clears the estimate. For Epic and GOG, compare the rate with
the raw download reading. GOG progress is bytes written. Rates expire after
15 seconds without fresh data. Check an active game update in both views.
EA client handoffs should have no synthetic speed or completion time.
