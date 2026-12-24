const { execFile, spawn } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { wineFor, findProton, getSteamRoot } = require('../windows-runtime.cjs')

const INSTALLER_URL = 'https://origin-a.akamaihd.net/EA-Desktop-Client-Download/installer-releases/EAappInstaller.exe'
const INSTALLER_HOST = 'origin-a.akamaihd.net'
const MAX_INSTALLER_BYTES = 50 * 1024 * 1024
const EA_APP_RELATIVE_PATHS = [
  'Program Files/Electronic Arts/EA Desktop/EA Desktop/EADesktop.exe',
  'Program Files/Electronic Arts/EA Desktop/EA Desktop/EALauncher.exe',
]
const GAME_LIBRARY_ROOTS = [
  'Program Files/EA Games',
  'Program Files (x86)/EA Games',
  'Program Files/Electronic Arts',
  'Program Files (x86)/Origin Games',
  'Program Files/Origin Games',
]

let installPromise = null
let installMessage = null

function getCompatDataPath() {
  return path.join(os.homedir(), '.local', 'share', 'finalform', 'ea-proton')
}

function getPrefixPath() {
  if (process.env.FINALFORM_EA_PREFIX) return process.env.FINALFORM_EA_PREFIX
  if (findProton()) return path.join(getCompatDataPath(), 'pfx')
  return path.join(os.homedir(), '.local', 'share', 'finalform', 'ea-prefix')
}

function wineEnvironment() {
  const environment = {
    ...process.env,
    WINEPREFIX: getPrefixPath(),
    WINEARCH: 'win64',
    WINEDEBUG: process.env.WINEDEBUG || '-all',
  }
  if (findProton()) {
    environment.STEAM_COMPAT_DATA_PATH = getCompatDataPath()
    environment.STEAM_COMPAT_CLIENT_INSTALL_PATH = getSteamRoot()
  }
  return environment
}

// Maps a `wine <args>` command line onto the runtime in use.
function runtimeCommand(args) {
  const proton = findProton()
  if (!proton) {
    const wine = wineFor('ea')
    if (!wine) throw Error('EA runtime unavailable. Refresh Proton & Wine in Game settings.')
    return { command: wine, args: args.slice(1) }
  }
  return { command: proton, args: ['run', ...args.slice(1)] }
}

function hasRuntime() {
  return Boolean(findProton() || wineFor('ea'))
}

function findEaAppExecutable(prefix = getPrefixPath()) {
  for (const relative of EA_APP_RELATIVE_PATHS) {
    const candidate = path.join(prefix, 'drive_c', relative)
    if (fs.existsSync(candidate)) return candidate
  }
  return null
}

function getEaAppStatus() {
  return {
    wineAvailable: hasRuntime(),
    installed: Boolean(findEaAppExecutable()),
    installing: Boolean(installPromise),
    installMessage,
    prefixPath: getPrefixPath(),
  }
}

function toWindowsPath(unixPath) {
  return `Z:${unixPath.replace(/\//g, '\\')}`
}

function runWine(args, { spawnProcess = spawn } = {}) {
  return new Promise((resolve, reject) => {
    const { command, args: commandArgs } = runtimeCommand(args)
    const child = spawnProcess(command, commandArgs, { env: wineEnvironment(), stdio: 'ignore' })
    child.once('error', reject)
    child.once('exit', (code) => code === 0 ? resolve() : reject(new Error(`Wine step failed (exit ${code}).`)))
  })
}

async function registerProtocolHandlers() {
  const launcher = 'C:\\Program Files\\Electronic Arts\\EA Desktop\\EA Desktop\\EALauncher.exe'
  for (const scheme of ['origin2', 'origin', 'eadesktop']) {
    const key = `HKCU\\Software\\Classes\\${scheme}`
    await runWine(['wine', 'reg', 'add', key, '/ve', '/d', `URL:${scheme}`, '/f'])
    await runWine(['wine', 'reg', 'add', key, '/v', 'URL Protocol', '/d', '', '/f'])
    await runWine(['wine', 'reg', 'add', `${key}\\shell\\open\\command`, '/ve', '/d', `"${launcher}" "%1"`, '/f'])
  }
}

// The EA app refuses to start without its background service registered.
async function registerBackgroundService() {
  const binPath = 'C:\\Program Files\\Electronic Arts\\EA Desktop\\EA Desktop\\EABackgroundService.exe'
  try {
    await runWine(['wine', 'sc', 'create', 'EABackgroundService', 'binPath=', binPath, 'start=', 'demand',
      'type=', 'own', 'DisplayName=', 'EA Background Service'])
  } catch {}
}

