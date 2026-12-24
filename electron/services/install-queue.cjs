// The queue holds intentions only. Once dispatched, the existing download task
// owns progress, cancellation and retries, including external EA handoffs.
function createInstallQueue({ db, start, blocked = () => false }) {
  db.exec(`CREATE TABLE IF NOT EXISTS install_queue (
    source_id INTEGER PRIMARY KEY, game_id INTEGER UNIQUE NOT NULL,
    store TEXT NOT NULL, app TEXT NOT NULL, position INTEGER NOT NULL
  )`)
  const source = db.prepare(`SELECT s.id AS sourceId,s.game_id AS gameId,g.title,s.store,s.store_game_id AS app
    FROM game_sources s JOIN games g ON g.id=s.game_id
    JOIN installations own ON own.game_source_id=s.id
    WHERE s.id=? AND s.owned=1 AND s.store IN ('steam','epic','gog','ea')
      AND NOT EXISTS (SELECT 1 FROM installations i JOIN game_sources a ON a.id=i.game_source_id
        WHERE a.game_id=s.game_id AND i.install_state IN ('installed','installing','downloading'))`)
  const rows = db.prepare('SELECT * FROM install_queue ORDER BY position,source_id')
  const remove = db.prepare('DELETE FROM install_queue WHERE source_id=?')
  const active = db.prepare(`SELECT 1 FROM installations WHERE install_state IN ('installing','downloading')
    UNION ALL SELECT 1 FROM game_sessions WHERE status IN ('launching','running') LIMIT 1`)
  const setting = db.prepare("SELECT value FROM app_settings WHERE key='install_queue_running'")
  const running = value => db.prepare("INSERT OR REPLACE INTO app_settings(key,value) VALUES ('install_queue_running',?)").run(value ? '1' : '0')
  let starting = false
  function snapshot() {
    const items = []
    for (const row of rows.all()) {
      const item = source.get(row.source_id)
      if (!item || item.gameId !== row.game_id || item.store !== row.store || item.app !== row.app) {
        remove.run(row.source_id)
      } else items.push(item)
    }
    let enabled = setting.get()?.value === '1'
    if (enabled && !items.length) {
      running(false)
      enabled = false
    }
    return { items, running: enabled }
  }
  function change(action, id) {
    const state = snapshot()
    if (action === 'start' || action === 'pause') {
      running(action === 'start' && state.items.length > 0)
    } else {
      if (!Number.isSafeInteger(id) || id < 1) throw Error('Invalid game source')
      if (action === 'add') {
        const item = source.get(id)
        if (!item) throw Error('Installation unavailable')
        db.prepare(`INSERT OR IGNORE INTO install_queue(source_id,game_id,store,app,position)
          VALUES(?,?,?,?,(SELECT COALESCE(MAX(position),0)+1 FROM install_queue))`).run(id,item.gameId,item.store,item.app)
      } else if (action === 'first') {
        db.prepare('UPDATE install_queue SET position=(SELECT MIN(position)-1 FROM install_queue) WHERE source_id=?').run(id)
      } else if (action === 'remove') remove.run(id)
      else throw Error('Unknown queue action')
    }
    return snapshot()
  }
  async function tick() {
    if (starting || setting.get()?.value !== '1' || active.get() || blocked()) return
    const item = snapshot().items[0]
    if (!item) return
    starting = true
    try {
      // installGame records the installation synchronously before its first await.
      const request = start(item.gameId,item.sourceId)
      remove.run(item.sourceId)
      snapshot()
      const result = await request
      if (!result.success) running(false)
    } catch (error) {
      running(false)
      throw error
    } finally { starting = false }
  }
  return { snapshot, change, tick, busy: () => starting || setting.get()?.value === '1' }
}
module.exports = { createInstallQueue }
