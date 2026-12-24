const https = require('https')
const { getDatabase } = require('../database/db.cjs')

const CACHE_DAYS = 7
const MIN_PROTONDB_REPORTS = 10
const ANTI_CHEAT_URL =
  'https://raw.githubusercontent.com/AreWeAntiCheatYet/AreWeAntiCheatYet/HEAD/games.json'

function fetchJson(url) {
  return new Promise((resolve, reject) => {
    const request = https.get(
      url,
      { headers: { Accept: 'application/json', 'User-Agent': 'FinalForm' } },
      (response) => {
        if (response.statusCode === 404) {
          response.resume()
          resolve(null)
          return
        }

        if (response.statusCode !== 200) {
          response.resume()
          reject(new Error(`HTTP ${response.statusCode} from ${new URL(url).hostname}`))
          return
        }

        let body = ''
        response.setEncoding('utf8')
        response.on('data', (chunk) => { body += chunk })
        response.on('end', () => {
          try {
            resolve(JSON.parse(body))
          } catch (error) {
            reject(error)
          }
        })
      }
    )

    request.on('error', reject)
    request.setTimeout(15000, () => {
      request.destroy(new Error('Request timed out'))
    })
  })
}

function normalizeTitle(title) {
  return String(title ?? '').replace(/[™®©]/g, '').normalize('NFKC').toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
}

function buildAntiCheatIndex(entries) {
  const bySteamId = new Map()
  const byTitle = new Map()
  for (const entry of entries) {
    if (entry.storeIds?.steam) bySteamId.set(String(entry.storeIds.steam), entry)
    const key = normalizeTitle(entry.name)
    if (key) byTitle.set(key, byTitle.has(key) ? null : entry)
  }
  return { bySteamId, byTitle }
}

function protonReport(summary, matched) {
  const total = Number(summary?.total)
  const tier = String(summary?.tier ?? '').toLowerCase()
  const source = matched ? 'ProtonDB · Steam title match' : 'ProtonDB'
  if (!Number.isSafeInteger(total) || total < MIN_PROTONDB_REPORTS ||
      !['platinum', 'gold', 'silver', 'bronze', 'borked'].includes(tier)) {
    return { verdict: 'unknown', source, reason: 'Too few reliable reports to rate this edition.' }
  }
  const verdict = tier === 'borked' ? 'blocked' : tier === 'platinum' || tier === 'gold' ? 'playable' : 'setup'
  const advice = verdict === 'blocked' ? 'Players report that it does not run through Proton.'
    : verdict === 'setup' ? 'Expect workarounds or gameplay issues with Proton.'
    : 'Players report good results with Proton. Some setups need adjustments.'
  const caveat = matched ? ' Reports cover the Steam edition. This store version may differ.' : ''
  return { verdict, source, reason: tier[0].toUpperCase() + tier.slice(1) + ' · ' + total + ' reports. ' + advice + caveat }
}

async function checkGame(game, index, fetch) {
  const name = normalizeTitle(game.title)
  let steamId = game.store === 'steam' ? String(game.store_game_id) : null
  const entry = steamId ? index.bySteamId.get(steamId) ??
    (!index.byTitle.get(name)?.storeIds?.steam ? index.byTitle.get(name) : null) : index.byTitle.get(name)
  if (entry && ['Denied', 'Broken'].includes(entry.status)) {
    const protection = entry.anticheats?.join(', ') || 'Anti-cheat'
    return { verdict: 'blocked', source: 'Are We Anti-Cheat Yet',
      reason: protection + (entry.status === 'Denied' ? ' blocks Linux and Proton.' : ' has reported problems on Linux.') }
  }
  const matched = !steamId
  if (matched && name) {
    const search = await fetch('https://store.steampowered.com/api/storesearch/?term=' +
      encodeURIComponent(game.title) + '&l=en&cc=US')
    const exact = search?.items?.filter(item => item.type === 'app' && normalizeTitle(item.name) === name)
    if (exact?.length === 1) steamId = String(exact[0].id)
  }
  if (!steamId || !/^[1-9]\d*$/.test(steamId))
    return { verdict: 'unknown', source: null, reason: 'No unique Steam match for this store edition.' }
  if (!matched) {
    const data = await fetch('https://store.steampowered.com/api/appdetails?appids=' + steamId + '&filters=platforms')
    const platforms = data?.[steamId]?.data?.platforms
    if (game.id && data?.[steamId]?.success) {
      const list = require('./windows-plan.cjs').platformList(platforms)
      if (list) getDatabase().prepare('INSERT OR REPLACE INTO edition_platforms(source_id,platforms,checked_at) VALUES (?,?,CURRENT_TIMESTAMP)').run(game.id,list)
    }
    if (platforms?.linux === true)
      return { verdict: 'playable', source: 'Steam', reason: 'Steam lists a native Linux version for this game.' }
  }
  const summary = await fetch('https://www.protondb.com/api/v1/reports/summaries/' + steamId + '.json')
  return protonReport(summary, matched)
}

