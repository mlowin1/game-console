const fs = require('node:fs')
const path = require('node:path')
const VDF = require('@node-steam/vdf')
const { parseManifest } = require('../integrations/steam/parser.cjs')
const steam = require('../installers/steam.cjs')

function volumes(root = require('./steam-service.cjs').findSteamRoot()) {
  if (!root) return []
  try {
    const data = VDF.parse(fs.readFileSync(path.join(root, 'steamapps/libraryfolders.vdf'), 'utf8'))
    return Object.entries(data.libraryfolders).flatMap(([slot, entry]) => {
      if (!/^\d+$/.test(slot) || !path.isAbsolute(entry.path || '')) return []
      try {
        fs.accessSync(path.join(entry.path, 'steamapps'), fs.constants.W_OK)
        return [{ id: 'steam:' + entry.path, label: slot === '0' ? 'Steam · Home' : entry.path,
          root: entry.path, slot }]
      } catch { return [] }
    })
  } catch { return [] }
}

async function register(location, read = volumes, send = steam.addSteamLibrary) {
  const root = path.join(location.root, 'SteamLibrary')
  if (!/^\/(mnt|media|run\/media)\/[a-zA-Z0-9_./-]+$/.test(root) || path.resolve(root) !== root) {
    throw Error('Use a simple drive name without spaces or register it in Steam.')
  }
  fs.mkdirSync(root, { recursive: true })
  if (fs.realpathSync(root) !== root || fs.statSync(root).dev !== fs.statSync(location.id).dev) throw Error('Invalid Steam drive.')
  if (!(await send(root)).success) throw Error('Unable to start Steam.')
  for (let n = 0; n < 20; n++) {
    const registered = read().find(v => v.root === root)
    if (registered) return registered.id
    await new Promise(resolve => setTimeout(resolve, 1000))
  }
  throw Error('Steam did not confirm the library. Refresh Storage or add it in Steam.')
}

function steamDefault(db) {
  return db.prepare("SELECT value FROM app_settings WHERE key='steam_library'").get()?.value || 'auto'
}

function install(db, app) {
  const id = steamDefault(db)
  if (id === 'auto') return steam.installSteamGame(app)
  const volume = volumes().find(v => v.id === id)
  if (!volume) return { success: false, error: 'Reconnect the Steam library or change the default in Storage.' }
  return steam.installSteamGame(app, volume.slot)
}

function steamSource(source, list) {
  return list.find(v => path.dirname(source) === path.join(v.root, 'steamapps/common'))
}

// Match exactly one Steam manifest and its folder. Never infer a move from
// directory size or from an AppID alone while Steam still has both manifests.
function locate(row, list) {
  if (!row.source || !/^[1-9]\d*$/.test(row.app)) return
  const matches = list.map(v => path.join(v.root, 'steamapps', 'appmanifest_' + row.app + '.acf'))
    .filter(file => fs.existsSync(file))
  if (matches.length !== 1) return
  try {
    const m = parseManifest(matches[0])
    const dir = path.basename(row.source)
    if (!dir || dir === '.' || dir === '..' || m.appId !== row.app || m.installDir !== dir) return
    // Only accept settled builds. MovingFolder and partial first installs must wait.
    if (![4, 36, 38, 132, 134].includes(m.stateFlags) || (m.stateFlags !== 4 && !m.needsVerification)) return
    const folder = path.join(path.dirname(matches[0]), 'common', dir)
    if (!fs.statSync(folder).isDirectory()) return
    return { folder, needsVerification: m.needsVerification }
  } catch { return }
}

function savePath(db, sourceId, source, folder) {
  const result = db.prepare("UPDATE installations SET install_path=? WHERE game_source_id=? AND install_path=? AND install_state='installed'").run(folder, sourceId, source)
  if (result?.changes === 0 && !db.prepare("SELECT 1 FROM installations WHERE game_source_id=? AND install_path=? AND install_state='installed'").get(sourceId, folder)) {
    throw Error('Installation changed. Refresh Storage before continuing.')
  }
}

