const test = require('node:test')
const assert = require('node:assert/strict')
const { DatabaseSync } = require('node:sqlite')
const { createInstallQueue } = require('../electron/services/install-queue.cjs')

function fixture(t) {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  db.exec(`
    CREATE TABLE app_settings(key TEXT PRIMARY KEY, value TEXT);
    CREATE TABLE games(id, title);
    CREATE TABLE game_sources(id, game_id, store, store_game_id, owned);
    CREATE TABLE installations(game_source_id,install_state);
    CREATE TABLE game_sessions(status);
    INSERT INTO games VALUES(1,'One'),(2,'Two'),(3,'Three');
    INSERT INTO game_sources VALUES(7,1,'steam','42',1),(8,2,'ea','43',1),(9,3,'gog','44',1),(10,3,'epic','45',1);
    INSERT INTO installations SELECT id,'not_installed' FROM game_sources;
  `)
  const calls = []
  const options = {db, start: async (game,source) => {
    calls.push([game,source])
    db.prepare("UPDATE installations SET install_state='installing' WHERE game_source_id=?").run(source)
    return {success:true}
  }}
  const queue = createInstallQueue(options)
  return { db, calls, options, queue }
}

test('order, pause and exact store survive restart without duplicating a title', async t => {
  const { queue, calls, options, db } = fixture(t)
  for (const id of [7,8,10,9,7]) queue.change('add',id)
  queue.change('first',10)
  queue.change('remove',8)
  queue.change('start')
  queue.change('pause')
  const restored = createInstallQueue(options)
  await restored.tick()
  assert.deepEqual(calls,[])
  assert.deepEqual(restored.snapshot().items.map(i => i.sourceId),[10,7])
  restored.change('start')
  await Promise.all([restored.tick(),restored.tick()])
  await restored.tick()
  assert.deepEqual(calls,[[3,10]])
  db.exec("UPDATE installations SET install_state='installed' WHERE game_source_id=10")
  await restored.tick()
  assert.deepEqual(calls,[[3,10],[1,7]])
  assert.deepEqual(restored.snapshot(),{running:false,items:[]})
})

test('blocked sessions defer dispatch and stale or unowned copies never start', async t => {
  const { db, queue, calls, options } = fixture(t)
  for (const id of [7,8,9]) queue.change('add',id)
  queue.change('start')
  await createInstallQueue({...options,blocked:()=>true}).tick()
  db.exec("INSERT INTO game_sessions VALUES('running')")
  await queue.tick()
  assert.equal(calls.length,0)
  db.exec("DELETE FROM game_sessions; UPDATE game_sources SET owned=0 WHERE id=7; UPDATE game_sources SET store_game_id='other' WHERE id=8; UPDATE installations SET install_state='installed' WHERE game_source_id=10")
  await queue.tick()
  assert.equal(calls.length,0)
  assert.equal(queue.snapshot().items.length,0)
  for (const id of [7,9,'8',-1,33]) assert.throws(()=>queue.change('add',id))
})

test('failed start pauses remaining queue and leaves retries to task manager', async t => {
  const { options, queue } = fixture(t)
  queue.change('add',8)
  queue.change('add',7)
  queue.change('start')
  await createInstallQueue({...options,start:async()=>({success:false})}).tick()
  assert.equal(queue.snapshot().running,false)
  assert.deepEqual(queue.snapshot().items.map(i=>i.sourceId),[7])
})
