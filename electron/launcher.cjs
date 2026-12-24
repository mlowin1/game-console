const { getDatabase } = require('./database/db.cjs')
const { launchNative } = require('./launchers/native.cjs')
const { launchSteam } = require('./launchers/steam.cjs')
const { launchEpic } = require('./launchers/epic.cjs')
const { launchEa } = require('./services/ea-service.cjs')
const { launchGog } = require('./services/gog-service.cjs')
const {
  createSession,
  updateSessionStatus,
  endSession,
  getGameRuntimeStatus,
  monitorSteamSession,
} = require('./services/game-session-service.cjs')

async function launchGame(gameId, lifecycle = {}) {
  const db = getDatabase()

  const id = lifecycle.sourceId ?? null
  if (id !== null && !Number.isSafeInteger(id)) throw Error("Invalid edition")
  const source = db.prepare(`
    SELECT
      g.title,
      gs.id AS source_id,
      gs.store,
      gs.store_game_id,
      i.install_state,
      i.install_path,
      i.launch_method,
      i.launch_target
    FROM games g
    JOIN game_sources gs
      ON gs.game_id = g.id
    JOIN installations i
      ON i.game_source_id = gs.id
    WHERE g.id = ? AND gs.owned = 1 AND (? IS NULL OR gs.id = ?)
      AND i.install_state = 'installed'
    ORDER BY i.id
    LIMIT 1
  `).get(gameId, id, id)

  if (!source) {
    return {
      success: false,
      error: 'Game is not installed',
    }
  }

  if (getGameRuntimeStatus(gameId).status !== 'stopped') {
    return { success: false, error: 'This game is already starting or running.' }
  }

  const { launchTarget } = require('./services/windows-plan.cjs')
  const method = launchTarget(source, 'linux').provider
  const options = lifecycle.settings?.(source) ?? {}
  const providers = {
    native: (events) => launchNative(source.launch_target, events, options.args, options.prefix),
    epic: (events) => launchEpic(source.store_game_id, events, source.install_path, options),
    ea: (events) => launchEa(source.launch_target, events),
    gog: (events) => launchGog(source.store_game_id, events, options),
    steam: async (events) => {
      const result = await launchSteam(source.launch_target, undefined, options.args)
      if (result.success) {
        monitorSteamSession({ appId: source.store_game_id, ...events })
      }
      return result
    },
  }

  if (!Object.hasOwn(providers, method)) {
    return { success: false, error: 'Unsupported launch method: ' + method }
  }

  // Reserve the session before yielding to any asynchronous provider.
  const sessionId = createSession(gameId, source.source_id)
  let state = 'launching'
  const events = {
    onStarted() {
      if (state !== 'launching') return
      updateSessionStatus(sessionId, 'running')
      state = 'running'
      lifecycle.onStarted?.(source.title, options.control)
    },
    onExited() {
      if (state !== 'running') return
      endSession(sessionId)
      state = 'exited'
      lifecycle.onExited?.(method)
    },
    onFailed() {
      if (state === 'failed' || state === 'exited') return
      updateSessionStatus(sessionId, 'failed')
      state = 'failed'
      lifecycle.onFailed?.(method)
    },
  }

  try {
    const result = await providers[method](events)
    if (!result.success) events.onFailed()
    return { ...result, sessionId }
  } catch (error) {
    events.onFailed()
    return { success: false, sessionId, error: error.message || 'Game launch failed.' }
  }
}

module.exports = { launchGame }
