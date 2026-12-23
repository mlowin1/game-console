const { getDatabase } = require('../database/db.cjs')
const epic = require('../integrations/epic/legendary.cjs')
const gog = require('../integrations/gog/gog.cjs')
const ea = require('./ea-service.cjs')

function compareVersions(pair) {
  const installed = pair?.installed?.trim?.()
  const latest = pair?.latest?.trim?.()
  if (!installed || !latest) return null
  // Store build labels are opaque, not semantic versions.
  return installed === latest ? 'Current' : 'Update available'
}

function eaReports(text, now) {
  const reports = new Map()
  for (const line of text.split('\n')) {
    if (!line.includes('sendInstallStatus)')) continue
    const raw = line.split('signal to SPA: [')[1]?.trim()
    if (!raw?.endsWith(']')) continue
    try {
      const item = JSON.parse(raw.slice(0, -1))
      const status = item.gameStatus
      if (!item.isBaseGame || status?.externalSource !== 'EA') continue
      const at = Date.parse(line.match(/\[(\d{4}-\d{2}-\d{2}T[^\]]+)\]/)?.[1])
      const id = String(item.masterTitleId)
      reports.delete(id)
      if (!Number.isFinite(at) || now - at > 86400000 || at > now + 60000 || !status.installed) continue
      const state = status.updating ? 'Updating' : status.updaterequired ? 'Update required'
        : status.updateavailable ? 'Update available'
        : status.updaterequired === false && status.updateavailable === false ? 'Current' : null
      if (state) reports.set(id, { state, at, version: String(item.localContentVersion || 'unknown') })
    } catch { /* EA may still be writing the last line. */ }
  }
  return reports
}

async function inspect(store, rows, providers, now) {
  const updates = []
  let checked = 0
  let reportedAt = null
  function add(row, state, version) {
    if (!state) return
    checked++
    if (state !== 'Current') updates.push({ id: row.id, sourceId: row.sourceId, title: row.title, store, state, version })
  }
  if (rows.length) {
    try {
      if (store === 'epic') {
        const pairs = await providers.epic.getVersionPairs()
        for (const row of rows) {
          const pair = pairs.find(p => p.id === row.appId && p.path === row.path)
          add(row, compareVersions(pair), pair?.latest)
        }
      } else if (store === 'gog') {
        const local = providers.gog.scanInstalledGames()
        const work = rows.slice()
        async function worker() {
          while (work.length) {
            const row = work.shift()
            const game = local.find(g => g.id === row.appId && g.installPath === row.path)
            if (!game) continue
            try {
              const pair = await providers.gog.getVersionPair(game)
              add(row, compareVersions(pair), pair?.latest)
            }
            catch { /* One failed lookup must not hide the other games. */ }
          }
        }
        await Promise.all([worker(), worker()])
      } else {
        const reports = eaReports(providers.ea.readEaStatusLog(), now)
        for (const row of rows) {
          const report = reports.get(row.appId)
          if (!report) continue
          reportedAt = Math.min(reportedAt ?? report.at, report.at)
          add(row, report.state, report.version)
        }
      }
    } catch { /* Return an incomplete check without leaking client diagnostics. */ }
  }
  return { store, checked, total: rows.length, reportedAt, updates }
}

function createStoreChecks({ db = getDatabase(), providers = { epic, gog, ea }, now = Date.now } = {}) {
  let cache, pending
  return async function check(force = false) {
    const rows = db.prepare(`
      SELECT g.id, g.title, s.id AS sourceId, s.store, s.store_game_id AS appId, i.install_path AS path
      FROM game_sources s JOIN games g ON g.id = s.game_id
      JOIN installations i ON i.game_source_id = s.id
      WHERE s.owned = 1 AND i.install_state = 'installed' AND s.store IN ('epic','gog','ea')
      ORDER BY s.id
    `).all()
    const key = JSON.stringify(rows)
    if (pending) {
      const active = pending
      const result = await active.promise
      return active.key === key && force !== 'invalidate' ? result : check(force)
    }
    if (force !== 'invalidate' && cache?.key === key && now() - cache.time < (force ? 3000 : 900000)) return cache.result
    const promise = Promise.all(['epic', 'gog', 'ea'].map(store =>
      inspect(store, rows.filter(row => row.store === store), providers, now())))
    pending = { key, promise }
    try {
      const result = await promise
      cache = { key, time: now(), result }
      return result
    } finally { pending = null }
  }
}

module.exports = { createStoreChecks, compareVersions, eaReports }
