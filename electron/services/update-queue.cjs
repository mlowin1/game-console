const fs = require('node:fs')
const { getDatabase } = require('../database/db.cjs')
const epic = require('../integrations/epic/legendary.cjs')
const gog = require('../integrations/gog/gog.cjs')

function eaRunning() {
  // Proton can truncate process names. Do not inspect arguments or credentials.
  return fs.readdirSync('/proc').some(pid => {
    if (!/^\d+$/.test(pid)) return false
    try {
      return fs.statSync('/proc/' + pid).uid === process.getuid() &&
        /^(EADesktop\.exe|EALaunchHelper\.?|EALauncher\.exe)$/i.test(fs.readFileSync('/proc/' + pid + '/comm', 'utf8').trim())
    } catch { return false }
  })
}

function createUpdateQueue({ moving = () => false, steam, check, openEa, db = getDatabase(), clients = { epic, gog },
  hour = () => new Date().getHours(), eaOpen = eaRunning, canOpenEa = () => true, idle = () => true, notify = () => {}, exists = fs.existsSync }) {
  const playing = db.prepare("SELECT 1 FROM game_sessions WHERE status IN ('running','launching') LIMIT 1")
  const source = db.prepare(`
    SELECT s.game_id AS game, s.store, s.store_game_id AS app, i.install_path AS path
    FROM game_sources s JOIN installations i ON i.game_source_id=s.id
    WHERE s.id=? AND s.owned=1 AND i.install_state='installed'
  `)
  const read = db.prepare('SELECT value FROM app_settings WHERE key=?')
  const save = db.prepare('INSERT OR REPLACE INTO app_settings (key,value) VALUES (?,?)')
  const windows = [
    { label: 'Any time', start: 0, end: 24 },
    { label: '22:00 – 06:00', start: 22, end: 6 },
    { label: '00:00 – 06:00', start: 0, end: 6 },
    { label: '06:00 – 12:00', start: 6, end: 12 },
    { label: '12:00 – 18:00', start: 12, end: 18 },
    { label: '18:00 – 00:00', start: 18, end: 24 },
  ]
  function settings() {
    const index = Number(read.get('patch_window')?.value)
    const selected = windows[index] || windows[0]
    const { start, end, label } = selected
    const h = hour()
    const allowed = start < end ? h >= start && h < end : h >= start || h < end
    return { label, allowed, reduced: read.get('patch_reduced')?.value === '1' }
  }
  function cycleSetting(key) {
    const current = settings()
    if (key === 'window') {
      const index = windows.findIndex(w => w.label === current.label)
      save.run('patch_window', String((index + 1) % windows.length))
    } else if (key === 'reduced') save.run('patch_reduced', current.reduced ? '0' : '1')
    else throw Error('Unknown update setting')
    return settings()
  }
  const marker = item => 'patch_' + item.store + '_' + item.sourceId
  const attempted = item => read.get(marker(item))?.value === item.version
  const blocked = () => steam.snapshot().updates.some(row => ['Requested','Updating'].includes(row.state))
  const failed = new Map()
  let current = null
  let scanning = false

  async function snapshot(force) {
    const reports = await check(force)
    return reports.map(report => ({ ...report, updates: report.updates.map(item => {
      if (current?.item.sourceId === item.sourceId && item.store !== 'ea') {
        return { ...item, state: 'Updating', progress: current.operation?.progress ?? 0,
          ...require('./transfer-stats.cjs').operationStats(current.operation) }
      }
      if (failed.get(item.sourceId) === item.version) return { ...item, state: 'Retry update' }
      return item
    }) }))
  }

  async function request(id, automatic = false) {
    if (!Number.isSafeInteger(id) || id < 1) throw Error('Invalid game source')
    if (current) return { success: false, reason: 'busy' }
    const original = source.get(id)
    if (!original) return { success: false, reason: 'changed' }
    const reports = await check(true)
    const item = reports.flatMap(report => report.updates).find(row => row.sourceId === id)
    const copy = source.get(id)
    if (!item || !copy || item.state === 'Updating' || item.store !== copy.store ||
        item.id !== copy.game || copy.app !== original.app || copy.path !== original.path ||
        !copy.path || !exists(copy.path)) return { success: false, reason: 'changed' }
    if (moving() || current || blocked()) return { success: false, reason: 'busy' }
    if (playing.get()) return { success: false, reason: 'playing' }
    if (automatic && (!steam.enabled() || !idle() || !settings().allowed || attempted(item))) return { success: false, reason: 'changed' }

    if (automatic && copy.store === 'ea' && !canOpenEa()) return { success: false, reason: 'busy' }
    const job = current = { item }
    try {
      save.run(marker(item), item.version)
      failed.delete(id)
      if (copy.store === 'ea') {
        if (!automatic || !eaOpen()) {
          const result = await openEa()
          if (!result.success) throw Error('EA unavailable')
        }
        return { success: true, handedOff: true }
      }
      const client = clients[copy.store]
      const { reduced } = settings()
      const result = copy.store === 'epic'
        ? await client.startOperation(copy.app, 'update', reduced)
        : client.startUpdate(copy.app, copy.path, reduced)
      if (!result.success) throw Error('Provider unavailable')
      const op = client.getOperation(copy.app)
      if (!op || op.action !== 'update') throw Error('Update missing')
      const finish = async () => {
        try {
          const latest = await check('invalidate')
          if (op.error || latest.some(report => report.updates.some(row =>
            row.sourceId === id && row.version === item.version))) failed.set(id, item.version)
        } catch { failed.set(id, item.version) }
        finally { current = null; notify() }
      }
      job.operation = op
      if (op.finished) void finish()
      else op.child.once('close', finish)
      return { success: true }
    } catch {
      failed.set(id, item.version)
      return { success: false, reason: 'client' }
    } finally {
      if (!job.operation) current = null
    }
  }

  async function tick() {
    if (scanning || current || !idle() || !steam.enabled() || !settings().allowed || playing.get()) return
    scanning = true
    try {
      await steam.tick()
      if (blocked()) return
      const reports = await check()
      const rows = reports.flatMap(report => report.updates)
      if (rows.some(row => row.state === 'Updating')) return
      const next = rows.find(item => !attempted(item))
      if (next && (next.store !== 'ea' || canOpenEa())) {
        const result = await request(next.sourceId, true)
        if (result.success || result.reason === 'client') notify()
      }
    } finally { scanning = false }
  }

  return { settings, cycleSetting, snapshot, request, tick, busy: () => Boolean(current),
    updatingGame: id => current?.item.id === id }
}
module.exports = { createUpdateQueue, eaRunning }
