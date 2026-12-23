const test = require('node:test')
const assert = require('node:assert/strict')
const { DatabaseSync } = require('node:sqlite')
const { createStoreChecks, eaReports, compareVersions } = require('../electron/services/store-updates.cjs')

function record(at, flags) {
  return '[' + new Date(at).toISOString() + '] (sendInstallStatus) signal to SPA: [' +
    JSON.stringify({ masterTitleId: '123', isBaseGame: true,
      gameStatus: { installed: true, externalSource: 'EA', ...flags } }) + ']'
}

test('EA uses only recent installed base-game reports and honors subsequent changes', () => {
  const now = Date.now()
  const flag = record(now, { updateavailable: true })
  assert.equal(eaReports(flag, now).get('123').state, 'Update available')
  assert.equal(eaReports(record(now, { updaterequired: true }), now).get('123').state, 'Update required')
  assert.equal(eaReports(flag, now + 86400001).size, 0)
  assert.equal(eaReports(flag + '\n' + record(now, { installed: false }), now).size, 0)
  assert.equal(eaReports(flag + '\n' + record(now, { updateavailable: false, updaterequired: false }), now).get('123').state, 'Current')
  assert.equal(eaReports(flag.replace('"isBaseGame":true', '"isBaseGame":false'), now).size, 0)
})

test('opaque releases compare exactly and missing versions stay unknown', () => {
  assert.equal(compareVersions({ installed: '1.00 ', latest: '1.00' }), 'Current')
  assert.equal(compareVersions({ installed: '60027694419100835', latest: '60027694419100836' }), 'Update available')
  assert.equal(compareVersions({ installed: '1' }), null)
})

test('provider isolation, ownership, install paths and check coalescing', async t => {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  db.exec(`
    CREATE TABLE games(id, title);
    CREATE TABLE game_sources(id, game_id, store, store_game_id, owned);
    CREATE TABLE installations(game_source_id, install_path, install_state);
    INSERT INTO games VALUES(1,'Shared');
    INSERT INTO game_sources VALUES(1,1,'epic','abc',1),(2,1,'gog','22',1),(3,1,'ea','123',1),
      (4,1,'epic','ignored',0),(5,1,'gog','44',1),(6,1,'epic','xyz',1);
    INSERT INTO installations VALUES(1,'a','installed'),(2,'b','installed'),(3,'c','installed'),
      (4,'d','installed'),(5,'e','not_installed'),(6,'f','installed');
  `)
  let calls = 0
  const check = createStoreChecks({ db, providers: {
    epic: { getVersionPairs: async () => {
      calls++
      return [{ id: 'abc', path: 'a', installed: 'A', latest: 'B' }, { id: 'xyz', path: 'old', installed: '1', latest: '2' }]
    } },
    gog: { scanInstalledGames: () => [{ id: '22', installPath: 'b' }], getVersionPair: async () => { throw Error('offline') } },
    ea: { readEaStatusLog: () => record(Date.now(), { updating: true }) },
  } })
  const [[epic, gog, ea]] = await Promise.all([check(), check()])
  await check()
  assert.equal(calls, 1)
  assert.equal(epic.total, 2)
  assert.equal(epic.checked, 1)
  assert.equal(epic.updates[0].sourceId, 1)
  assert.equal(gog.total, 1)
  assert.equal(gog.checked, 0)
  assert.equal(ea.updates[0].state, 'Updating')
  db.exec('UPDATE game_sources SET owned=0 WHERE id=1')
  assert.equal((await check())[0].updates.length, 0)
  assert.equal(calls, 2)
})