function reconcile(db, list = volumes()) {
  const repairs = new Map()
  if (!list.length) return repairs
  const rows = db.prepare(`SELECT s.id AS sourceId, s.store_game_id AS app, i.install_path AS source
    FROM installations i JOIN game_sources s ON s.id=i.game_source_id
    WHERE s.store='steam' AND s.owned=1 AND i.install_state='installed'`).all()
  for (const row of rows) {
    const match = locate(row, list)
    if (!match) continue
    if (match.folder !== row.source) {
      if (!steamSource(row.source, list) || fs.existsSync(row.source)) continue
      savePath(db, row.sourceId, row.source, match.folder)
    }
    if (match.needsVerification) repairs.set(row.sourceId, row.app)
  }
  return repairs
}

async function verify(db, sourceId) {
  const app = reconcile(db).get(sourceId)
  if (!app) return { success: false, error: 'Steam status changed. Refresh Storage.' }
  return steam.verifySteamGame(app)
}

// Steam can briefly publish a healthy manifest before marking files missing.
// Keep the move lock through verification and never launch a second repair.
async function finishMove(row, list, destination, {
  verifyFiles = steam.verifySteamGame,
  wait = () => new Promise(resolve => setTimeout(resolve, 2000)),
  now = Date.now,
} = {}) {
  const deadline = now() + 30 * 60 * 1000
  let requestedAt = null
  let healthy = 0
  while (now() < deadline) {
    const match = locate(row, list)
    if (match?.folder === destination && !match.needsVerification) {
      if (++healthy >= 3) return { success: true, verified: requestedAt !== null }
    } else {
      healthy = 0
      if (match?.folder === destination && match.needsVerification) {
        if (requestedAt === null) {
          requestedAt = now()
          const result = await verifyFiles(row.app).catch(() => null)
          if (!result?.success) return { success: true, needsVerification: true }
        } else if (now() - requestedAt >= 60000) {
          return { success: true, needsVerification: true }
        }
      }
    }
    await wait()
  }
  return { success: true, verificationPending: true }
}

async function moveSteam(db, sourceId, row, id, list = volumes(), send = steam.moveSteamGame, options) {
  const from = steamSource(row.source, list)
  const to = list.find(v => v.id === id)
  if (!from || !to || from.id === to.id || !/^[1-9]\d*$/.test(row.app)) throw Error('Refresh Steam libraries.')
  const manifest = volume => path.join(volume.root, 'steamapps', 'appmanifest_' + row.app + '.acf')
  const dir = path.basename(row.source)
  const destination = path.join(to.root, 'steamapps/common', dir)
  const valid = volume => {
    try {
      const m = parseManifest(manifest(volume))
      return m.appId === row.app && m.installDir === dir && m.stateFlags === 4
    } catch { return false }
  }
  if (!valid(from) || !fs.existsSync(row.source) || fs.existsSync(manifest(to)) || fs.existsSync(destination)) {
    throw Error('Check the Steam installation, pending updates and destination folder.')
  }
  const space = fs.statfsSync(to.root)
  if (parseManifest(manifest(from)).sizeOnDisk > space.bavail * space.bsize) throw Error('Not enough space.')
  const result = await send(row.app, to.slot)
  if (!result.success) throw Error('Steam could not start the move.')
  const deadline = Date.now() + 30 * 60 * 1000
  while (Date.now() < deadline) {
    const match = locate(row, list)
    if (match?.folder === destination) {
      savePath(db, sourceId, row.source, destination)
      return finishMove(row, list, destination, options)
    }
    await new Promise(resolve => setTimeout(resolve, 2000))
  }
  throw Error('Steam has not confirmed the move. Check Steam Storage before retrying.')
}

module.exports = { finishMove, locate, reconcile, verify, register, volumes, steamDefault, steamSource, install, moveSteam }
