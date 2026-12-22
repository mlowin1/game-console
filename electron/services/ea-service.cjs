const { getDatabase } = require('../database/db.cjs')
const eaApp = require('../integrations/ea/ea-app.cjs')
const playList = require('../integrations/ea/play-list.json')

const PLAY_PREFIX = 'playlist:'

function normalizeTitle(title) {
  return String(title).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
}

function slugify(title) {
  return normalizeTitle(title).replace(/ /g, '-')
}

function getSetting(key, fallback = null) {
  const row = getDatabase().prepare('SELECT value FROM app_settings WHERE key = ?').get(key)
  return row ? row.value : fallback
}

function isEaPlayEnabled() {
  return getSetting('ea_play_member') === '1'
}

function setEaPlayEnabled(enabled) {
  getDatabase().prepare(`
    INSERT INTO app_settings (key, value) VALUES ('ea_play_member', ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value
  `).run(enabled ? '1' : '0')
  return Boolean(enabled)
}

// launch_target format: "<contentId>|<executable>"
function encodeLaunchTarget(game) {
  return `${game.contentIds[0]}|${game.executable ?? ''}`
}

function decodeLaunchTarget(target) {
  const [contentId, executable] = String(target ?? '').split('|')
  return { contentId, executable: executable || null }
}

function findOrCreateGame(db, title, description) {
  const existing = db.prepare(`
    SELECT id FROM games WHERE LOWER(TRIM(title)) = LOWER(TRIM(?)) LIMIT 1
  `).get(title)
  if (existing) return existing.id
  return Number(db.prepare('INSERT INTO games (title, description) VALUES (?, ?)')
    .run(title, description).lastInsertRowid)
}

function upsertSource(db, { storeGameId, title, owned, description }) {
  let source = db.prepare(`
    SELECT id, game_id FROM game_sources WHERE store = 'ea' AND store_game_id = ? LIMIT 1
  `).get(storeGameId)
  if (source) {
    db.prepare('UPDATE game_sources SET owned = ? WHERE id = ?').run(owned ? 1 : 0, source.id)
    return { id: source.id, created: false }
  }
  const gameId = findOrCreateGame(db, title, description)
  const result = db.prepare(`
    INSERT INTO game_sources (game_id, store, store_game_id, owned) VALUES (?, 'ea', ?, ?)
  `).run(gameId, storeGameId, owned ? 1 : 0)
  return { id: Number(result.lastInsertRowid), created: true }
}

function upsertInstallation(db, sourceId, { installed, installPath, launchTarget }) {
  const existing = db.prepare('SELECT id, install_state FROM installations WHERE game_source_id = ? LIMIT 1').get(sourceId)
  const state = installed ? 'installed' : 'not_installed'
  if (existing) {
    db.prepare(`
      UPDATE installations
      SET install_state = ?, install_error = NULL, install_path = ?, launch_method = 'ea', launch_target = ?
      WHERE id = ?
    `).run(state, installPath ?? null, launchTarget ?? null, existing.id)
  } else {
    db.prepare(`
      INSERT INTO installations (game_source_id, install_state, install_path, launch_method, launch_target)
      VALUES (?, ?, ?, 'ea', ?)
    `).run(sourceId, state, installPath ?? null, launchTarget ?? null)
  }
}

