const { test, beforeEach } = require('node:test')
const assert = require('node:assert/strict')
const { DatabaseSync } = require('node:sqlite')
const db = new DatabaseSync(':memory:')
db.exec(`
  CREATE TABLE app_settings(key TEXT PRIMARY KEY, value TEXT);
  CREATE TABLE games(id, title, cover_override, cover_image);
  CREATE TABLE game_sources(id, game_id, store, store_game_id, owned);
  CREATE TABLE installations(id, game_source_id, install_state, install_error, install_path, launch_target);
  INSERT INTO games VALUES(1, 'Shared title', NULL, NULL);
  INSERT INTO game_sources VALUES(1,1,'steam','123',1),(2,1,'epic','e',1),(3,1,'gog','g',1),(4,1,'ea','a',1);
`)
let status
beforeEach(() => {
  db.exec('DELETE FROM installations')
  status = {}
})
function add(id, state = 'installing') {
  db.prepare('INSERT INTO installations VALUES(?,?,?,NULL,NULL,NULL)').run(id, id, state)
}
function row(id) {
  return db.prepare('SELECT * FROM installations WHERE id = ?').get(id)
}
function stub(file, exports) {
  const id = require.resolve('../electron/' + file + '.cjs')
  require.cache[id] = { id, loaded: true, exports }
}
stub('database/db', { getDatabase: () => db })
stub('services/steam-install-status-service', { getSteamInstallStatus: id => status[id] })
stub('services/epic-service', { getEpicInstallStatus: id => status[id] })
stub('services/gog-service', { getGogInstallStatus: id => status[id], requestGogInstall: id => ({ success: id === 'g' }) })
stub('services/ea-service', { getEaInstallStatus: id => status[id], requestEaInstall: async () => ({ success: true }) })
stub('integrations/gog/gog', { cancelOperation: id => ({ success: id === 'g' }) })
stub('integrations/epic/legendary', { cancelOperation: id => ({ success: id === 'e' }) })
const { getDownloadTasks, installGame, cancelGameInstall, dismissDownloadTask } =
  require('../electron/services/game-install-service.cjs')

test('simultaneous store copies use their own percentages, bytes and handoff', async () => {
  for (const id of [1, 2, 3, 4]) add(id)
  status[123] = { state: 'downloading', totalBytes: 1000, downloadedBytes: 200 }
  status.e = { state: 'installing', progress: 54 }
  status.g = { state: 'installing', downloadedBytes: 120, totalBytes: 200 }
  status.a = { state: 'not_installed' }
  const tasks = (await getDownloadTasks()).sort((a,b) => a.source_id - b.source_id)
  assert.deepEqual(tasks.map(t => t.progress), [20, 54, 60, null])
  assert.equal(tasks[3].external, true)
  assert.equal(tasks[1].totalBytes, 0)
})

test('Steam waits for a manifest, stages files, finalizes and records the playable target', async () => {
  add(1)
  status[123] = { state: 'not_installed' }
  assert.equal((await getDownloadTasks())[0].phase, 'Waiting for Steam')
  status[123] = { state: 'downloading', totalBytes: 40, downloadedBytes: 40, totalStageBytes: 80, stagedBytes: 20 }
  const [task] = await getDownloadTasks()
  assert.equal(task.phase, 'Staging files')
  assert.equal(task.progress, 25)
  status[123].stagedBytes = 80
  assert.equal((await getDownloadTasks())[0].phase, 'Finalizing')
  status[123] = { state: 'installed', launchTarget: 'steam://rungameid/123', installPath: '/games/test' }
  assert.equal((await getDownloadTasks())[0].progress, 100)
  assert.equal(row(1).launch_target, status[123].launchTarget)
  assert.equal(row(1).install_path, '/games/test')
  assert.deepEqual(await getDownloadTasks(), [])
})

test('retry, cancel and dismiss target the exact owned source', async () => {
  add(1, 'installed')
  add(3, 'failed')
  assert.equal((await installGame(999, 3)).success, false)
  assert.equal((await installGame(1, 3)).success, true)
  assert.equal((await installGame(1, 3)).success, false)
  assert.equal(cancelGameInstall(1, 3).success, true)
  assert.equal(row(3).install_state, 'cancelled')
  assert.equal(dismissDownloadTask(1, 3), true)
  assert.equal(row(3).install_state, 'not_installed')
  assert.equal(row(1).install_state, 'installed')
})

