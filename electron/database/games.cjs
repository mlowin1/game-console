const { describe } = require('../services/windows-plan.cjs')
const { getDatabase } = require('./db.cjs')

function getGames() {
  const db = getDatabase()

  const games = db.prepare(`
    SELECT
      g.id,
      title,
      description,
      COALESCE(
        g.cover_override,
        g.cover_image
      ) AS cover_image,
      hero_image,
      logo_image,
      COALESCE((
        SELECT GROUP_CONCAT(DISTINCT gs.store)
        FROM game_sources gs
        WHERE gs.game_id = g.id
          AND gs.owned = 1
      ), '') AS stores,
      (
        SELECT MAX(gs.started_at)
        FROM game_sessions gs
        WHERE gs.game_id = g.id
          AND gs.status IN ('running', 'exited')
      ) AS last_played_at,
      (
        SELECT json_group_array(json_object('store', store, 'rating', rating,
          'store_game_id',store_game_id,'install_state',install_state,'local_verdict',local_verdict,
          'verdict',rating,'report_source',report_source,'reason',reason,'saved',saved,
          'platforms',platforms,'platform_date',platform_date))
        FROM (
          SELECT s.store,s.store_game_id,i.install_state,c.local_verdict,c.source AS report_source,c.reason,
            w.source_id AS saved,p.platforms,p.checked_at AS platform_date, COALESCE(c.local_verdict, c.verdict,
            CASE WHEN legacy.verdict='blocked' THEN 'blocked' ELSE 'unknown' END) AS rating
          FROM game_sources s
          LEFT JOIN installations i ON i.game_source_id=s.id
          LEFT JOIN source_compatibility c ON c.source_id=s.id
          LEFT JOIN windows_shortlist w ON w.source_id=s.id
          LEFT JOIN edition_platforms p ON p.source_id=s.id
          WHERE s.game_id=g.id AND s.owned=1
          ORDER BY CASE WHEN i.install_state='installed' THEN 0 ELSE 1 END, i.id, s.store, s.id
        )
      ) AS editions,
      CASE
        WHEN EXISTS (
          SELECT 1
          FROM game_sources gs
          JOIN installations i
            ON i.game_source_id = gs.id
          WHERE gs.game_id = g.id
            AND gs.owned = 1
            AND i.install_state = 'installed'
        )
        THEN 1
        ELSE 0
      END AS installed
    FROM games g
    LEFT JOIN game_compatibility legacy ON legacy.game_id=g.id
    WHERE EXISTS (SELECT 1 FROM game_sources s WHERE s.game_id = g.id AND s.owned = 1)
    ORDER BY g.title
  `).all()

  return games.map(({ editions, ...game }) => {
    const sources = JSON.parse(editions)
    return { ...game, windows: sources.map(describe).filter(Boolean), compat_verdict: sources[0]?.rating ?? 'unknown', compat_store: sources[0]?.store,
      compat_by_store: Object.fromEntries(sources.map(item => [item.store, item.rating])) }
  })
}

function getGameDetails(gameId) {
  const db = getDatabase()

  const game = db.prepare(`
    SELECT
      id,
      title,
      description,
      COALESCE(
        cover_override,
        cover_image
      ) AS cover_image,
      cover_image AS automatic_cover_image,
      cover_override,
      cover_source,
      hero_image
    FROM games
    WHERE id = ?
  `).get(gameId)

  if (!game) {
    return null
  }

  const sources = db.prepare(`
    SELECT
      gs.id AS source_id,
      gs.store,
      gs.store_game_id,
      gs.owned,
      i.install_state,
      i.install_path,
      i.launch_method,
      i.launch_target,
      c.local_verdict, c.tested_at, c.checked_at,
      w.source_id AS saved, p.platforms, p.checked_at AS platform_date,
      COALESCE(c.verdict, CASE WHEN legacy.verdict='blocked' THEN 'blocked' ELSE 'unknown' END) AS verdict,
      CASE WHEN c.verdict IS NULL AND legacy.verdict='blocked' THEN legacy.reason ELSE c.reason END AS reason,
      CASE WHEN c.verdict IS NULL AND legacy.verdict='blocked' THEN 'Cached warning' ELSE c.source END AS report_source
    FROM game_sources gs
    LEFT JOIN source_compatibility c ON c.source_id=gs.id
    LEFT JOIN windows_shortlist w ON w.source_id=gs.id
    LEFT JOIN edition_platforms p ON p.source_id=gs.id
    LEFT JOIN game_compatibility legacy ON legacy.game_id=gs.game_id
    LEFT JOIN installations i
      ON i.game_source_id = gs.id
    WHERE gs.game_id = ? AND gs.owned = 1
    ORDER BY
      CASE WHEN i.install_state = 'installed' THEN 0 ELSE 1 END,
      i.id, gs.store, gs.id
  `).all(gameId)

  const playStats = db.prepare(`
    SELECT
      COUNT(*) AS session_count,
      MAX(started_at) AS last_played_at,
      COALESCE(SUM(
        CASE
          WHEN status = 'exited' AND ended_at IS NOT NULL
            THEN MAX(0, CAST(strftime('%s', ended_at) AS INTEGER)
              - CAST(strftime('%s', started_at) AS INTEGER))
          ELSE 0
        END
      ), 0) AS total_play_seconds
    FROM game_sessions
    WHERE game_id = ?
      AND status IN ('running', 'exited')
  `).get(gameId)

  const providerPlaytime = db.prepare(`
    SELECT COALESCE(SUM(playtime_minutes), 0) AS minutes
    FROM game_sources
    WHERE game_id = ? AND owned = 1
  `).get(gameId).minutes * 60

  return {
    ...game,
    sources: sources.map(row => ({ ...row, windows: describe(row) })),
    session_count: playStats.session_count,
    last_played_at: playStats.last_played_at,
    total_play_seconds: Math.max(
      playStats.total_play_seconds,
      providerPlaytime
    ),
  }
}

function setCoverOverride(
  gameId,
  coverUrl
) {
  const db = getDatabase()

  const result = db.prepare(`
    UPDATE games
    SET cover_override = ?
    WHERE id = ?
  `).run(
    coverUrl,
    gameId
  )

  return result.changes > 0
}

function clearCoverOverride(gameId) {
  const db = getDatabase()

  const result = db.prepare(`
    UPDATE games
    SET cover_override = NULL
    WHERE id = ?
  `).run(gameId)

  return result.changes > 0
}

module.exports = {
  getGames,
  getGameDetails,
  setCoverOverride,
  clearCoverOverride,
}