async function performInstall({ fetchImpl = globalThis.fetch } = {}) {
  if (process.platform !== 'linux') throw new Error('EA app support currently targets Linux.')
  if (!hasRuntime()) throw new Error('Install Steam Proton or Wine to run the EA app (for example: sudo apt install wine).')
  if (findEaAppExecutable()) return { installed: true, alreadyInstalled: true }

  installMessage = 'Downloading the EA app installer…'
  const response = await fetchImpl(INSTALLER_URL, { redirect: 'follow', signal: AbortSignal.timeout(60000) })
  const finalUrl = new URL(response.url || INSTALLER_URL)
  if (!response.ok) throw new Error(`EA installer download failed (HTTP ${response.status}).`)
  if (finalUrl.protocol !== 'https:' || finalUrl.hostname !== INSTALLER_HOST) {
    throw new Error('EA redirected to an unexpected installer location.')
  }
  const bytes = Buffer.from(await response.arrayBuffer())
  if (bytes.length === 0 || bytes.length > MAX_INSTALLER_BYTES || bytes.toString('ascii', 0, 2) !== 'MZ') {
    throw new Error('The downloaded EA installer was invalid.')
  }

  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'finalform-ea-'))
  const installerPath = path.join(directory, 'EAappInstaller.exe')
  const layoutPath = path.join(directory, 'layout')
  const prefix = getPrefixPath()
  const driveC = path.join(prefix, 'drive_c')
  const extractPath = path.join(driveC, 'EAextract')
  try {
    fs.mkdirSync(prefix, { recursive: true })
    fs.writeFileSync(installerPath, bytes, { mode: 0o600 })

    // The EA installer's MSI custom actions fail under Wine, so unpack the
    // MSI and extract its files directly instead of running the installer UI.
    installMessage = 'Preparing the EA app files…'
    if (!findProton()) await runWine(['wine', 'winecfg', '-v', 'win10'])
    await runWine(['wine', toWindowsPath(installerPath), '/layout', toWindowsPath(layoutPath), '/quiet'])
    const msi = fs.readdirSync(layoutPath).find((name) => name.toLowerCase().endsWith('.msi'))
    if (!msi) throw new Error('The EA installer did not contain an app package.')

    installMessage = 'Installing the EA app…'
    fs.rmSync(extractPath, { recursive: true, force: true })
    await runWine(['wine', 'msiexec', '/a', toWindowsPath(path.join(layoutPath, msi)), '/qn', 'TARGETDIR=C:\\EAextract'])

    const extractedRoot = path.join(extractPath, 'Electronic Arts')
    if (!fs.existsSync(extractedRoot)) throw new Error('The EA app files could not be extracted.')
    const destination = path.join(driveC, 'Program Files', 'Electronic Arts')
    fs.mkdirSync(path.dirname(destination), { recursive: true })
    fs.rmSync(destination, { recursive: true, force: true })
    fs.renameSync(extractedRoot, destination)

    installMessage = 'Registering EA links…'
    await registerProtocolHandlers()
    await registerBackgroundService()
  } finally {
    fs.rmSync(extractPath, { recursive: true, force: true })
    fs.rmSync(directory, { recursive: true, force: true })
  }

  if (!findEaAppExecutable()) {
    throw new Error('The EA app was not found after installation. Try installing again.')
  }
  return { installed: true, alreadyInstalled: false }
}

function installEaApp(options) {
  if (installPromise) return installPromise
  installPromise = performInstall(options).finally(() => {
    installPromise = null
    installMessage = null
  })
  return installPromise
}

// Opens the EA app (optionally at an origin2:// deep link) inside the dedicated prefix.
function openEaApp(uri, { spawnProcess = spawn } = {}) {
  if (!hasRuntime()) return Promise.resolve({ success: false, error: 'Neither Steam Proton nor Wine is installed.' })
  if (!findEaAppExecutable()) return Promise.resolve({ success: false, error: 'Install the EA app first.' })
  if (uri && !/^origin2:\/\/[\w./?=&%,-]+$/.test(uri)) {
    return Promise.resolve({ success: false, error: 'Invalid EA link.' })
  }

  return new Promise((resolve) => {
    const executable = findEaAppExecutable()
    // `start origin2://…` never reaches the running EA app; EALauncher forwards the link to it.
    const launcher = path.join(path.dirname(executable), 'EALauncher.exe')
    const args = uri && fs.existsSync(launcher) ? [launcher, uri] : uri ? ['start', uri] : [executable]
    const runtime = runtimeCommand(['wine', ...args])
    const child = spawnProcess(runtime.command, runtime.args, {
      env: wineEnvironment(),
      cwd: path.dirname(executable),
      detached: true,
      stdio: 'ignore',
    })
    child.once('error', (error) => resolve({ success: false, error: error.message }))
    child.once('spawn', () => {
      child.unref()
      resolve({ success: true })
    })
  })
}

