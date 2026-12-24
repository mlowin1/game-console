const { execFile, spawn } = require('node:child_process')
const fs = require('node:fs')
const https = require('node:https')
const os = require('node:os')
const path = require('node:path')
const { buildWindowsCommand, findExecutable } = require('../windows-runtime.cjs')

const GOGDL_URL = 'https://github.com/Heroic-Games-Launcher/heroic-gogdl/releases/download/v1.4.0/gogdl_linux_x86_64'
const MAX_GOGDL_BYTES = 50 * 1024 * 1024
const CLIENT_ID = '46899977096215655'
const AUTH_URL = 'https://auth.gog.com/auth?' + new URLSearchParams({
  client_id: CLIENT_ID,
  redirect_uri: 'https://embed.gog.com/on_login_success?origin=client',
  response_type: 'code',
  layout: 'galaxy',
}).toString()

const operations = new Map()

function getRootPath() {
  return path.join(os.homedir(), '.local', 'share', 'finalform', 'gog')
}

function getGogdlPath() {
  return process.env.FINALFORM_GOGDL ||
    path.join(os.homedir(), '.local', 'share', 'finalform', 'bin', 'gogdl')
}

function getAuthPath() {
  return path.join(getRootPath(), 'auth.json')
}

function getGamesPath() {
  return process.env.FINALFORM_GOG_GAMES || path.join(os.homedir(), 'Games', 'GOG')
}

function getPrefixPath(gameId) {
  return path.join(getRootPath(), 'prefixes', String(gameId))
}

function isGogdlInstalled() {
  try {
    fs.accessSync(getGogdlPath(), fs.constants.X_OK)
    return true
  } catch {
    return false
  }
}

function getToolStatus() {
  if (!findExecutable('python3')) {
    return { available: false, error: 'Python 3 is required to run gogdl (sudo apt install python3).' }
  }
  return { available: true, gogdlInstalled: isGogdlInstalled() }
}

// gogdl is a single-file Python app published by the Heroic project.
async function ensureGogdl({ fetchImpl = globalThis.fetch } = {}) {
  const tool = getToolStatus()
  if (!tool.available) throw new Error(tool.error)
  if (tool.gogdlInstalled) return getGogdlPath()

  const response = await fetchImpl(GOGDL_URL, { redirect: 'follow', signal: AbortSignal.timeout(60000) })
  if (!response.ok) throw new Error(`gogdl download failed (HTTP ${response.status}).`)
  const finalUrl = new URL(response.url || GOGDL_URL)
  if (finalUrl.protocol !== 'https:') throw new Error('gogdl was redirected to an insecure location.')

  const bytes = Buffer.from(await response.arrayBuffer())
  if (bytes.length === 0 || bytes.length > MAX_GOGDL_BYTES || bytes.toString('ascii', 0, 2) !== '#!') {
    throw new Error('The downloaded gogdl file was invalid.')
  }

  const target = getGogdlPath()
  fs.mkdirSync(path.dirname(target), { recursive: true })
  fs.writeFileSync(target, bytes, { mode: 0o755 })
  return target
}

function gogdlEnvironment() {
  return { ...process.env, GOGDL_CONFIG_PATH: path.join(getRootPath(), 'config') }
}

function gogdlArgs(args) {
  return ['--auth-config-path', getAuthPath(), ...args]
}

function runGogdl(args, { timeout = 60000, execFileImpl = execFile } = {}) {
  return new Promise((resolve, reject) => {
    fs.mkdirSync(getRootPath(), { recursive: true })
    execFileImpl(
      getGogdlPath(),
      gogdlArgs(args),
      { env: gogdlEnvironment(), timeout, maxBuffer: 10 * 1024 * 1024 },
      (error, stdout = '', stderr = '') => {
        if (error) reject(new Error(String(stderr || error.message).trim().slice(-400)))
        else resolve(String(stdout))
      }
    )
  })
}

// GOG redirects to this URL after login, carrying a one-time authorization code.
function extractAuthCode(url) {
  try {
    const parsed = new URL(url)
    if (parsed.protocol !== 'https:' || parsed.hostname !== 'embed.gog.com' ||
        parsed.pathname !== '/on_login_success') return null
    return parsed.searchParams.get('code') || null
  } catch {
    return null
  }
}

function parseJsonLine(output) {
  const lines = String(output).trim().split('\n').reverse()
  for (const line of lines) {
    try { return JSON.parse(line) } catch {}
  }
  return null
}

async function exchangeAuthCode(code, options) {
  const result = parseJsonLine(await runGogdl(['auth', '--code', code], options))
  if (!result || result.error) throw new Error('GOG rejected the sign-in code. Try signing in again.')
  return true
}