function setLocalCompatibility(id, verdict) {
  const db = getDatabase()
  if (!Number.isSafeInteger(id) || ![null, 'verified', 'setup', 'blocked', 'windows'].includes(verdict))
    throw Error('Invalid compatibility result')
  const owned = db.prepare('SELECT 1 FROM game_sources WHERE id=? AND owned=1').get(id)
  if (!owned) throw Error('Unknown store edition')
  db.prepare(`INSERT INTO source_compatibility (source_id,local_verdict,tested_at)
    VALUES (?, ?, CASE WHEN ? IS NULL THEN NULL ELSE CURRENT_TIMESTAMP END)
    ON CONFLICT(source_id) DO UPDATE SET local_verdict=excluded.local_verdict,tested_at=excluded.tested_at`)
    .run(id, verdict, verdict)
}

async function runRefresh({ force, fetch, delayMs, onProgress }) {
  const db = getDatabase()
  const rows = db.prepare(`
    SELECT gs.id, g.title, gs.store, gs.store_game_id
    FROM game_sources gs JOIN games g ON g.id=gs.game_id
    LEFT JOIN source_compatibility c ON c.source_id=gs.id
    WHERE gs.owned=1 AND (?=1 OR c.checked_at IS NULL OR datetime(c.checked_at) <= datetime('now','-' || ? || ' days'))
    ORDER BY EXISTS (SELECT 1 FROM installations i WHERE i.game_source_id=gs.id AND i.install_state='installed') DESC, gs.id
  `).all(force ? 1 : 0, CACHE_DAYS)
  const result = { checked: 0, blocked: 0, failed: 0 }
  if (!rows.length) return result
  const entries = await fetch(ANTI_CHEAT_URL)
  if (!Array.isArray(entries) || !entries.length) throw Error('Anti-cheat reports unavailable')
  const index = buildAntiCheatIndex(entries)
  const save = db.prepare(`
    INSERT INTO source_compatibility (source_id,verdict,reason,source,checked_at)
    VALUES (?,?,?,?,CURRENT_TIMESTAMP)
    ON CONFLICT(source_id) DO UPDATE SET verdict=excluded.verdict,reason=excluded.reason,
      source=excluded.source,checked_at=excluded.checked_at
  `)
  for (const row of rows) {
    try {
      const report = await checkGame(row, index, fetch)
      save.run(row.id, report.verdict, report.reason, report.source)
      result.checked++
      if (report.verdict === 'blocked') result.blocked++
    } catch {
      // Retain cached evidence when offline or rate limited.
      result.failed++
    }
    if ((result.checked + result.failed) % 10 === 0) onProgress?.()
    if (delayMs > 0) await new Promise(resolve => setTimeout(resolve, delayMs))
  }
  return result
}

let refreshPromise
function refreshCompatibility({ force = false, fetch = fetchJson, delayMs = 350, onProgress } = {}) {
  refreshPromise ??= runRefresh({ force, fetch, delayMs, onProgress }).finally(async () => {
    await require('./windows-plan.cjs').refreshPlatforms(getDatabase(), fetch, delayMs, onProgress)
  }).finally(() => { refreshPromise = null })
  return refreshPromise
}
module.exports = { refreshCompatibility, setLocalCompatibility, checkGame, buildAntiCheatIndex }
