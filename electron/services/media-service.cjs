const { appDisplay } = require('./app-display.cjs')
const { execFile, spawn } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

function raiseWindow(id, pid) {
  const args = [path.join(__dirname, 'raise-window.py'), id]
  if (pid) args.push(String(pid))
  return new Promise(resolve => execFile('python3', args, {
    env: { ...process.env, GDK_BACKEND: 'x11' }, timeout: 3000
  }, error => resolve(!error)))
}

const STREAMING_SERVICES = Object.freeze({
  'netflix': 'https://www.netflix.com',
  'prime-video': 'https://www.primevideo.com',
  'disney-plus': 'https://www.disneyplus.com',
  'youtube': 'https://www.youtube.com',
  'hulu': 'https://www.hulu.com',
  'max': 'https://www.max.com',
  'apple-tv': 'https://tv.apple.com',
  'peacock': 'https://www.peacocktv.com',
  'paramount-plus': 'https://www.paramountplus.com',
  'spotify': 'https://open.spotify.com',
})

const JELLYFIN_FLATPAK_ID = 'org.jellyfin.JellyfinDesktop'
const FLATHUB_REPO_URL = 'https://dl.flathub.org/repo/flathub.flatpakrepo'
let jellyfinInstallPromise = null
let jellyfinInstallMessage = null
let spotifyInstallPromise = null
let spotifyInstallMessage = null

const kioskProcesses = new Map()
let activeKioskId = null

function isWebUrl(value) {
  try {
    return ['http:', 'https:'].includes(new URL(value).protocol)
  } catch {
    return false
  }
}

function validateJellyfinUrl(value) {
  if (typeof value !== 'string' || value.length > 2048) {
    throw new Error('Enter a valid Jellyfin server address.')
  }

  let url
  try {
    url = new URL(value)
  } catch {
    throw new Error('Enter a valid Jellyfin server address.')
  }

  if (
    !['http:', 'https:'].includes(url.protocol) ||
    !url.hostname ||
    url.username ||
    url.password
  ) {
    throw new Error('Use an HTTP or HTTPS Jellyfin address without embedded credentials.')
  }

  url.hash = ''
  return url.toString().replace(/\/$/, '')
}

function findExecutable(command, searchPath = process.env.PATH) {
  for (const directory of String(searchPath || '').split(path.delimiter)) {
    if (!directory) continue
    const candidate = path.join(directory, command)
    try {
      fs.accessSync(candidate, fs.constants.X_OK)
      return candidate
    } catch {}
  }
  return null
}

async function getJellyfinPlayerStatus({
  execFileImpl = execFile,
  findExecutableImpl = findExecutable,
} = {}) {
  const nativeExecutable = findExecutableImpl('jellyfinmediaplayer')
  if (nativeExecutable) {
    return {
      installed: true,
      player: 'native',
      installing: Boolean(jellyfinInstallPromise),
      installMessage: jellyfinInstallMessage,
    }
  }

  const flatpak = findExecutableImpl('flatpak')
  let flatpakInstalled = false
  if (flatpak) {
    try {
      await execFileResult(execFileImpl, flatpak, ['info', JELLYFIN_FLATPAK_ID])
      flatpakInstalled = true
    } catch {}
  }

  return {
    installed: flatpakInstalled,
    player: flatpakInstalled ? 'flatpak' : null,
    installing: Boolean(jellyfinInstallPromise),
    installMessage: jellyfinInstallMessage,
  }
}

async function getSpotifyStatus({
  execFileImpl = execFile,
  findExecutableImpl = findExecutable,
  platform = process.platform,
} = {}) {
  const executable = findExecutableImpl('spotify')
  let snapInstalled = false
  if (platform === 'linux' && !executable) {
    const snap = findExecutableImpl('snap')
    if (snap) {
      try {
        await execFileResult(execFileImpl, snap, ['list', 'spotify'])
        snapInstalled = true
      } catch {}
    }
  }
  return {
    installed: Boolean(executable || snapInstalled),
    installing: Boolean(spotifyInstallPromise),
    installMessage: spotifyInstallMessage,
  }
}

function execFileResult(execFileImpl, command, args, timeout = 15000) {
  return new Promise((resolve, reject) => {
    execFileImpl(command, args, { timeout, maxBuffer: 8 * 1024 * 1024 }, (error, stdout = '', stderr = '') => {
      if (error) {
        error.stdout = stdout
        error.stderr = stderr
        reject(error)
        return
      }
      resolve({ stdout, stderr })
    })
  })
}