// gogdl refreshes expired tokens itself and prints "null" when signed out.
async function getCredentials(options) {
  if (!fs.existsSync(getAuthPath())) return null
  const credentials = parseJsonLine(await runGogdl(['auth'], options))
  return credentials?.access_token ? credentials : null
}

function disconnect() {
  fs.rmSync(getAuthPath(), { force: true })
}

function getJson(url, token) {
  return new Promise((resolve, reject) => {
    const request = https.get(url, {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json', 'User-Agent': 'FinalForm' },
      timeout: 30000,
    }, (response) => {
      let body = ''
      response.setEncoding('utf8')
      response.on('data', (chunk) => { body += chunk })
      response.on('end', () => {
        if (response.statusCode !== 200) {
          reject(new Error(`GOG request failed (HTTP ${response.statusCode}).`))
          return
        }
        try { resolve(JSON.parse(body)) } catch (error) { reject(error) }
      })
    })
    request.on('timeout', () => request.destroy(new Error('GOG request timed out.')))
    request.on('error', reject)
  })
}

async function getUserData(token, { getJsonImpl = getJson } = {}) {
  const data = await getJsonImpl('https://embed.gog.com/userData.json', token)
  return { username: data.username ?? null, userId: data.userId ?? null }
}

function normalizeProduct(product) {
  const worksOn = product.worksOn ?? {}
  return {
    id: String(product.id),
    title: String(product.title ?? '').trim(),
    platforms: { windows: Boolean(worksOn.Windows), linux: Boolean(worksOn.Linux) },
  }
}

async function listOwnedGames(token, { getJsonImpl = getJson } = {}) {
  const games = []
  let totalPages = 1
  for (let page = 1; page <= totalPages && page <= 100; page += 1) {
    const data = await getJsonImpl(
      `https://embed.gog.com/account/getFilteredProducts?mediaType=1&page=${page}`,
      token
    )
    totalPages = Number(data.totalPages) || 1
    for (const product of data.products ?? []) {
      const game = normalizeProduct(product)
      if (game.title) games.push(game)
    }
  }
  return games
}

function preferredPlatform(platforms) {
  return platforms?.linux ? 'linux' : 'windows'
}

function parseGameInfo(raw) {
  let info
  try { info = JSON.parse(raw) } catch { return null }
  if (!info?.gameId || !info?.name) return null
  const tasks = (info.playTasks ?? []).filter((task) => task.path || task.link)
  const task = tasks.find((entry) => entry.isPrimary) ?? tasks[0]
  return {
    id: String(info.gameId),
    buildId: typeof info.buildId === 'string' ? info.buildId : null,
    title: String(info.name),
    task: task?.path
      ? {
          path: String(task.path).replace(/\\/g, '/'),
          args: String(task.arguments ?? ''),
          workingDir: task.workingDir ? String(task.workingDir).replace(/\\/g, '/') : '',
        }
      : null,
  }
}

function findGameInfoFiles(directory) {
  try {
    return fs.readdirSync(directory).filter((name) => /^goggame-\d+\.info$/i.test(name))
  } catch {
    return []
  }
}

const libraries = require('../../services/libraries.cjs')
function scanInstalledGames(root) {
  if (!root) return libraries.gogRoots().flatMap(dir => scanInstalledGames(dir))
  const games = []
  let entries = []
  try { entries = fs.readdirSync(root, { withFileTypes: true }) } catch { return games }

  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name.startsWith('.ff-move-')) continue
    const installPath = path.join(root, entry.name)
    // Linux installs keep the info file in game/ and ship a start.sh launcher at the top.
    for (const subdirectory of ['', 'game']) {
      const infoDirectory = path.join(installPath, subdirectory)
      for (const file of findGameInfoFiles(infoDirectory)) {
        let info
        try { info = parseGameInfo(fs.readFileSync(path.join(infoDirectory, file), 'utf8')) } catch { continue }
        if (!info || !file.includes(info.id)) continue
        const isWindows = info.task?.path.toLowerCase().endsWith('.exe')
        if (subdirectory && info.task) {
          info.task = fs.existsSync(path.join(installPath, 'start.sh') ) && !isWindows
            ? { path: 'start.sh', args: '', workingDir: '' }
            : { ...info.task, path: `${subdirectory}/${info.task.path}`, workingDir: path.posix.join(subdirectory, info.task.workingDir) }
        }
        games.push({ ...info, installPath, platform: isWindows ? 'windows' : 'linux' })
      }
    }
  }
  return games
}

function parseProgress(output) {
  const matches = [...String(output).matchAll(/Progress:\s+([\d.]+)\s+(\d+)\/(\d+)/g)]
  const latest = matches.at(-1)
  if (!latest) return null
  return {
    progress: Math.min(99, Number(latest[1])),
    downloadedBytes: Number(latest[2]),
    totalBytes: Number(latest[3]),
  }
}