test('EA handoff can be dismissed or tracked to completion without invented percentages', async () => {
  add(4, 'not_installed')
  status.a = { state: 'not_installed', progress: 0 }
  await installGame(1, 4)
  assert.equal((await getDownloadTasks())[0].progress, null)
  assert.equal(dismissDownloadTask(1, 4), true)
  await installGame(1, 4)
  status.a = { state: 'installed', launchTarget: 'ea-id|game.exe' }
  await getDownloadTasks()
  assert.equal(row(4).launch_target, status.a.launchTarget)
})

test('late Epic result cannot resurrect a cancelled task', async () => {
  add(2)
  const pending = Promise.withResolvers()
  status.e = pending.promise
  const request = getDownloadTasks()
  cancelGameInstall(1, 2)
  pending.resolve({ state: 'installing', progress: 55 })
  await request
  assert.equal(row(2).install_state, 'cancelled')
})

test('one failed provider does not hide progress from another store', async () => {
  add(2)
  add(3)
  status.e = { state: 'unknown', error: 'Disk full' }
  status.g = { state: 'installing', progress: 0 }
  const tasks = await getDownloadTasks()
  assert.equal(tasks.find(t => t.store === 'epic').error, 'Disk full')
  assert.equal(row(2).install_state, 'failed')
  assert.equal(tasks.find(t => t.store === 'gog').progress, null)
})

test('missing Steam executable records an actionable failed task', async () => {
  add(1, 'not_installed')
  const original = process.env.PATH
  try {
    process.env.PATH = '/nonexistent-finalform-test'
    const result = await installGame(1, 1)
    assert.equal(result.success, false)
    assert.equal(row(1).install_state, 'failed')
    assert.match(row(1).install_error, /Steam is unavailable/)
  } finally {
    process.env.PATH = original
  }
})

test('a temporary status outage backs off without repeating the installation', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: 1000 })
  add(2, 'downloading')
  add(3)
  status.e = { state: 'unknown', unavailable: true, error: 'Network offline' }
  status.g = { state: 'installing', progress: 42 }
  const first = await getDownloadTasks()
  assert.equal(first.find(task => task.store === 'gog').progress, 42)
  assert.equal(first.find(task => task.store === 'epic').unavailable, true)
  assert.equal(row(2).install_state, 'downloading')
  assert.equal(row(2).install_error, null)
  status.e = { state: 'installing', progress: 65 }
  const epic = async () => (await getDownloadTasks()).find(task => task.store === 'epic')
  assert.equal((await epic()).unavailable, true)
  t.mock.timers.tick(2000)
  assert.equal((await epic()).progress, 65)
})

test('a slow provider does not indefinitely block the task list or spawn a second lookup', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1000 })
  add(2)
  const deferred = Promise.withResolvers()
  status.e = deferred.promise
  const pending = getDownloadTasks()
  t.mock.timers.tick(2500)
  assert.equal((await pending)[0].unavailable, true)
  status.e = { state: 'unknown', error: 'Duplicate lookup' }
  deferred.resolve({ state: 'installed' })
  t.mock.timers.tick(2000)
  assert.equal((await getDownloadTasks())[0].state, 'installed')
})

test('orphaned installs survive as retryable tasks until explicitly dismissed', async () => {
  add(3, 'downloading')
  status.g = { state: 'not_installed' }
  const [task] = await getDownloadTasks()
  assert.equal(task.state, 'failed')
  assert.match(task.error, /no longer active/)
  assert.equal((await getDownloadTasks())[0].error, task.error)
  assert.equal(dismissDownloadTask(1, 3), true)
  assert.deepEqual(await getDownloadTasks(), [])
})

test('removal checks only reconcile the requested copy after confirmation', async () => {
  const { checkRemoval } = require('../electron/services/game-install-service.cjs')
  add(1, 'installed')
  add(2, 'installed')
  status.e = { unavailable: true, state: 'unknown' }
  assert.equal((await checkRemoval(1, 2)).unavailable, true)
  status.e = { state: 'uninstalling' }
  assert.equal((await checkRemoval(1, 2)).removed, false)
  assert.equal(row(2).install_state, 'installed')
  status.e = { state: 'not_installed' }
  assert.equal((await checkRemoval(1, 2)).removed, true)
  assert.equal(row(1).install_state, 'installed')
  assert.equal(row(2).install_state, 'not_installed')
})
