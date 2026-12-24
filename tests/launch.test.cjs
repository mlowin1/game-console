const { test } = require('node:test')
const assert = require('node:assert/strict')
const { DatabaseSync } = require('node:sqlite')
const db = new DatabaseSync(':memory:')
db.exec(`
  CREATE TABLE games(id, title);
  CREATE TABLE game_sources(id, game_id, store, store_game_id, owned);
  CREATE TABLE installations(id, game_source_id, install_state, install_path, launch_method, launch_target);
  CREATE TABLE game_sessions(id INTEGER PRIMARY KEY, game_id, source_id, status, started_at, ended_at);
  INSERT INTO games VALUES(1, 'Example');
  INSERT INTO game_sources VALUES(2, 1, 'epic', 'example', 1);
  INSERT INTO installations VALUES(3, 2, 'installed', '/games/example', 'epic', 'bad-target');
`)

function stub(path, exports) {
  const id = require.resolve('../electron/' + path + '.cjs')
  require.cache[id] = { id, loaded: true, exports }
}
stub('database/db', { getDatabase: () => db })
stub('services/ea-service', { launchEa: async () => { throw new Error('offline') } })
stub('services/gog-service', { launchGog: (_, events) => {
  events.onFailed()
  return { success: false, error: 'missing' }
} })
let callbacks
stub('launchers/epic', { launchEpic: (id, events, path) => {
  assert.equal(id, 'example')
  assert.equal(path, '/games/example')
  callbacks = events
  return { success: true }
} })
const { launchGame } = require('../electron/launcher.cjs')
const { monitorSteamSession, getGameRuntimeStatus, closeStaleSessions } =
  require('../electron/services/game-session-service.cjs')

test('double Play reserves one session, exits once, and permits replay', async () => {
  const calls = []
  const first = launchGame(1, {
    onStarted: () => calls.push('start'),
    onExited: () => calls.push('exit'),
    onFailed: () => calls.push('fail'),
  })
  assert.equal((await launchGame(1)).success, false)
  assert.equal((await first).success, true)
  callbacks.onStarted()
  callbacks.onStarted()
  assert.equal(getGameRuntimeStatus(1).status, 'running')
  assert.equal((await launchGame(1)).success, false)
  callbacks.onExited()
  callbacks.onFailed()
  assert.deepEqual(calls, ['start', 'exit'])
  assert.equal(getGameRuntimeStatus(1).status, 'stopped')
  assert.equal((await launchGame(1)).success, true)
  closeStaleSessions()
  assert.equal(getGameRuntimeStatus(1).status, 'stopped')
})

for (const method of ['steam', 'ea', 'gog']) {
  test(method + ' failure closes session and restores launcher once', async () => {
    db.prepare('UPDATE installations SET launch_method = ?').run(method)
    let failures = 0
    const result = await launchGame(1, { onFailed: () => failures++ })
    assert.equal(result.success, false)
    assert.equal(failures, 1)
    assert.equal(getGameRuntimeStatus(1).failed, true)
    assert.ok(db.prepare('SELECT ended_at FROM game_sessions WHERE id = ?').get(result.sessionId).ended_at)
  })
}

function watch(t, check) {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const events = []
  monitorSteamSession({
    check, pollInterval: 10, launchTimeout: 50,
    onStarted: () => events.push('start'),
    onExited: () => events.push('exit'),
    onFailed: () => events.push('fail'),
  })
  return events
}

test('Steam ignores one missed scan and exits after two consecutive misses', async t => {
  const samples = [true, false, true, false, false]
  const events = watch(t, () => samples.shift())
  for (let i = 0; i < 5; i++) {
    t.mock.timers.tick(10)
    await Promise.resolve()
    assert.deepEqual(events, i === 4 ? ['start', 'exit'] : ['start'])
  }
})

test('Steam deadline wins over a stalled scan and late positive result', async t => {
  const scan = Promise.withResolvers()
  const events = watch(t, () => scan.promise)
  t.mock.timers.tick(50)
  scan.resolve(true)
  await Promise.resolve()
  assert.deepEqual(events, ['fail'])
})

test('Steam process errors cannot bypass the startup deadline', async t => {
  t.mock.method(console, 'warn', () => {})
  const events = watch(t, () => { throw new Error('ps unavailable') })
  t.mock.timers.tick(60)
  assert.deepEqual(events, ['fail'])
})

test('native executable reports spawn and clean exit', async () => {
  const { launchNative } = require('../electron/launchers/native.cjs')
  const events = []
  const exit = Promise.withResolvers()
  const keepAlive = setTimeout(() => exit.reject(new Error('No exit event')), 3000)
  try {
    const result = await launchNative('/usr/bin/true', {
      onStarted: () => events.push('start'),
      onExited: () => exit.resolve(),
      onFailed: () => exit.reject(new Error('Native launch failed')),
    })
    await exit.promise
    assert.equal(result.success, true)
    assert.deepEqual(events, ['start'])
  } finally {
    clearTimeout(keepAlive)
  }
})

test('Steam starts the game silently without navigating to its library', async () => {
  const { launchSteam } = require('../electron/launchers/steam.cjs')
  const { EventEmitter } = require('node:events')
  const calls = []
  const start = (exe, args) => {
    calls.push([exe, ...args])
    const child = Object.assign(new EventEmitter(), { unref() {} })
    queueMicrotask(() => child.emit('spawn'))
    return child
  }
  assert.equal((await launchSteam('steam://rungameid/606150', start)).success, true)
  assert.equal((await launchSteam('steam://run/42/', start)).success, true)
  await launchSteam('steam://run/42', start, ['-windowed'])
  assert.deepEqual(calls.pop(), ['steam', '-silent', '-applaunch', '42', '-windowed'])
  assert.equal((await launchSteam('invalid', start)).success, false)
  assert.deepEqual(calls, [['steam', '-silent', '-applaunch', '606150'], ['steam', '-silent', '-applaunch', '42']])
})
