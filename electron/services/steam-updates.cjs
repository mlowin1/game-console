const { getDatabase } = require('../database/db.cjs')
const { getSteamUpdates } = require('./steam-install-status-service.cjs')
const { installSteamGame } = require('../installers/steam.cjs')

function createSteamUpdates({ db = getDatabase(), scan = getSteamUpdates,
  queue = installSteamGame, now = Date.now } = {}) {
  const get = db.prepare('SELECT value FROM app_settings WHERE key = ?')
  const put = db.prepare('INSERT OR REPLACE INTO app_settings (key, value) VALUES (?, ?)')
  const playing = db.prepare("SELECT 1 FROM game_sessions WHERE status IN ('launching', 'running') LIMIT 1")
  const pending = new Map()
  const enabled = () => (get.get('game_auto_updates') ?? get.get('steam_auto_updates'))?.value === '1'
  const marker = id => 'steam_update_request_' + id

  function snapshot() {
    const { updates, unavailable, steamworks } = scan()
    function status(row) {
      const prior = pending.get(row.appId)
      let state = row.state ?? (row.active ? 'Updating' : row.paused ? 'Paused' : 'Update pending')
      if (row.active || prior?.build !== row.targetBuild) pending.delete(row.appId)
      else if (prior) {
        state = prior.failed || now() - prior.at >= 60000 ? 'Not started' : 'Requested'
      }
      return { ...row, state }
    }
    const rows = updates.map(status)
    const component = steamworks && status({ ...steamworks, appId: '228980', active: steamworks.state === 'Updating' })
    if (!unavailable) {
      for (const id of pending.keys()) if (component?.appId !== id && !rows.some(row => row.appId === id)) pending.delete(id)
    }
    return { updates: rows, steamworks: component ?? null, unavailable, automatic: enabled() }
  }

  async function request(id, automatic = false) {
    if (typeof id !== 'string' || !/^[1-9]\d*$/.test(id)) throw Error('Invalid AppID')
    if (playing.get()) return { success: false, reason: 'playing' }
    const data = snapshot()
    const game = !automatic && id === '228980' ? data.steamworks : data.updates.find(row => row.appId === id)
    if (!game || game.active || game.state === 'Requested') return { success: false, reason: 'changed' }
    if (automatic && (!enabled() || get.get(marker(id))?.value === game.targetBuild)) return { success: false }
    const attempt = { build: game.targetBuild, at: now() }
    pending.set(id, attempt)
    try {
      const result = await queue(id)
      if (!result.success) throw Error('Steam failed')
      put.run(marker(id), game.targetBuild)
      return { success: true }
    } catch {
      attempt.failed = true
      return { success: false, reason: 'client' }
    }
  }

  async function tick() {
    if (!enabled() || playing.get()) return
    const rows = snapshot().updates
    if (rows.some(row => row.active || row.state === 'Requested')) return
    const next = rows.find(row => row.state !== 'Not started' && get.get(marker(row.appId))?.value !== row.targetBuild)
    if (next) await request(next.appId, true)
  }
  function setEnabled(value) {
    if (typeof value !== 'boolean') throw Error('Expected boolean')
    put.run('game_auto_updates', value ? '1' : '0')
    return value
  }
  return { snapshot, setEnabled, enabled, request, tick }
}

module.exports = { createSteamUpdates }
