const {
  getDatabase,
} = require('../database/db.cjs')

const {
  installSteamGame,
  uninstallSteamGame,
} = require('../installers/steam.cjs')

const {
  installEpicGame,
  uninstallEpicGame,
} = require('../installers/epic.cjs')

const {
  getSteamInstallStatus,
} = require('./steam-install-status-service.cjs')

const {
  getEpicInstallStatus,
} = require('./epic-service.cjs')
const {
  getEaInstallStatus,
  requestEaInstall,
} = require('./ea-service.cjs')
const gogService = require('./gog-service.cjs')
const gogIntegration = require('../integrations/gog/gog.cjs')
const {
  cancelOperation: cancelEpicOperation,
} = require('../integrations/epic/legendary.cjs')

function updateInstallation(sourceId, state, error = null) {
  getDatabase().prepare(`
    UPDATE installations
    SET install_state = ?, install_error = ?
    WHERE game_source_id = ?
  `).run(state, error, sourceId)
}

function getPreferredSource(gameId, sourceId = null) {
  const db = getDatabase()

  return db.prepare(`
    SELECT
      g.title,
      gs.id AS source_id,
      gs.store,
      gs.store_game_id,
      gs.owned,
      i.install_state,
      i.install_path,
      i.install_error,
      i.launch_target
    FROM games g
    JOIN game_sources gs
      ON gs.game_id = g.id
    LEFT JOIN installations i
      ON i.game_source_id = gs.id
    WHERE g.id = ?
      AND gs.owned = 1 AND (? IS NULL OR gs.id = ?)
    ORDER BY
      CASE
        WHEN i.install_state = 'installed'
          THEN 0
        ELSE 1
      END,
      CASE
        WHEN gs.store = 'steam'
          THEN 0
        ELSE 1
      END
    LIMIT 1
  `).get(gameId, sourceId, sourceId)
}

async function installGame(gameId, sourceId) {
  const source =
    getPreferredSource(gameId, sourceId)

  if (!source) {
    return {
      success: false,
      error:
        'No owned game source found',
    }
  }

  if (['installing', 'downloading', 'installed'].includes(source.install_state)) {
    return { success: false, error: 'This copy is already installed or in progress.' }
  }

  console.log(
    `Installing ${source.title} from ${source.store}`
  )

  const providers = {
    steam: installSteamGame,
    epic: installEpicGame,
    ea: requestEaInstall,
    gog: id => gogService.requestGogInstall(id, source.launch_target),
  }
  if (!Object.hasOwn(providers, source.store)) {
    return { success: false, error: 'Unsupported storefront' }
  }
  checks.delete(source.source_id)
  updateInstallation(source.source_id, 'installing')
  let result
  try {
    result = await providers[source.store](source.store_game_id)
  } catch (error) {
    result = { success: false, error: error.message }
  }
  if (!result.success) {
    getDatabase().prepare(`
      UPDATE installations SET install_state = 'failed', install_error = ?
      WHERE game_source_id = ? AND install_state = 'installing'
    `).run(result.error ?? 'Install failed.', source.source_id)
  }
  return { ...result, store: source.store }
}

function uninstallGame(gameId, sourceId) {
  const source =
    getPreferredSource(gameId, sourceId)

  if (!source) {
    return {
      success: false,
      error:
        'No owned game source found',
    }
  }

  if (
    source.install_state !==
    'installed'
  ) {
    return {
      success: false,
      error:
        'Game is not installed',
    }
  }

  console.log(
    `Uninstalling ${source.title} from ${source.store}`
  )

  switch (source.store) {
    case 'steam':
      return uninstallSteamGame(
        source.store_game_id
      )

    case 'epic':
      return uninstallEpicGame(
        source.store_game_id
      )

    case 'gog': {
      const removed = gogService.removeGogGame(source.store_game_id)
      if (removed.success) updateInstallation(source.source_id, 'not_installed')
      return removed
    }

    case 'ea':
      return require('../integrations/ea/ea-app.cjs')
        .openEaApp('origin2://library/open')
        .then((result) => result.success
          ? { success: true, handedOff: true, message: 'Uninstall the game from the EA app library.' }
          : result)

    default:
      return {
        success: false,
        error:
          `Uninstallation from ${source.store} is not implemented`,
      }
  }
}

