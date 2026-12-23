const test = require('node:test')
const assert = require('node:assert/strict')
const { DatabaseSync } = require('node:sqlite')
const { EventEmitter } = require('node:events')
const { createUpdateQueue } = require('../electron/services/update-queue.cjs')
const { createSteamUpdates } = require('../electron/services/steam-updates.cjs')

function fixture(t, store) {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  db.exec(`
    CREATE TABLE app_settings(key TEXT PRIMARY KEY,value TEXT);
    INSERT INTO app_settings VALUES ('steam_auto_updates','1');
    CREATE TABLE game_sessions(status TEXT);
    CREATE TABLE game_sources(id,game_id,store,store_game_id,owned);
    CREATE TABLE installations(game_source_id,install_state,install_path);
    INSERT INTO installations VALUES(5,'installed','/games/a');
  `)
  db.prepare("INSERT INTO game_sources VALUES(5,7,?,'123',1)").run(store)
  const steam = createSteamUpdates({ db, scan: () => ({ updates: [] }) })
  const calls = []
  const op = { action: 'update', child: new EventEmitter(), progress: 31 }
  const start = (...args) => { calls.push(args); return { success: true } }
  const rows = [{ id: 7, sourceId: 5, store, version: '2', state: 'Update available' }]
  const options = { db, steam, check: async () => [{ store, updates: rows }],
    clients: { [store]: { startOperation: start, startUpdate: start, getOperation: () => op } },
    eaOpen: () => false, openEa: start, exists: () => true }
  return { options, calls, rows, op, queue: createUpdateQueue(options) }
}

test('shared setting inherits Steam preference and skips active sessions', async t => {
  const { options, calls, queue, op } = fixture(t, 'epic')
  assert.equal(options.steam.enabled(), true)
  options.steam.setEnabled(false)
  await queue.tick()
  options.steam.setEnabled(true)
  options.db.exec("INSERT INTO game_sessions VALUES('launching')")
  await queue.tick()
  assert.equal(calls.length, 0)
  options.db.exec('DELETE FROM game_sessions')
  await Promise.all([queue.tick(), queue.tick()])
  assert.deepEqual(calls, [['123','update',false]])
  assert.equal((await queue.snapshot())[0].updates[0].progress, 31)
  assert.equal((await queue.request(5)).reason, 'busy')
  op.error = 'failed'
  op.child.emit('close')
  await queue.tick()
  assert.equal((await queue.snapshot())[0].updates[0].state, 'Retry update')
  await queue.tick()
  assert.equal(calls.length, 1)
  assert.equal((await queue.request(5)).success, true)
})

test('manual GOG request targets only the installed source and clears on completion', async t => {
  const { options, calls, rows, queue, op } = fixture(t, 'gog')
  options.steam.setEnabled(false)
  assert.equal((await queue.request(7)).reason, 'changed')
  await queue.request(5)
  assert.deepEqual(calls, [['123','/games/a',false]])
  rows.pop()
  op.child.emit('close')
  assert.deepEqual((await queue.snapshot())[0].updates, [])
  assert.equal(queue.busy(), false)
})

test('EA waits for idle and opens once across restarts without claiming a download', async t => {
  const { options, calls, rows, queue } = fixture(t, 'ea')
  await createUpdateQueue({ ...options, canOpenEa: () => false }).tick()
  assert.equal(calls.length, 0)
  await queue.tick()
  await createUpdateQueue(options).tick()
  assert.equal(calls.length, 1)
  assert.equal((await queue.snapshot())[0].updates[0].state, 'Update available')
  rows[0].version = '3'
  await createUpdateQueue({ ...options, eaOpen: () => true }).tick()
  assert.equal(calls.length, 1)
  assert.equal((await queue.request(5)).handedOff, true)
})

test('overnight schedule persists and gates Steam and EA at local hour boundaries', async t => {
  const { queue, options, calls } = fixture(t, 'ea')
  let steamTicks = 0
  options.steam.tick = async () => { steamTicks++ }
  assert.throws(() => queue.cycleSetting('invalid'))
  assert.equal(queue.settings().label, 'Any time')
  queue.cycleSetting('window')
  for (const h of [6, 21]) await createUpdateQueue({ ...options, hour: () => h }).tick()
  assert.equal(steamTicks, 0)
  assert.equal(calls.length, 0)
  for (const h of [22, 0, 5]) await createUpdateQueue({ ...options, hour: () => h }).tick()
  assert.equal(steamTicks, 3)
  assert.equal(calls.length, 1)
  for (let i = 0; i < 5; i++) queue.cycleSetting('window')
  assert.equal(queue.settings().label, 'Any time')
})

for (const store of ['epic', 'gog']) {
  test(store + ' allows manual reduced updates outside the schedule', async t => {
    const { queue, options, calls } = fixture(t, store)
    queue.cycleSetting('window')
    queue.cycleSetting('reduced')
    const restarted = createUpdateQueue({ ...options, hour: () => 14 })
    await restarted.tick()
    assert.equal(calls.length, 0)
    await restarted.request(5)
    assert.deepEqual(calls, [['123', store === 'epic' ? 'update' : '/games/a', true]])
  })
}
