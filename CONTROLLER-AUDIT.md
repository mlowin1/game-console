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
