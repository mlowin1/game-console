// Targets refer to a store entitlement. A future Windows provider must resolve
// its own installation, executable and settings on the destination system.
const clients = new Map([['steam','Steam'], ['epic','Epic Games Launcher'], ['gog','GOG'], ['ea','EA app']])
function launchTarget(row, environment) {
  if (environment === 'linux') return { environment, provider: row.launch_method }
  if (environment !== 'windows' || !clients.has(row.store) || !row.store_game_id) return null
  return { environment, store:row.store, appId:String(row.store_game_id), client:clients.get(row.store), provider:null }
}

function describe(row) {
  const target = launchTarget(row, 'windows')
  if (!target) return null
  const rating = row.local_verdict ?? row.verdict
  const denied = !row.local_verdict && row.report_source === 'Are We Anti-Cheat Yet' &&
    row.reason?.endsWith(' blocks Linux and Proton.')
  const category = rating === 'windows' ? 'required'
    : rating === 'blocked' ? (denied ? 'restricted' : 'review') : null
  const platforms = row.store === 'steam' ? row.platforms : null
  return { target, category, saved: Boolean(row.saved), platforms,
    checked: platforms ? row.platform_date : null, installed: row.install_state === 'installed' }
}

function setSaved(db, id, saved) {
  if (!Number.isSafeInteger(id) || typeof saved !== 'boolean') throw Error('Invalid Windows plan')
  const row = db.prepare('SELECT store,store_game_id FROM game_sources WHERE id=? AND owned=1').get(id)
  if (!row || !launchTarget(row,'windows')) throw Error('Unavailable edition')
  if (saved) db.prepare('INSERT OR IGNORE INTO windows_shortlist(source_id) VALUES (?)').run(id)
  else db.prepare('DELETE FROM windows_shortlist WHERE source_id=?').run(id)
}

function platformList(value) {
  if (!value || !['windows','mac','linux'].every(key => typeof value[key] === 'boolean')) return null
  return ['windows','mac','linux'].filter(key => value[key]).join(',') || null
}

// Use the exact Steam app ID only. Title matches on another store cannot
// establish the platforms shipped by that edition.
async function refreshPlatforms(db, fetch, delayMs, onProgress) {
  const rows = db.prepare(`SELECT s.id,s.store_game_id FROM game_sources s
    LEFT JOIN edition_platforms p ON p.source_id=s.id
    WHERE s.owned=1 AND s.store='steam' AND (p.checked_at IS NULL OR p.checked_at <= datetime('now','-7 days'))
    ORDER BY s.id`).all()
  const save = db.prepare(`INSERT OR REPLACE INTO edition_platforms(source_id, platforms, checked_at)
    SELECT id,?,CURRENT_TIMESTAMP FROM game_sources WHERE id=? AND owned=1 AND store='steam' AND store_game_id=?`)
  let updated = 0
  for (const row of rows) {
    const app = row.store_game_id
    if (!/^[1-9]\d*$/.test(app)) continue
    try {
      const data = await fetch('https://store.steampowered.com/api/appdetails?appids=' + app + '&filters=platforms')
      const platforms = data?.[app]?.success && platformList(data[app].data?.platforms)
      if (platforms) {
        save.run(platforms,row.id,app)
        if (++updated % 10 === 0) onProgress?.()
      }
    } catch (error) {
      if (!/HTTP 4(00|04)/.test(error.message)) break
    }
    if (delayMs > 0) await new Promise(resolve => setTimeout(resolve,delayMs))
  }
  if (updated) onProgress?.()
}
module.exports = { describe, launchTarget, setSaved, platformList, refreshPlatforms }
