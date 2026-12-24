const test = require('node:test')
const assert = require('node:assert/strict')
const { DatabaseSync } = require('node:sqlite')
class MemoryDatabase extends DatabaseSync {
  pragma(sql) { this.exec('PRAGMA ' + sql) }
}
process.env.LAUNCHER_DB_PATH = ':memory:'
require.cache[require.resolve('better-sqlite3')] = { loaded: true, exports: MemoryDatabase }
const { getDatabase } = require('../electron/database/db.cjs')
const { getGames, getGameDetails } = require('../electron/database/games.cjs')
const { checkGame, buildAntiCheatIndex, refreshCompatibility, setLocalCompatibility } =
  require('../electron/services/compatibility-service.cjs')

const steam = { title: 'Example', store: 'steam', store_game_id: '42' }
const empty = buildAntiCheatIndex([])
test('Steam native support and Proton reports require evidence, never grant local verification', async () => {
  const native = await checkGame(steam, empty, async () => ({ 42: { data: { platforms: { linux: true } } } }))
  assert.equal(native.source, 'Steam')
  assert.equal(native.verdict, 'playable')
  for (const [tier, total, verdict] of [['gold',10,'playable'], ['silver',50,'setup'], ['bronze',21,'setup'],
    ['borked',10,'blocked'], ['borked',2,'unknown'], ['platinum',2,'unknown'], ['other',105,'unknown']]) {
    const result = await checkGame(steam, empty, async () => ({ tier, total }))
    assert.equal(result.verdict, verdict)
  }
  assert.equal((await checkGame(steam, empty, async () => null)).verdict, 'unknown')
})

test('anti-cheat reports match IDs, skip conflicting IDs and avoid ambiguous names', async () => {
  const entry = { name: 'Example', status: 'Denied', storeIds: { steam: 42 } }
  const index = buildAntiCheatIndex([entry])
  const result = await checkGame(steam, index, async () => assert.fail())
  assert.equal(result.verdict, 'blocked')
  assert.equal(result.source, 'Are We Anti-Cheat Yet')
  assert.equal((await checkGame({ ...steam, store_game_id: '43' }, index, async () => null)).verdict, 'unknown')
  const ambiguous = buildAntiCheatIndex([entry, { name: 'Example™', status: 'Supported' }])
  assert.equal((await checkGame({ ...steam, store: 'ea' }, ambiguous, async () => null)).verdict, 'unknown')
})

test('non-Steam editions require a unique title match and never inherit Steam native support', async () => {
  const match = { id: 42, type: 'app', name: 'Example™' }
  for (const store of ['epic', 'ea', 'gog']) {
    const game = { ...steam, store }
    const result = await checkGame(game, empty, async url => {
      if (url.includes('storesearch')) return { items: [match] }
      assert.match(url, /protondb/)
      return { tier: 'gold', total: 30 }
    })
    assert.match(result.reason, /Steam edition/)
    assert.equal(result.verdict, 'playable')
    assert.equal((await checkGame(game, empty, async () => ({ items: [match,match] }))).verdict, 'unknown')
  }
})

test('local results survive refresh and network failure, are reversible and isolated by edition', async () => {
  const db = getDatabase()
  db.exec(`INSERT INTO games(id,title) VALUES (1,'Example');
    INSERT INTO game_sources(id,game_id,store,store_game_id,owned) VALUES
    (1,1,'steam','42',1),(2,1,'gog','other',1),(3,1,'ea','hidden',0);
    INSERT INTO installations(game_source_id,install_state) VALUES (2,'installed');
    INSERT INTO game_compatibility(game_id,verdict) VALUES(1,'ok');`)
  assert.equal(getGames()[0].compat_verdict, 'unknown')
  for (const id of [3, -1, null, '1']) assert.throws(() => setLocalCompatibility(id, 'verified'))
  assert.throws(() => setLocalCompatibility(1, 'other'))
  setLocalCompatibility(2, 'verified')
  const fetch = async url => url.includes('githubusercontent') ? [{name:'Other'}]
    : url.includes('storesearch') ? { items:[{type:'app', id:42, name:'Example'}] } : {tier:'silver',total:15}
  const result = await refreshCompatibility({ fetch, delayMs:0 })
  assert.equal(result.checked, 2)
  assert.equal(getGames()[0].compat_verdict,'verified')
  assert.deepEqual(getGames()[0].compat_by_store, { gog:'verified', steam:'setup' })
  assert.equal(getGameDetails(1).sources[0].verdict,'setup')
  assert.equal((await refreshCompatibility({ fetch, delayMs:0 })).checked,0)
  const offline = await refreshCompatibility({ force:true, delayMs:0, fetch: async url => {
    if (url.includes('githubusercontent')) return [{name:'Other'}]
    throw Error('offline')
  } })
  assert.equal(offline.failed,2)
  assert.equal(getGames()[0].compat_verdict,'verified')
  setLocalCompatibility(2, 'windows')
  assert.equal(getGames()[0].compat_verdict,'windows')
  setLocalCompatibility(2,null)
  assert.equal(getGames()[0].compat_verdict,'setup')
})