async function performJellyfinInstall({
  execFileImpl = execFile,
  findExecutableImpl = findExecutable,
  platform = process.platform,
} = {}) {
  if (platform !== 'linux') throw new Error('Jellyfin Desktop installation is currently supported on Linux.')
  const existingStatus = await getJellyfinPlayerStatus({ execFileImpl, findExecutableImpl })
  if (existingStatus.installed) {
    return { installed: true, player: existingStatus.player, alreadyInstalled: true }
  }

  let flatpak = findExecutableImpl('flatpak')
  if (!flatpak) {
    jellyfinInstallMessage = 'Requesting authorization to install Flatpak…'
    try {
      await execFileResult(execFileImpl, '/usr/bin/pkexec', [
        '/usr/bin/apt-get', 'install', '--yes', '--no-install-recommends', 'flatpak',
      ], 600000)
    } catch (error) {
      if (error.code === 126) throw new Error('Flatpak installation was cancelled before authorization.')
      throw new Error('Could not install Flatpak. Check the system package manager and try again.')
    }
    flatpak = findExecutableImpl('flatpak')
    if (!flatpak) throw new Error('Flatpak was installed but is not available in PATH. Restart FinalForm and try again.')
  }

  jellyfinInstallMessage = 'Setting up the Flathub app source…'
  try {
    await execFileResult(execFileImpl, flatpak, [
      'remote-add', '--user', '--if-not-exists', 'flathub', FLATHUB_REPO_URL,
    ], 120000)
  } catch {
    throw new Error('Could not add the Flathub app source.')
  }

  jellyfinInstallMessage = 'Downloading and installing Jellyfin Desktop…'
  try {
    await execFileResult(execFileImpl, flatpak, [
      'install', '--user', '--noninteractive', '--assumeyes', 'flathub', JELLYFIN_FLATPAK_ID,
    ], 600000)
  } catch (error) {
    const output = `${error.stderr || ''}\n${error.stdout || ''}`
    if (error.code === 1 && /cancel/i.test(output)) {
      throw new Error('Jellyfin Desktop installation was cancelled.')
    }
    throw new Error('Could not install Jellyfin Desktop from Flathub. Check your internet connection and Flatpak permissions.')
  }

  jellyfinInstallMessage = 'Checking Jellyfin Desktop installation…'
  const status = await getJellyfinPlayerStatus({ execFileImpl, findExecutableImpl })
  if (!status.installed) throw new Error('Jellyfin Desktop installed but could not be found. Restart FinalForm and try again.')
  return { installed: true, player: status.player, alreadyInstalled: false }
}

function installJellyfinDesktop(options) {
  if (jellyfinInstallPromise) return jellyfinInstallPromise
  jellyfinInstallPromise = performJellyfinInstall(options).finally(() => {
    jellyfinInstallPromise = null
    jellyfinInstallMessage = null
  })
  return jellyfinInstallPromise
}

async function performSpotifyInstall({
  execFileImpl = execFile,
  findExecutableImpl = findExecutable,
  platform = process.platform,
} = {}) {
  if (platform !== 'linux') throw new Error('Spotify installation is currently supported on Linux.')
  if ((await getSpotifyStatus({ execFileImpl, findExecutableImpl, platform })).installed) {
    return { installed: true, alreadyInstalled: true }
  }

  const snap = findExecutableImpl('snap')
  if (!snap) throw new Error('Snap is not installed. Install Snap support before installing Spotify.')

  spotifyInstallMessage = 'Requesting authorization to install Spotify…'
  try {
    await execFileResult(execFileImpl, '/usr/bin/pkexec', [snap, 'install', 'spotify'], 600000)
  } catch (error) {
    if (error.code === 126) throw new Error('Spotify installation was cancelled before authorization.')
    throw new Error('Could not install Spotify. Check the system package manager and try again.')
  }

  spotifyInstallMessage = 'Checking Spotify installation…'
  const status = await getSpotifyStatus({ execFileImpl, findExecutableImpl, platform })
  if (!status.installed) throw new Error('Spotify installed but could not be found. Restart FinalForm and check again.')
  return { installed: true, alreadyInstalled: false }
}

function installSpotify(options) {
  if (spotifyInstallPromise) return spotifyInstallPromise
  spotifyInstallPromise = performSpotifyInstall(options).finally(() => {
    spotifyInstallPromise = null
    spotifyInstallMessage = null
  })
  return spotifyInstallPromise
}

function getDefaultMediaProfileRoot({
  home = os.homedir(),
  platform = process.platform,
  snapCommonPath = path.join(home, 'snap', 'firefox', 'common'),
  userDataPath = path.join(home, '.config', 'game-console'),
} = {}) {
  if (platform === 'linux' && fs.existsSync(snapCommonPath)) {
    return path.join(snapCommonPath, '.mozilla', 'finalform-media-profiles')
  }
  return path.join(userDataPath, 'media-profiles')
}

