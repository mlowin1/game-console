type Operation = 'install' | 'launch' | 'uninstall' | 'download' | 'sync'
export interface Recovery {
  message: string
  services?: boolean
}

// Store clients can return full command output. Keep raw diagnostics out of the UI.
export function recoveryFor(error: unknown, operation: Operation): Recovery {
  const text = error instanceof Error ? error.message : String(error ?? '')
  if (/STEAM_(WEB_API_KEY|ID) is not configured|Steam API returned HTTP (401|403)/i.test(text)) {
    return { message: 'Check the Steam ID and Web API key in the launcher settings file, then restart FinalForm.' }
  }
  if (/Steam library empty, private or incomplete/i.test(text)) {
    return { message: 'Steam returned no complete library. Check Game Details privacy and retry. Saved games were kept.' }
  }
  if (/Epic cancellation still pending/i.test(text)) {
    return { message: 'Epic is still stopping the download. Wait a few seconds, then retry.' }
  }
  if (/Close the EA game/i.test(text)) return { message: 'Close the game before uninstalling.' }
  if (/EA cleanup failed/i.test(text)) return { message: 'EA did not finish removal. Check the game in the EA app.', services: true }
  if (/EA launch timeout/i.test(text)) {
    return { message: 'EA didn’t start the game. Open the EA app in Services to check for updates, sign-in or pending prompts, then retry.', services: true }
  }
  if (/Save operation in progress/i.test(text)) return { message: 'Wait for the save operation to finish and try again.' }
  if (/File check in progress/i.test(text)) return { message: 'Wait for file verification to finish, then try again.' }
  if (/Knytt configuration|Knytt once/i.test(text)) return { message: 'Start Knytt with defaults once to create its display settings.' }
  if (/Game update in progress/i.test(text)) return { message: 'Wait for the update to finish and try again.' }
  if (/ENOSPC|disk (?:is )?full|no space left|insufficient (?:disk )?space|not enough (?:free |disk )?space|disk quota exceeded/i.test(text)) {
    return { message: 'Storage is full. Free space on the game drive, then try again.' }
  }
  if (/unauthori[sz]ed|invalid_grant|(?:token|session).*(?:expired|invalid)|(?:expired|invalid).*token|not (?:logged|signed) in|sign in first|login required|authentication failed|\b401\b|connect (?:GOG|Epic) first/i.test(text)) {
    return { message: 'Sign in to the store again, then retry.', services: true }
  }
  if (/EACCES|EPERM|permission denied|read.only file system|access denied/i.test(text)) {
    return { message: 'Access denied. Check your Linux user’s permissions for the game folder, then retry.' }
  }
  if (/ENOTFOUND|EAI_AGAIN|ENETUNREACH|ECONN|ETIMEDOUT|network|offline|failed to fetch|fetch failed|connection (?:lost|reset|refused)|name resolution|download timed out/i.test(text)) {
    return { message: 'Couldn’t reach the store. Check your connection and try again.' }
  }
  if (/\b429\b|\b50[234]\b|too many requests|service unavailable/i.test(text)) {
    return { message: 'The store is busy or unavailable. Wait a few minutes before retrying.' }
  }
  if (/no longer active|interrupted/i.test(text)) {
    return { message: 'The installation stopped. Retry to start it again or dismiss this task.' }
  }
  if (/Steam is unavailable|spawn steam ENOENT|Legendary CLI is required|Legendary.*(?:not found|not installed)|gogdl.*not installed|EA app.*not installed/i.test(text)) {
    return { message: 'The store client is unavailable. Check its setup in Services before retrying.', services: true }
  }
  if (/already starting or running/i.test(text)) {
    return { message: 'This game is already starting or running. Check the game window.' }
  }
  if (/executable not found|launch target does not exist|missing game files/i.test(text)) {
    return { message: 'Game files are missing. Verify or repair the installation in the store before playing.' }
  }
  if (operation === 'launch' && /Wine|Proton/i.test(text)) {
    return { message: 'Check the game’s Wine or Proton requirements before trying Play again.' }
  }
  const messages = {
    install: 'Installation failed. Check the storefront, then retry or dismiss the task in Downloads.',
    launch: 'Couldn’t confirm the game started. Check the game window and store before trying Play again.',
    uninstall: 'Couldn’t confirm removal. Check the store and refresh its library before trying again.',
    download: 'Couldn’t update this download. Check its current status and try again.',
    sync: 'Couldn’t refresh this library. Check that the store is connected and retry.',
  }
  return { message: messages[operation] }
}

export async function waitForRemoval(
  check: () => Promise<{ removed?: boolean; unavailable?: boolean; error?: string }>,
  wait = () => new Promise<void>(resolve => setTimeout(resolve, 1500)),
  attempts = 40,
  timeoutMs = 60000,
) {
  let timer: ReturnType<typeof setTimeout> | undefined
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('Removal not confirmed')), timeoutMs)
  })
  try {
    for (let attempt = 0; attempt < attempts; attempt++) {
      const status = await Promise.race([check(), deadline])
      if (status.removed) return
      if (status.error) throw new Error(status.error)
      if (attempt + 1 < attempts) await Promise.race([wait(), deadline])
    }
    throw new Error('Removal not confirmed')
  } finally {
    clearTimeout(timer)
  }
}