function startUpdate(gameId, installPath, reduced = false) {
  const game = scanInstalledGames().find(g => g.id === gameId && g.installPath === installPath)
  if (!game || !/^\d+$/.test(gameId) ||
      !libraries.gogRoots().some(dir => path.dirname(installPath) === dir && isInside(fs.realpathSync(dir), fs.realpathSync(installPath)))) {
    return { success: false, error: 'GOG installation changed' }
  }
  return startInstall(gameId, game.platform, { updatePath: installPath, reduced })
}

function startInstall(gameId, platform, { spawnProcess = spawn, updatePath = null, reduced = false } = {}) {
  const key = String(gameId)
  const existing = operations.get(key)
  if (existing && !existing.finished) {
    return { success: false, error: 'GOG is already installing this game.' }
  }
  if (!isGogdlInstalled()) return { success: false, error: 'Connect GOG first so gogdl can be set up.' }

  const gamesPath = updatePath ? path.dirname(updatePath) : libraries.installFolder('gog')
  fs.mkdirSync(gamesPath, { recursive: true })

  // gogdl's Linux downloader reads this file without creating it.
  if (platform === 'linux') {
    const excludeDir = path.join(getRootPath(), 'config', 'heroic_gogdl', 'exclude')
    fs.mkdirSync(excludeDir, { recursive: true })
    const excludeFile = path.join(excludeDir, key)
    if (!fs.existsSync(excludeFile)) fs.writeFileSync(excludeFile, '')
  }

  const child = spawnProcess(getGogdlPath(), gogdlArgs([
    updatePath ? 'update' : 'download', key, '--path', updatePath || gamesPath, '--platform', platform === 'linux' ? 'linux' : 'windows', '--skip-dlcs',
    ...(updatePath && reduced ? ['--max-workers', '1'] : []),
  ]), { env: gogdlEnvironment(), stdio: ['ignore', 'pipe', 'pipe'] })

  const operation = {
    action: updatePath ? 'update' : 'install',
    gameId: key,
    child,
    progress: 0,
    downloadedBytes: 0,
    totalBytes: 0,
    output: '',
    finished: false,
  }
  operations.set(key, operation)

  const collect = (chunk) => {
    require('../../services/transfer-stats.cjs').collectStats(operation, chunk)
    operation.output = `${operation.output}${chunk.toString()}`.slice(-16000)
    const progress = parseProgress(operation.output)
    if (progress) Object.assign(operation, progress)
  }
  child.stdout?.on('data', collect)
  child.stderr?.on('data', collect)
  child.on('error', (error) => {
    operation.finished = true
    operation.error = error.message
  })
  child.on('close', (code) => {
    operation.finished = true
    operation.exitCode = code
    operation.error = operation.cancelled
      ? 'Cancelled by user'
      : code === 0 ? null : (operation.output.trim().split('\n').slice(-3).join(' ') || `gogdl exited with code ${code}`)
    if (code === 0 && !operation.cancelled) operation.progress = 100
  })

  return { success: true, gameId: key, action: updatePath ? 'update' : 'install', pid: child.pid }
}

function isInside(root, target) {
  const relative = path.relative(path.resolve(root), path.resolve(target))
  return Boolean(relative) && !relative.startsWith('..') && !path.isAbsolute(relative)
}

function uninstallGame(installPath) {
  if (!installPath || !libraries.gogRoots().some(dir => path.dirname(installPath) === dir && isInside(dir, installPath))) {
    return { success: false, error: 'Refusing to remove a folder outside the GOG games directory.' }
  }
  try {
    fs.rmSync(installPath, { recursive: true, force: true })
    return { success: true }
  } catch (error) {
    return { success: false, error: error.message }
  }
}

function getOperation(gameId) {
  return operations.get(String(gameId)) || null
}

function cancelOperation(gameId) {
  const operation = getOperation(gameId)
  if (!operation || operation.finished) {
    return { success: false, error: 'No active GOG download exists for this game.' }
  }
  operation.cancelled = true
  operation.child.kill('SIGTERM')
  return { success: true, gameId: operation.gameId }
}

function listProcessCommandLines() {
  if (process.platform !== 'linux') return []
  let ids
  try { ids = fs.readdirSync('/proc').filter((entry) => /^\d+$/.test(entry)) } catch { return [] }
  const lines = []
  for (const id of ids) {
    if (Number(id) === process.pid) continue
    try {
      lines.push({
        pid: Number(id),
        line: fs.readFileSync(path.join('/proc', id, 'cmdline'), 'utf8')
          .replace(/\0/g, ' ').replace(/\\/g, '/').toLowerCase(),
      })
    } catch {}
  }
  return lines
}