// Only reconcile a removal requested for this copy. A missing status is
// different from a positive report that the game is absent.
async function checkRemoval(gameId, sourceId) {
  const source = getPreferredSource(gameId, sourceId)
  if (!source) return { error: 'Missing game source' }
  if (source.install_state === 'not_installed') return { removed: true }
  if (source.install_state !== 'installed') return { error: 'Installation changed.' }
  const status = await readStatus(source)
  if (status.unavailable) return { unavailable: true }
  if (status.error) return { error: status.error }
  if (status.state !== 'not_installed') return { removed: false }
  const result = getDatabase().prepare(`
    UPDATE installations SET install_state = 'not_installed', install_path = NULL, install_error = NULL
    WHERE game_source_id = ? AND install_state = 'installed'
  `).run(sourceId)
  return { removed: Boolean(result.changes) }
}

async function getGameInstallStatus(
  gameId
) {
  const source =
    getPreferredSource(gameId)

  if (!source) {
    return {
      state: 'not_installed',
      progress: 0,
    }
  }

  if (
    source.install_state === 'failed' ||
    source.install_state === 'cancelled'
  ) {
    return {
      store: source.store,
      state: source.install_state,
      progress: 0,
      downloadedBytes: 0,
      totalBytes: 0,
      error: source.install_error,
    }
  }

  return readStatus(source)
}

async function readStatus(source) {
  const readers = {
    steam: getSteamInstallStatus, epic: getEpicInstallStatus,
    gog: gogService.getGogInstallStatus, ea: getEaInstallStatus,
  }
  const status = Object.hasOwn(readers, source.store)
    ? await readers[source.store](source.store_game_id)
    : { state: 'unknown', error: 'Unsupported storefront' }
  return { ...status, store: source.store }
}

function progressFor(status) {
  const count = value => Number.isFinite(value) && value > 0 ? value : 0
  const total = count(status.totalBytes)
  const done = count(status.downloadedBytes)
  const staging = count(status.totalStageBytes)
  const staged = count(status.stagedBytes)
  const percent = value => Math.min(100, Math.max(0, value))
  if (status.state === 'installed') return { phase: 'Installed', progress: 100 }
  if (status.store === 'ea') return { phase: 'Continue in the EA app', progress: null, external: true }
  if (total && done < total) {
    return { phase: 'Downloading', progress: 100 * done / total, downloadedBytes: done, totalBytes: total }
  }
  if (staging && staged < staging) {
    return { phase: 'Staging files', progress: 100 * staged / staging, downloadedBytes: staged, totalBytes: staging }
  }
  if (total || staging || status.progress >= 100) {
    return { phase: 'Finalizing', progress: null, downloadedBytes: 0, totalBytes: 0 }
  }
  if (status.store === 'steam' && status.state === 'not_installed') {
    return { phase: 'Waiting for Steam', progress: null, external: true }
  }
  const progress = count(status.progress)
  return { phase: progress || done ? 'Downloading' : 'Preparing', progress: progress ? percent(progress) : null,
    downloadedBytes: done, totalBytes: 0 }
}

// Retry status reads only. Reissuing an install could start a second download.
const checks = new Map()

async function pollStatus(row) {
  const key = row.source_id
  let entry = checks.get(key)
  if (!entry) {
    entry = { failures: 0, next: 0 }
    checks.set(key, entry)
  }
  if (Date.now() < entry.next) return null
  if (!entry.pending) {
    entry.pending = readStatus(row).catch(() => null)
  }
  let timer
  const deadline = new Promise(resolve => {
    timer = setTimeout(() => resolve('timeout'), 2500)
  })
  const status = await Promise.race([entry.pending, deadline])
  clearTimeout(timer)
  if (checks.get(key) !== entry) return null
  if (status !== 'timeout') entry.pending = null
  if (status && status !== 'timeout' && !status.unavailable) {
    checks.delete(key)
    return status
  }
  entry.failures++
  entry.next = Date.now() + Math.min(30000, 2000 * 2 ** (entry.failures - 1))
  return null
}