function syncEa({ scanInstalledGames = eaApp.scanInstalledGames } = {}) {
  const installedGames = scanInstalledGames()
  const includePlayList = isEaPlayEnabled()
  const db = getDatabase()
  let added = 0
  let updated = 0

  db.transaction(() => {
    const installedTitles = new Set()
    for (const game of installedGames) {
      const result = upsertSource(db, {
        storeGameId: game.contentIds[0],
        title: game.title,
        owned: true,
        description: 'Available through the EA app.',
      })
      result.created ? added++ : updated++
      upsertInstallation(db, result.id, {
        installed: true,
        installPath: game.installPath,
        launchTarget: encodeLaunchTarget(game),
      })
      installedTitles.add(normalizeTitle(game.title))
    }

    // Games that disappeared from disk are marked not installed.
    const known = db.prepare(`
      SELECT gs.id, gs.store_game_id FROM game_sources gs
      WHERE gs.store = 'ea' AND gs.store_game_id NOT LIKE '${PLAY_PREFIX}%'
    `).all()
    const present = new Set(installedGames.map((game) => game.contentIds[0]))
    for (const source of known) {
      if (!present.has(source.store_game_id)) {
        db.prepare(`
          UPDATE installations SET install_state = 'not_installed', install_path = NULL
          WHERE game_source_id = ? AND install_state = 'installed'
        `).run(source.id)
      }
    }

    for (const title of playList.titles) {
      const storeGameId = `${PLAY_PREFIX}${slugify(title)}`
      if (installedTitles.has(normalizeTitle(title))) continue
      if (!includePlayList) {
        db.prepare("UPDATE game_sources SET owned = 0 WHERE store = 'ea' AND store_game_id = ?").run(storeGameId)
        continue
      }
      const result = upsertSource(db, {
        storeGameId,
        title,
        owned: true,
        description: 'Included with your EA Play membership.',
      })
      result.created ? added++ : updated++
      const installation = db.prepare('SELECT id FROM installations WHERE game_source_id = ?').get(result.id)
      if (!installation) upsertInstallation(db, result.id, { installed: false })
    }
  })()

  return {
    found: installedGames.length,
    added,
    updated,
    installed: installedGames.length,
    playListIncluded: includePlayList,
  }
}

function getEaConnectionStatus() {
  const app = eaApp.getEaAppStatus()
  return {
    available: app.wineAvailable,
    connected: app.installed,
    error: app.wineAvailable ? null : 'Wine is not installed.',
    installing: app.installing,
    installMessage: app.installMessage,
    eaPlay: isEaPlayEnabled(),
  }
}

// EA has no download API; installation happens in the EA app.
async function requestEaInstall(storeGameId) {
  const id = String(storeGameId)
  if (id.startsWith(PLAY_PREFIX)) {
    return eaApp.openEaApp('origin2://library/open').then((result) => result.success
      ? { success: true, handedOff: true, message: 'Find the game in the EA app and choose Install.' }
      : result)
  }
  return eaApp.openEaApp(`origin2://game/download?offerIds=${encodeURIComponent(id)}`).then((result) => result.success
    ? { success: true, handedOff: true, message: 'Continue the download in the EA app.' }
    : result)
}

function getEaInstallStatus(storeGameId) {
  const id = String(storeGameId)
  const match = eaApp.scanInstalledGames().find((game) => game.contentIds.includes(id) ||
    (id.startsWith(PLAY_PREFIX) && PLAY_PREFIX + slugify(game.title) === id))
  return match
    ? { state: 'installed', appId: id, progress: 100, installPath: match.installPath, launchTarget: encodeLaunchTarget(match) }
    : { state: 'not_installed', appId: id, progress: 0 }
}

async function launchEa(launchTarget, lifecycle = {}, { pollInterval = 2000, launchTimeout = 90000 } = {}) {
  const { contentId, executable } = decodeLaunchTarget(launchTarget)
  if (!contentId) return { success: false, error: 'No EA launch target provided' }

  const opened = await eaApp.openEaApp(`origin2://game/launch?offerIds=${encodeURIComponent(contentId)}&autoDownload=0`)
  if (!opened.success) return opened

  const startedAt = Date.now()
  let hasStarted = false
  const timer = setInterval(async () => {
    const running = await eaApp.isEaGameRunning(executable)
    if (!hasStarted && running) {
      hasStarted = true
      lifecycle.onStarted?.()
    } else if (hasStarted && !running) {
      clearInterval(timer)
      lifecycle.onExited?.()
    } else if (!hasStarted && Date.now() - startedAt >= launchTimeout) {
      clearInterval(timer)
      lifecycle.onFailed?.()
    }
  }, pollInterval)

  return { success: true }
}

module.exports = {
  PLAY_PREFIX,
  getEaConnectionStatus,
  getEaInstallStatus,
  isEaPlayEnabled,
  launchEa,
  requestEaInstall,
  setEaPlayEnabled,
  syncEa,
}
