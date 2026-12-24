const { getDatabase } = require('../database/db.cjs')
const gog = require('../integrations/gog/gog.cjs')

const USERNAME_KEY = 'gog_username'
const ZERO_BYTES = { downloadedBytes: 0, totalBytes: 0, stagedBytes: 0, totalStageBytes: 0 }

function getSetting(key) {
  return getDatabase().prepare('SELECT value FROM app_settings WHERE key = ?').get(key)?.value ?? null
}

function setSetting(key, value) {
  if (value === null) {
    getDatabase().prepare('DELETE FROM app_settings WHERE key = ?').run(key)
    return
  }
  getDatabase().prepare(`
    INSERT INTO app_settings (key, value) VALUES (?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value
  `).run(key, String(value))
}

function getGogConnectionStatus() {
  const tool = gog.getToolStatus()
  const connected = tool.available && tool.gogdlInstalled && require('node:fs').existsSync(gog.getAuthPath())
  return {
    available: tool.available,
    connected,
    username: connected ? getSetting(USERNAME_KEY) : null,
    error: tool.available ? null : tool.error,
  }
}

// openLogin(url, extractCode) resolves with GOG's one-time code once the user signs in.
async function connectGog(openLogin, options = {}) {
  await gog.ensureGogdl(options)
  const code = await openLogin(gog.AUTH_URL, gog.extractAuthCode)
  if (!code) throw new Error('GOG sign-in was cancelled.')
  await gog.exchangeAuthCode(code)

  const credentials = await gog.getCredentials()
  if (credentials?.access_token) {
    try {
      const user = await gog.getUserData(credentials.access_token)
      setSetting(USERNAME_KEY, user.username)
    } catch {}
  }
  return getGogConnectionStatus()
}

function disconnectGog() {
  gog.disconnect()
  setSetting(USERNAME_KEY, null)
  return { success: true }
}

function findOrCreateGame(db, title) {
  const existing = db.prepare(`
    SELECT id FROM games WHERE LOWER(TRIM(title)) = LOWER(TRIM(?)) LIMIT 1
  `).get(title)
  if (existing) return existing.id
  return Number(db.prepare('INSERT INTO games (title, description) VALUES (?, ?)')
    .run(title, 'Available on GOG.').lastInsertRowid)
}

function upsertOwnedGame(db, game, installed) {
  let source = db.prepare(`
    SELECT id FROM game_sources WHERE store = 'gog' AND store_game_id = ? LIMIT 1
  `).get(game.id)
  let created = false

  if (source) {
    db.prepare('UPDATE game_sources SET owned = 1 WHERE id = ?').run(source.id)
  } else {
    const result = db.prepare(`
      INSERT INTO game_sources (game_id, store, store_game_id, owned) VALUES (?, 'gog', ?, 1)
    `).run(findOrCreateGame(db, game.title), game.id)
    source = { id: Number(result.lastInsertRowid) }
    created = true
  }

  const platform = installed?.platform ?? gog.preferredPlatform(game.platforms)
  const operation = gog.getOperation(game.id)
  const downloading = Boolean(operation && !operation.finished)
  const state = installed ? 'installed' : downloading ? 'installing' : 'not_installed'
  const existing = db.prepare('SELECT id, install_state FROM installations WHERE game_source_id = ? LIMIT 1').get(source.id)

  if (existing) {
    const keepState = !installed && !downloading && ['installing', 'downloading', 'failed', 'cancelled'].includes(existing.install_state)
    db.prepare(`
      UPDATE installations
      SET install_state = ?, install_path = ?, launch_method = 'gog', launch_target = ?
      WHERE id = ?
    `).run(keepState ? existing.install_state : state, installed?.installPath ?? null, platform, existing.id)
  } else {
    db.prepare(`
      INSERT INTO installations (game_source_id, install_state, install_path, launch_method, launch_target)
      VALUES (?, ?, ?, 'gog', ?)
    `).run(source.id, state, installed?.installPath ?? null, platform)
  }

  return created
}

// Drops GOG entries no longer in the account (including demo data) and any game left without a source.
function removeStaleSources(db, ownedIds) {
  const stale = db.prepare("SELECT id, game_id, store_game_id FROM game_sources WHERE store = 'gog'")
    .all()
    .filter((row) => !ownedIds.has(row.store_game_id))

  for (const row of stale) {
    db.prepare('DELETE FROM game_sources WHERE id = ?').run(row.id)
    const remaining = db.prepare('SELECT COUNT(*) AS count FROM game_sources WHERE game_id = ?').get(row.game_id).count
    if (remaining === 0) db.prepare('DELETE FROM games WHERE id = ?').run(row.game_id)
  }
  return stale.length
}

async function syncGog({
  additionsOnly = false,
  getCredentials = gog.getCredentials,
  listOwnedGames = gog.listOwnedGames,
  scanInstalledGames = gog.scanInstalledGames,
} = {}) {
  const credentials = await getCredentials()
  if (!credentials) throw new Error('GOG is not connected. Sign in first.')

  const owned = await listOwnedGames(credentials.access_token)
  const installedById = new Map(scanInstalledGames().map((game) => [game.id, game]))
  const db = getDatabase()
  let added = 0

  db.transaction(() => {
    for (const game of owned) {
      if (additionsOnly && db.prepare("SELECT 1 FROM game_sources WHERE store='gog' AND store_game_id=? AND owned=1").get(String(game.id))) continue
      if (upsertOwnedGame(db, game, installedById.get(game.id))) added += 1
    }
    if (!additionsOnly) removeStaleSources(db, new Set(owned.map((game) => game.id)))
  })()

  return {
    found: owned.length,
    added,
    installed: owned.filter((game) => installedById.has(game.id)).length,
  }
}

function getGogInstallStatus(gameId) {
  const id = String(gameId)
  const operation = gog.getOperation(id)

  if (operation && !operation.finished) {
    return {
      state: 'installing',
      appId: id,
      progress: operation.progress,
      ...require('./transfer-stats.cjs').operationStats(operation),
      downloadedBytes: operation.downloadedBytes,
      totalBytes: operation.totalBytes,
      stagedBytes: 0,
      totalStageBytes: 0,
    }
  }

  const installed = gog.scanInstalledGames().find((game) => game.id === id)
  if (installed) {
    return { state: 'installed', appId: id, progress: 100, ...ZERO_BYTES, installPath: installed.installPath, launchTarget: id }
  }

  if (operation?.finished && operation.error) {
    return { state: 'unknown', appId: id, progress: operation.progress, ...ZERO_BYTES, error: operation.error }
  }

  return { state: 'not_installed', appId: id, progress: 0, ...ZERO_BYTES }
}

function requestGogInstall(gameId, platform) {
  return gog.startInstall(gameId, platform)
}

function removeGogGame(gameId) {
  const installed = gog.scanInstalledGames().find((game) => game.id === String(gameId))
  if (!installed) return { success: false, error: 'This game is not installed.' }
  return gog.uninstallGame(installed.installPath)
}

function launchGog(gameId, lifecycle, options) {
  const installed = gog.scanInstalledGames().find((game) => game.id === String(gameId))
  if (!installed) return Promise.resolve({ success: false, error: 'This GOG game is not installed.' })
  return gog.launchGame(installed, lifecycle, { options })
}

module.exports = {
  connectGog,
  disconnectGog,
  getGogConnectionStatus,
  getGogInstallStatus,
  launchGog,
  removeGogGame,
  requestGogInstall,
  syncGog,
}