const { describe: planFor, launchTarget, setSaved, platformList, refreshPlatforms } =
  require('../electron/services/windows-plan.cjs')

test('Windows targets isolate store IDs from Linux paths and launch providers', () => {
  const row = { ...steam, launch_method:'proton', install_path:'/linux' }
  assert.deepEqual(launchTarget(row,'linux'), {environment:'linux',provider:'proton'})
  assert.deepEqual(launchTarget(row,'windows'), {
    environment:'windows',store:'steam',appId:'42',client:'Steam',provider:null })
  assert.equal(launchTarget({...row,store:'other'},'windows'),null)
  assert.equal(launchTarget(row,'other'),null)
})

test('anti-cheat denial, Linux issues and explicit Windows requirements remain distinct', async () => {
  const index = buildAntiCheatIndex([{ name:'Example',status:'Denied',storeIds:{steam:42} }])
  const report = await checkGame(steam,index,async () => assert.fail())
  const row = {...steam,...report,report_source:report.source}
  assert.equal(planFor(row).category,'restricted')
  assert.equal(planFor({...row,report_source:'ProtonDB'}).category,'review')
  assert.equal(planFor({...row,local_verdict:'verified'}).category,null)
  assert.equal(planFor({...row,local_verdict:'windows'}).category,'required')
})

test('shortlist persists per owned edition independently of Linux verdicts', () => {
  const db = getDatabase()
  db.exec(`INSERT INTO games(id,title) VALUES (101,'Plan');
    INSERT INTO game_sources(id,game_id,store,store_game_id,owned) VALUES
    (101,101,'steam','101',1),(102,101,'gog','102',1),(103,101,'ea','103',0)`)
  assert.throws(() => setSaved(db,103,true))
  assert.throws(() => setSaved(db,101,'true'))
  const saved = () => getGames().find(game => game.id === 101).windows.filter(p => p.saved).map(p => p.target.store)
  setSaved(db,102,true)
  setSaved(db,102,true)
  setLocalCompatibility(102,'windows')
  assert.deepEqual(saved(),['gog'])
  assert.equal(getGameDetails(101).sources.find(s => s.source_id === 102).windows.category,'required')
  setSaved(db,102,false)
  assert.deepEqual(saved(),[])
  assert.equal(getGames().find(game => game.id === 101).windows.find(p => p.target.store === 'gog').category,'required')
})

test('platform backfill needs complete Steam evidence and retains it offline', async () => {
  const db = new MemoryDatabase(':memory:')
  db.exec(`CREATE TABLE game_sources(id INTEGER PRIMARY KEY,store,store_game_id,owned);
    CREATE TABLE edition_platforms(source_id INTEGER PRIMARY KEY,platforms,checked_at);
    INSERT INTO game_sources VALUES (1,'steam','42',1),(2,'epic','42',1),(3,'steam','43',0)`)
  assert.equal(platformList({windows:true,linux:false}),null)
  const calls = []
  const fetch = async url => {
    calls.push(url)
    return {42:{success:true,data:{platforms:{windows:true,linux:false,mac:false}}}}
  }
  await refreshPlatforms(db,fetch,0)
  await refreshPlatforms(db,fetch,0)
  assert.equal(calls.length,1)
  assert.match(calls[0],/appids=42&/)
  db.exec("UPDATE edition_platforms SET checked_at='2000-01-01'")
  await refreshPlatforms(db,async () => {throw Error('offline')},0)
  assert.deepEqual(db.prepare('SELECT * FROM edition_platforms').all().map(r => [r.source_id,r.platforms,r.checked_at]),[[1,'windows','2000-01-01']])
  db.close()
})
