const test = require('node:test')
const assert = require('node:assert/strict')
const { DatabaseSync } = require('node:sqlite')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { crc32 } = require('node:zlib')
const { createRecovery, verifyGog, epicResult } = require('../electron/services/game-recovery.cjs')

function fixture(t) {
  const db = new DatabaseSync(':memory:')
  db.transaction = fn => () => {
    db.exec('BEGIN')
    try { fn(); db.exec('COMMIT') } catch (e) { db.exec('ROLLBACK'); throw e }
  }
  const root = fs.mkdtempSync(path.join(os.tmpdir(),'ff46-'))
  t.after(() => { db.close(); fs.rmSync(root, {recursive:true,force:true}) })
  db.exec(`CREATE TABLE game_sources(id,store_game_id,game_id,owned);
    CREATE TABLE installations(id,game_source_id,launch_method,launch_target,install_path,install_state);
    CREATE TABLE game_sessions(id,source_id,status);
    INSERT INTO game_sources VALUES(1,'101',10,1),(2,'game',10,1),(3,'other',11,0),(4,'ea',12,1);
    INSERT INTO installations VALUES(1,1,'steam','steam://run/101',null,'installed'),
      (2,2,'epic','game',null,'installed'),(3,3,'epic','other',null,'installed'),(4,4,'ea','ea|test.exe',null,'installed');
    INSERT INTO game_sessions VALUES(12,1,'failed');`)
  for (const name of ['game_settings','game_performance','game_monitor'])
    db.exec('CREATE TABLE '+name+'(source_id); INSERT INTO '+name+' VALUES (1),(2)')
  const options = {db, busy:()=>false, settings:{request:()=>({tools:null})}}
  return {db,root,options}
}

test('GOG checks file contents, counts missing and modified files and skips symlinks', async t => {
  const {root} = fixture(t)
  const file = file_name => ({file_name:'data/noarch/'+file_name,size:3,crc32:crc32('abc')})
  const manifest = path.join(root,'.gogdl-linux-manifest')
  fs.writeFileSync(manifest,JSON.stringify({files:['same','changed','missing','link'].map(file)}))
  fs.writeFileSync(path.join(root,'same'),'abc')
  fs.writeFileSync(path.join(root,'changed'),'xyz')
  fs.symlinkSync('same',path.join(root,'link'))
  assert.deepEqual(await verifyGog(root),{checked:3,changed:1,missing:1,skipped:1})
  assert.equal(fs.readFileSync(path.join(root,'changed'),'utf8'),'xyz')
  fs.writeFileSync(manifest,JSON.stringify({files:[file('../outside')]}))
  await assert.rejects(verifyGog(root))
})

test('Epic requires an explicit verification result, not just a clean exit', () => {
  assert.throws(()=>epicResult('Manifest missing!'))
  assert.deepEqual(epicResult('Verification finished successfully.'),{changed:0,missing:0})
  assert.deepEqual(epicResult('Verification failed, 3 file(s) corrupted, 1 file(s) are missing.'),{changed:3,missing:1})
})

test('verification locks concurrent changes and only permits repair after a failed check', async t => {
  const {options} = fixture(t)
  const deferred = Promise.withResolvers()
  const api = createRecovery({...options, epic:async (_,repair,progress)=>{
    if (repair) return {changed:0,missing:0}
    progress(2,3)
    return deferred.promise
  }})
  await assert.rejects(api.request(2,'repair'))
  const work = api.request(2,'verify')
  assert.equal(api.busy(),true)
  assert.match((await api.request(2,'status')).message,/2 \/ 3/)
  await assert.rejects(api.request(2,'reset'))
  deferred.resolve({changed:1,missing:0})
  assert.equal((await work).repairable,true)
  assert.equal((await api.request(2,'repair')).repairable,false)
  await assert.rejects(api.request(2,'repair'))
  assert.equal(api.busy(),false)
})

test('recovery validates ownership and resets only the selected edition', async t => {
  const {db,options} = fixture(t)
  const api = createRecovery(options)
  await assert.rejects(api.request(3,'reset'))
  await assert.rejects(api.request('1','reset'))
  await assert.rejects(createRecovery({...options,busy:()=>true}).request(1,'reset'))
  await api.request(1,'reset')
  for (const table of ['game_settings','game_performance','game_monitor'])
    assert.deepEqual(db.prepare('select * from '+table).all().map(row=>row.source_id),[2])
  assert.match((await api.request(1,'diagnose')).message,/Last launch failed/)
  db.exec("UPDATE installations SET install_state='not_installed'")
  await assert.rejects(api.request(1,'verify'))
})

test('store handoff never claims a completed repair', async t => {
  const {options} = fixture(t)
  const api = createRecovery({...options,steam:async id=>({success:id==='101'}),ea:async()=>({success:true})})
  assert.match((await api.request(1,'verify')).message,/Steam Downloads/)
  assert.match((await api.request(4,'verify')).message,/Manage → Repair/)
})
