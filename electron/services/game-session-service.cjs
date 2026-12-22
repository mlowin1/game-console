const { getDatabase } = require('../database/db.cjs')
const {
  isSteamGameRunning,
} = require('./game-process-service.cjs')


function createSession(gameId, sourceId) {
  const db = getDatabase()

  const result = db.prepare(`
    INSERT INTO game_sessions (
      game_id,
      source_id,
      status
    )
    VALUES (?, ?, 'launching')
  `).run(gameId, sourceId)

  return Number(result.lastInsertRowid)
}

function updateSessionStatus(sessionId, status) {
  const db = getDatabase()

  db.prepare(`
    UPDATE game_sessions
    SET status = ?, ended_at = CASE WHEN ? = 'failed' THEN CURRENT_TIMESTAMP END
    WHERE id = ?
  `).run(status, status, sessionId)
}

function endSession(sessionId) {
  const db = getDatabase()

  db.prepare(`
    UPDATE game_sessions
    SET
      status = 'exited',
      ended_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(sessionId)
}

// Sessions are monitored in-process, so any still open at startup lost their monitor.
function closeStaleSessions() {
  getDatabase().prepare(`
    UPDATE game_sessions
    SET status = 'exited', ended_at = CURRENT_TIMESTAMP
    WHERE status IN ('launching', 'running')
  `).run()
}

function monitorSteamSession({
  appId,
  pollInterval = 2000,
  launchTimeout = 30000,
  check = isSteamGameRunning,
  onStarted,
  onExited,
  onFailed,
}) {
  let started = false
  let finished = false
  let misses = 0
  let errors = 0
  let timer

  function finish(callback) {
    finished = true
    clearTimeout(deadline)
    clearTimeout(timer)
    callback()
  }

  const deadline = setTimeout(() => finish(onFailed), launchTimeout)

  async function poll() {
    let running
    try {
      running = await check(appId)
    } catch (error) {
      if (finished) return
      console.warn('Steam process check failed:', error.message)
      if (started && ++errors >= 3) return finish(onFailed)
      timer = setTimeout(poll, pollInterval)
      return
    }
    if (finished) return
    errors = 0
    if (running) {
      misses = 0
      if (!started) {
        started = true
        clearTimeout(deadline)
        onStarted()
      }
    } else if (started && ++misses >= 2) {
      return finish(onExited)
    }
    timer = setTimeout(poll, pollInterval)
  }

  timer = setTimeout(poll, pollInterval)
}

function getGameRuntimeStatus(gameId) {
  const db = getDatabase()

  const session = db.prepare(`
    SELECT
      id,
      status,
      started_at,
      ended_at
    FROM game_sessions
    WHERE game_id = ?
    ORDER BY id DESC
    LIMIT 1
  `).get(gameId)

  if (!session) {
    return {
      status: 'stopped',
      sessionId: null,
    }
  }

  if (
    session.status !== 'launching' &&
    session.status !== 'running'
  ) {
    return {
      status: 'stopped',
      failed: session.status === 'failed',
      sessionId: session.id,
    }
  }

  return {
    status: session.status,
    sessionId: session.id,
    startedAt: session.started_at,
  }
}

module.exports = {
  closeStaleSessions,
  createSession,
  updateSessionStatus,
  endSession,
  monitorSteamSession,
  getGameRuntimeStatus,
}
