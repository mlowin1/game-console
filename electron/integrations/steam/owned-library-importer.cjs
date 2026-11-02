const {
  getDatabase,
} = require('../../database/db.cjs')

function importOwnedSteamGames(ownedGames) {
  const db = getDatabase()

  let added = 0
  let updated = 0

  const importLibrary = db.transaction(() => {
    for (const steamGame of ownedGames) {
      let source = db.prepare(`
        SELECT
          gs.id AS source_id,
          gs.game_id
        FROM game_sources gs
        WHERE gs.store = 'steam'
          AND gs.store_game_id = ?
        LIMIT 1
      `).get(steamGame.appId)

      if (source) {
        db.prepare(`
          UPDATE game_sources
          SET owned = 1, playtime_minutes = ?
          WHERE id = ?
        `).run(
          steamGame.playtimeMinutes ?? 0,
          source.source_id
        )

        updated += 1
        continue
      }

      /*
       * Try to match an existing game by title before
       * creating another game record.
       */
      let game = db.prepare(`
        SELECT id
        FROM games
        WHERE LOWER(TRIM(title)) =
              LOWER(TRIM(?))
        LIMIT 1
      `).get(steamGame.name)

      let gameId

      if (game) {
        gameId = game.id
      } else {
        const result = db.prepare(`
          INSERT INTO games (
            title
          )
          VALUES (?)
        `).run(steamGame.name)

        gameId =
          Number(result.lastInsertRowid)
      }

      const sourceResult = db.prepare(`
        INSERT INTO game_sources (
          game_id,
          store,
          store_game_id,
          owned
        )
        VALUES (?, 'steam', ?, 1)
      `).run(
        gameId,
        steamGame.appId
      )

      const sourceId =
        Number(sourceResult.lastInsertRowid)

      db.prepare(`
        UPDATE game_sources
        SET playtime_minutes = ?
        WHERE id = ?
      `).run(steamGame.playtimeMinutes ?? 0, sourceId)

      /*
       * Ownership does NOT imply installation.
       *
       * The local Steam scanner is responsible for
       * changing this to "installed" when it finds
       * an appmanifest.
       */
      db.prepare(`
        INSERT INTO installations (
          game_source_id,
          install_state,
          install_path,
          launch_method,
          launch_target
        )
        VALUES (
          ?,
          'not_installed',
          NULL,
          'steam',
          ?
        )
      `).run(
        sourceId,
        `steam://install/${steamGame.appId}`
      )

      added += 1
    }
  })

  importLibrary()

  // Drop leftover demo/stale Steam entries the account doesn't actually own.
  // Skipped when the owned list is empty so a failed fetch never wipes data.
  let removed = 0
  if (ownedGames.length > 0) {
    const ownedIds = new Set(ownedGames.map((game) => String(game.appId)))
    const stale = db.prepare(`
      SELECT gs.id, gs.game_id, gs.store_game_id
      FROM game_sources gs
      LEFT JOIN installations i ON i.game_source_id = gs.id
      WHERE gs.store = 'steam'
        AND COALESCE(i.install_state, 'not_installed') != 'installed'
    `).all().filter((row) => !ownedIds.has(String(row.store_game_id)))

    db.transaction(() => {
      for (const row of stale) {
        db.prepare('DELETE FROM installations WHERE game_source_id = ?').run(row.id)
        db.prepare('DELETE FROM game_sources WHERE id = ?').run(row.id)
        const remaining = db.prepare('SELECT COUNT(*) AS n FROM game_sources WHERE game_id = ?').get(row.game_id).n
        if (remaining === 0) db.prepare('DELETE FROM games WHERE id = ?').run(row.game_id)
        removed += 1
      }
    })()
  }

  return {
    removed,
    total: ownedGames.length,
    added,
    updated,
  }
}

module.exports = {
  importOwnedSteamGames,
}