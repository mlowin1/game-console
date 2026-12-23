const { execFile, spawn } = require('node:child_process')
const path = require('node:path')

const HELPER_PATH = path.join(__dirname, 'uinput-keys.py')
const COMMAND_KEYS = {
  up: 'shift+tab',
  down: 'tab',
  left: 'shift+tab',
  right: 'tab',
  select: 'enter',
  back: 'escape',
}

function isDiscordRunning(execFileImpl = execFile) {
  return new Promise((resolve) => {
    execFileImpl('pgrep', ['-ix', 'Discord'], { timeout: 2000 }, (error) => resolve(!error))
  })
}

function createKeyInjector({ spawnProcess = spawn } = {}) {
  let child = null

  function ensureChild() {
    if (child) return child
    const process = spawnProcess('python3', [HELPER_PATH], { stdio: ['pipe', 'ignore', 'inherit'] })
    const clear = () => { if (child === process) child = null }
    process.once('error', clear)
    process.once('exit', clear)
    process.stdin?.on?.('error', () => {})
    child = process
    return process
  }

  return {
    press(key) {
      ensureChild().stdin.write(`${key}\n`)
    },
    stop() {
      if (child) {
        child.kill()
        child = null
      }
    },
  }
}

/*
 * While Discord is running and the launcher is not focused, controller
 * commands are translated to key presses for Discord. "menu" returns to FinalForm.
 */
function createDiscordControllerBridge({
  isLauncherFocused,
  onMenu = () => {},
  isDiscordRunningImpl = isDiscordRunning,
  injector = createKeyInjector(),
  cacheMs = 1000,
  now = Date.now,
} = {}) {
  let cachedAt = -Infinity
  let cachedRunning = false

  async function discordRunning() {
    if (now() - cachedAt > cacheMs) {
      cachedRunning = await isDiscordRunningImpl()
      cachedAt = now()
    }
    return cachedRunning
  }

  return {
    async handleCommand(command, stillActive = () => true) {
      const key = COMMAND_KEYS[command]
      if ((!key && command !== 'menu') || isLauncherFocused() || !(await discordRunning())) return false
      if (!stillActive() || isLauncherFocused()) return false
      if (command === 'menu') {
        onMenu()
        return true
      }
      try {
        injector.press(key)
      } catch (error) {
        console.error('Discord controller input failed:', error)
        return false
      }
      return true
    },
    stop() {
      injector.stop()
    },
  }
}

module.exports = {
  COMMAND_KEYS,
  createDiscordControllerBridge,
  createKeyInjector,
  isDiscordRunning,
}