function openServiceWindow(id, url, {
  profileRoot = getDefaultMediaProfileRoot(),
  spawnProcess = spawn,
} = {}) {
  if (!isWebUrl(url)) throw new Error('Only HTTP and HTTPS media URLs are allowed.')

  const existing = kioskProcesses.get(id)
  if (existing && existing.exitCode === null && !existing.killed) {
    activeKioskId = id
    return raiseWindow(id, existing.pid).then(raised => {
      if (!raised) throw new Error('Could not restore the streaming window. Close it and try again.')
      return { player: 'kiosk', url }
    })
  }

  const profilePath = path.join(profileRoot, id)
  fs.mkdirSync(profilePath, { recursive: true, mode: 0o700 })
  fs.chmodSync(profilePath, 0o700)

  return new Promise((resolve, reject) => {
    let child
    try {
      child = spawnProcess('firefox', [
        '--new-instance', '--class', 'FinalForm-' + id,
        '--profile',
        profilePath,
        '--kiosk',
        url,
      ], {
        env: process.env.DISPLAY ? { ...appDisplay().env, MOZ_ENABLE_WAYLAND: '0' } : process.env,
        detached: true,
        stdio: 'ignore',
      })
    } catch (error) {
      reject(error)
      return
    }

    child.once('error', reject)
    child.once('spawn', async () => {
      child.unref()
      kioskProcesses.set(id, child)
      child.once('exit', () => {
        if (kioskProcesses.get(id) !== child) return
        kioskProcesses.delete(id)
        if (activeKioskId === id) activeKioskId = null
        reject(new Error('Browser closed before its window appeared.'))
      })
      for (let attempt = 0; attempt < 12; attempt++) {
        await new Promise(done => setTimeout(done, 300))
        if (kioskProcesses.get(id) !== child) return reject(new Error('Browser closed.'))
        if (await raiseWindow(id, child.pid)) {
          activeKioskId = id
          return resolve({ player: 'kiosk', url })
        }
      }
      if (kioskProcesses.get(id) === child) terminateKioskProcess(child)
      reject(new Error('Browser window unavailable.'))
    })
  })
}

function launchNativeApp(command, args, spawnProcess) {
  return new Promise((resolve, reject) => {
    let child
    try {
      child = spawnProcess(command, args, { env: appDisplay().env, detached: true, stdio: 'ignore' })
    } catch (error) {
      reject(error)
      return
    }

    let settled = false
    child.once('error', (error) => {
      if (settled) return
      settled = true
      reject(error)
    })
    child.once('spawn', () => {
      if (settled) return
      settled = true
      child.unref()
      resolve()
    })
  })
}

async function openStreamingService(id, {
  profileRoot,
  spawnProcess = spawn,
  execFileImpl = execFile,
  findExecutableImpl = findExecutable,
} = {}) {
  const url = STREAMING_SERVICES[id]
  if (!url) throw new Error('Unknown streaming service.')
  if (id === 'spotify') {
    const executable = findExecutableImpl('spotify')
    if (executable) {
      await launchNativeApp(executable, appDisplay().electron, spawnProcess)
      return { player: 'desktop', url }
    }

    const snap = findExecutableImpl('snap')
    if (snap) {
      try {
        await execFileResult(execFileImpl, snap, ['list', 'spotify'])
        await launchNativeApp(snap, ['run', 'spotify', ...appDisplay().electron], spawnProcess)
        return { player: 'desktop', url }
      } catch {}
    }

    throw new Error('Install Spotify to use its native Linux app.')
  }
  return openServiceWindow(id, url, { profileRoot, spawnProcess })
}

async function openJellyfin(value, {
  spawnProcess = spawn,
  execFileImpl = execFile,
  findExecutableImpl = findExecutable,
} = {}) {
  const url = value ? validateJellyfinUrl(value) : null
  const executable = findExecutableImpl('jellyfinmediaplayer')
  if (executable) {
    await launchNativeApp(executable, url ? [url] : [], spawnProcess)
    return { player: 'desktop', url }
  }

  const flatpak = findExecutableImpl('flatpak')
  if (!flatpak) throw new Error('Install Jellyfin Desktop to open this server.')
  try {
    await execFileResult(execFileImpl, flatpak, ['info', JELLYFIN_FLATPAK_ID])
  } catch {
    throw new Error('Install Jellyfin Desktop to open this server.')
  }
  await launchNativeApp(flatpak, ['run', ...appDisplay().flatpak, JELLYFIN_FLATPAK_ID], spawnProcess)
  return { player: 'flatpak', url }
}

function terminateKioskProcess(child) {
  if (process.platform === 'linux' && Number.isInteger(child.pid)) {
    try {
      process.kill(-child.pid, 'SIGTERM')
      return
    } catch (error) {
      if (error.code !== 'ESRCH') throw error
    }
  }
  child.kill('SIGTERM')
}

function closeActiveKiosk(terminate = terminateKioskProcess) {
  if (!activeKioskId) return false
  const child = kioskProcesses.get(activeKioskId)
  if (!child || child.exitCode !== null || child.killed) {
    kioskProcesses.delete(activeKioskId)
    activeKioskId = null
    return false
  }

  terminate(child)
  kioskProcesses.delete(activeKioskId)
  activeKioskId = null
  return true
}

function closeAllKiosks(terminate = terminateKioskProcess) {
  const children = [...kioskProcesses.values()]
  kioskProcesses.clear()
  activeKioskId = null
  for (const child of children) {
    if (child.exitCode === null && !child.killed) terminate(child)
  }
  return children.length
}

module.exports = {
  STREAMING_SERVICES,
  closeActiveKiosk,
  closeAllKiosks,
  getDefaultMediaProfileRoot,
  getJellyfinPlayerStatus,
  getSpotifyStatus,
  installJellyfinDesktop,
  installSpotify,
  openJellyfin,
  openServiceWindow,
  openStreamingService,
  raiseWindow,
  validateJellyfinUrl,
}