function parseInstallerData(xml) {
  const contentIds = [...xml.matchAll(/<contentID>\s*([^<\s]+)\s*<\/contentID>/g)].map((match) => match[1])
  const titles = [...xml.matchAll(/<gameTitle(?:\s+locale="([^"]*)")?\s*>([^<]+)<\/gameTitle>/g)]
  const title = (titles.find((match) => match[1] === 'en_US') ?? titles[0])?.[2]?.trim()
  const launcher = xml.match(/<launcher[^>]*>[\s\S]*?<filePath>([^<]+)<\/filePath>/)?.[1]
  const executable = launcher ? launcher.trim().split(/[\\/\]]/).pop() : null
  if (!title || contentIds.length === 0) return null
  return { contentIds, title, executable }
}

function scanInstalledGames(prefix = getPrefixPath()) {
  const games = []
  const seen = new Set()
  for (const root of GAME_LIBRARY_ROOTS) {
    const rootPath = path.join(prefix, 'drive_c', root)
    let entries
    try {
      entries = fs.readdirSync(rootPath, { withFileTypes: true })
    } catch {
      continue
    }
    for (const entry of entries) {
      if (!entry.isDirectory() && !(entry.isSymbolicLink() && root === 'Program Files/EA Games')) continue
      const installPath = path.join(rootPath, entry.name)
      let xml
      try {
        xml = fs.readFileSync(path.join(installPath, '__Installer', 'installerdata.xml'), 'utf8')
      } catch {
        continue
      }
      const parsed = parseInstallerData(xml)
      if (!parsed || seen.has(parsed.contentIds[0])) continue
      seen.add(parsed.contentIds[0])
      games.push({ ...parsed, installPath })
    }
  }
  return games
}

function isEaGameRunning(executable, execFileImpl = execFile) {
  return new Promise((resolve) => {
    if (!executable) return resolve(false)
    execFileImpl('ps', ['-eo', 'args'], { maxBuffer: 10 * 1024 * 1024 }, (error, stdout = '') => {
      resolve(!error && stdout.toLowerCase().includes(executable.toLowerCase()))
    })
  })
}

// Only use EA's known per-game cleanup command. Never execute registry text.
function registeredCleanup(installPath, prefix = getPrefixPath()) {
  if (!installPath) return null
  const name = path.basename(installPath)
  if (!/^[\w.-][\w .-]*$/.test(name) || name.endsWith('.') || name.endsWith(' ')) return null
  const drive = path.join(prefix, 'drive_c')
  const relative = path.join('Program Files', 'EA Games', name)
  if (path.join(drive, relative) !== installPath) return null
  const tool = path.join('Program Files', 'Common Files', 'EAInstaller', name, 'Cleanup.exe')
  const executable = path.join(drive, tool)
  const windows = file => 'C:\\' + file.split(path.sep).join('\\')
  const location = '"InstallLocation"=' + JSON.stringify(windows(relative) + '\\')
  const command = '"UninstallString"=' + JSON.stringify('"' + windows(tool) + '" uninstall_game -autologging')
  try {
    if (!fs.statSync(executable).isFile() || fs.realpathSync(executable) !== path.join(fs.realpathSync(drive), tool)) return null
    const registry = fs.readFileSync(path.join(prefix, 'system.reg'), 'utf8')
    for (const section of registry.split(/\n(?=\[)/)) {
      const [header, ...lines] = section.split(/\r?\n/)
      if (header.includes('\\\\CurrentVersion\\\\Uninstall\\\\') &&
          lines.includes(location) && lines.includes(command)) return executable
    }
  } catch {
    // Older installations may only support removal through EA Desktop.
  }
  return null
}

async function uninstallEa(source) {
  const game = scanInstalledGames().find(item => item.installPath === source.install_path &&
    item.contentIds.includes(String(source.store_game_id)))
  const cleanup = game && registeredCleanup(game.installPath)
  if (!cleanup || !game.executable) {
    const result = await openEaApp('origin2://library/open')
    return result.success ? { success: true, handedOff: true } : result
  }
  if (await isEaGameRunning(game.executable)) {
    return { success: false, error: 'Close the EA game before uninstalling.' }
  }
  try {
    await runWine(['wine', cleanup, 'uninstall_game', '-autologging'])
    return { success: true }
  } catch {
    return { success: false, error: 'EA cleanup failed' }
  }
}

module.exports = {
  getPrefixPath,
  registeredCleanup,
  uninstallEa,
  findEaAppExecutable,
  getEaAppStatus,
  installEaApp,
  isEaGameRunning,
  openEaApp,
  parseInstallerData,
  scanInstalledGames,
}