async function refreshTask(row) {
  if (['failed', 'cancelled'].includes(row.saved_state)) {
    return { ...row, state: row.saved_state, progress: null, error: row.install_error }
  }
  const status = await pollStatus(row)
  if (!status) {
    return { ...row, state: row.saved_state, progress: null, unavailable: true,
      phase: 'Status unavailable · Retrying automatically' }
  }
  let state = status.state
  let error = status.error
  if (state === 'not_installed' && ['steam', 'ea'].includes(row.store)) {
    state = 'installing'
  } else if (state === 'not_installed' || state === 'unknown') {
    state = 'failed'
    error ||= 'Installation is no longer active. Retry to start again.'
  }
  const display = progressFor(status)
  if (state === 'installing' || state === 'downloading') {
    state = display.phase === 'Downloading' ? 'downloading' : 'installing'
  }
  // An async provider lookup must not undo cancellation or a concurrent sync.
  if (state !== row.saved_state) {
    const installed = state === 'installed'
    const result = getDatabase().prepare(`
      UPDATE installations SET install_state = ?, install_error = ?,
        install_path = COALESCE(?, install_path), launch_target = COALESCE(?, launch_target)
      WHERE game_source_id = ? AND install_state = ?
    `).run(state, error ?? null, installed ? status.installPath ?? null : null,
      installed && row.store !== 'gog' ? status.launchTarget ?? null : null,
      row.source_id, row.saved_state)
    if (!result.changes) return null
  }
  return { ...row, ...status, ...display, state, error }
}

async function getDownloadTasks() {
  const db = getDatabase()
  const rows = db.prepare(`
    SELECT
      gs.id AS source_id,
      g.id AS game_id,
      g.title,
      COALESCE(g.cover_override, g.cover_image) AS cover_image,
      gs.store,
      gs.store_game_id,
      i.install_state AS saved_state,
      i.install_error
    FROM installations i
    JOIN game_sources gs ON gs.id = i.game_source_id
    JOIN games g ON g.id = gs.game_id
    WHERE gs.owned = 1
      AND i.install_state IN ('installing', 'downloading', 'failed', 'cancelled')
    ORDER BY
      CASE WHEN i.install_state IN ('installing', 'downloading') THEN 0 ELSE 1 END,
      g.title
  `).all()

  const active = new Set(rows.filter(row => ['installing', 'downloading'].includes(row.saved_state))
    .map(row => row.source_id))
  for (const id of checks.keys()) {
    if (!active.has(id)) checks.delete(id)
  }
  const tasks = await Promise.all(rows.map(async row => {
    try {
      return await refreshTask(row)
    } catch (error) {
      console.error('Install status unavailable:', row.store, error.message)
      return { ...row, state: row.saved_state, phase: 'Checking status…', progress: null }
    }
  }))
  return tasks.filter(Boolean)
}

function cancelGameInstall(gameId, sourceId) {
  const source = getPreferredSource(gameId, sourceId)

  if (!source) {
    return { success: false, error: 'No owned game source found' }
  }

  if (!['installing', 'downloading'].includes(source.install_state)) {
    return { success: false, error: 'Download is no longer active.' }
  }

  if (source.store === 'steam') {
    return {
      success: false,
      store: 'steam',
      error: 'Steam manages this download. Cancel it from the Steam client.',
    }
  }

  if (source.store === 'gog') {
    const cancelled = gogIntegration.cancelOperation(source.store_game_id)
    if (cancelled.success) updateInstallation(source.source_id, 'cancelled', 'Cancelled by user')
    return cancelled
  }

  if (source.store !== 'epic') {
    return {
      success: false,
      error: `Cancelling ${source.store} downloads is not supported`,
    }
  }

  const result = cancelEpicOperation(source.store_game_id)
  if (result.success) {
    updateInstallation(source.source_id, 'cancelled', 'Cancelled by user')
  }

  return result
}

function dismissDownloadTask(gameId, sourceId) {
  const source = getPreferredSource(gameId, sourceId)

  const handoff = source?.install_state === 'installing' && (source.store === 'ea' ||
    (source.store === 'steam' && getSteamInstallStatus(source.store_game_id).state === 'not_installed'))
  if (!source || (!handoff && !['failed', 'cancelled'].includes(source.install_state))) {
    return false
  }

  updateInstallation(source.source_id, 'not_installed')
  return true
}

module.exports = {
  installGame,
  uninstallGame,
  checkRemoval,
  getGameInstallStatus,
  getDownloadTasks,
  cancelGameInstall,
  dismissDownloadTask,
}