function isGameRunning(installPath, excludedPid, listProcesses = listProcessCommandLines) {
  const marker = path.resolve(installPath).replace(/\\/g, '/').toLowerCase()
  return listProcesses().some((entry) => entry.pid !== excludedPid && entry.line.includes(marker))
}

function buildLaunchCommand(game, options = {}) {
  const task = game.task
  if (!task) return { error: 'This GOG game has no launch information.' }

  const executable = path.join(game.installPath, task.path)
  if (!fs.existsSync(executable)) return { error: `Game executable not found: ${task.path}` }
  const args = task.args.match(/"[^"]*"|\S+/g)?.map((value) => value.replace(/^"|"$/g, '')) ?? []
  if (options.args) args.push(...options.args)
  const cwd = task.workingDir ? path.join(game.installPath, task.workingDir) : path.dirname(executable)

  if (game.platform === 'linux') {
    try { fs.chmodSync(executable, 0o755) } catch {}
    return { command: executable, args, env: {}, cwd }
  }

  const prefix = getPrefixPath(game.id)
  fs.mkdirSync(path.join(prefix, 'pfx'), { recursive: true })
  const windows = buildWindowsCommand(executable, args, prefix, options.runner)
  if (!windows) return { error: 'Install Steam Proton or Wine to run Windows GOG games.' }
  return { ...windows, cwd }
}

function launchGame(game, lifecycle = {}, { spawnProcess = spawn, pollInterval = 1000, startTimeout = 60000, listProcesses, options } = {}) {
  const launch = buildLaunchCommand(game, options)
  if (launch.error) {
    lifecycle.onFailed?.()
    return Promise.resolve({ success: false, error: launch.error })
  }

  return new Promise((resolve) => {
    const restore = game.platform === 'linux' && String(game.id) === '1940274368'
      ? require('../../services/game-display.cjs').applyKnytt(options?.knytt) : null
    const cleanup = () => {
      try { restore?.() } catch (error) { console.warn('Knytt display restore pending', error.message) }
    }
    let child
    try {
      child = spawnProcess(...require('../../services/performance.cjs').wrapLaunch(launch.command, launch.args, options?.prefix), {
        cwd: launch.cwd,
        env: { ...process.env, ...launch.env },
        detached: true,
        stdio: 'ignore',
      })
    } catch (error) { cleanup(); throw error }
    if (restore) child.once('close', cleanup)
    const startedAt = Date.now()
    let started = false
    let settled = false
    let timer

    const settle = (result, failed = false) => {
      if (settled) return
      settled = true
      clearInterval(timer)
      if (failed) lifecycle.onFailed?.()
      resolve(result)
    }

    child.once('error', (error) => settle({ success: false, error: error.message }, true))
    child.once('spawn', () => {
      child.unref()
      timer = setInterval(() => {
        const running = isGameRunning(game.installPath, process.pid, listProcesses)
        if (!started && running) {
          started = true
          lifecycle.onStarted?.()
          resolve({ success: true, gameId: game.id })
        } else if (started && !running) {
          clearInterval(timer)
          lifecycle.onExited?.()
        } else if (!started && Date.now() - startedAt >= startTimeout) {
          settle({ success: false, error: 'The game did not start. Check its Wine/Proton requirements.' }, true)
        }
      }, pollInterval)
    })
  })
}

async function getVersionPair(game) {
  if (!isGogdlInstalled() || !/^\d+$/.test(game.id)) return null
  const result = parseJsonLine(await runGogdl(
    ['info', game.id, '--platform', game.platform, '--skip-dlcs'], { timeout: 20000 }))
  if (game.platform === 'linux') {
    // Linux gameinfo stores the release version on line two. The numeric
    // version inside goggame-*.info is the schema version, not the release.
    const lines = fs.readFileSync(path.join(game.installPath, 'gameinfo'), 'utf8').split(/\r?\n/)
    if (lines[4]?.trim() !== game.id) return null
    return { installed: lines[1], latest: result?.versionName }
  }
  const builds = result?.builds?.items?.filter(item => !item.branch &&
    item.os === game.platform && String(item.product_id) === game.id)
  if (!builds?.length || !game.buildId) return null
  return { installed: game.buildId, latest: builds[0].build_id }
}

module.exports = {
  getVersionPair,
  AUTH_URL,
  buildLaunchCommand,
  cancelOperation,
  disconnect,
  ensureGogdl,
  exchangeAuthCode,
  extractAuthCode,
  getAuthPath,
  getCredentials,
  getGamesPath,
  getOperation,
  getToolStatus,
  getUserData,
  isGameRunning,
  launchGame,
  listOwnedGames,
  parseGameInfo,
  parseProgress,
  preferredPlatform,
  scanInstalledGames,
  startInstall,
  startUpdate,
  uninstallGame,
}
