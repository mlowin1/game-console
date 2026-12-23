const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { stringify } = require('@node-steam/vdf')
const native = require('../electron/services/native-storage.cjs')
const ea = require('../electron/services/ea-storage.cjs')

function temp(t) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ff-test-')))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  return root
}

test('Steam preserves sparse library slots and waits for the new manifest', async t => {
  const root = temp(t)
  const dest = path.join(root, 'extra')
  const source = path.join(root,'steamapps/common/Example')
  fs.mkdirSync(source,{recursive:true})
  fs.mkdirSync(path.join(dest,'steamapps'),{recursive:true})
  fs.writeFileSync(path.join(root,'steamapps/libraryfolders.vdf'),
    stringify({libraryfolders:{0:{path:root},5:{path:dest}}}))
  const list = native.volumes(root)
  assert.deepEqual(list.map(v => v.slot), ['0','5'])
  const manifest = 'steamapps/appmanifest_42.acf'
  fs.writeFileSync(path.join(root,manifest), stringify({AppState:{appid:'42',installdir:'Example',StateFlags:'4'}}))
  let saved
  const db = { prepare: () => ({ run: (...args) => { saved = args } }) }
  const target = path.join(dest, 'steamapps/common/Example')
  const result = await native.moveSteam(db, 7, { app: '42', source }, list[1].id, list, async (app, slot) => {
    assert.deepEqual([app, slot], ['42','5'])
    assert.equal(saved, undefined)
    fs.mkdirSync(target,{recursive:true})
    fs.renameSync(path.join(root,manifest), path.join(dest,manifest))
    return { success:true }
  }, { wait: async () => {}, verifyFiles: assert.fail })
  assert.ok(result.success)
  assert.deepEqual(saved,[target,7,source])
})

test('EA preserves existing games across default changes and redirects individual folders', t => {
  const root = temp(t)
  const list = ['home','local'].map(id => ({id,root:path.join(root,id)}))
  const library = path.join(root,'EA Games')
  const title = path.join(library,'Game')
  fs.mkdirSync(title,{recursive:true})
  fs.writeFileSync(path.join(title,'save'),'original')
  ea.redirect(list[1],list,library)
  assert.equal(ea.current(list,library),'local')
  assert.equal(ea.sourceId(title,list,library),'home')
  assert.equal(fs.readFileSync(path.join(title,'save'),'utf8'),'original')
  const newer = path.join(library,'New')
  fs.mkdirSync(newer)
  assert.equal(ea.sourceId(newer,list,library),'local')
  const copy = path.join(list[0].root,'EA/copies/New')
  fs.mkdirSync(copy,{recursive:true})
  const old = ea.switchGame(newer,fs.realpathSync(newer),copy)
  assert.ok(fs.existsSync(old))
  fs.rmSync(path.dirname(old),{recursive:true})
  assert.equal(fs.realpathSync(newer),copy)
  ea.redirect(list[0],list,library)
  assert.equal(ea.sourceId(newer,list,library),'home')
  assert.equal(fs.readFileSync(path.join(title,'save'),'utf8'),'original')
})

test('Steam move records the destination even when Steam requests file repair, and recovers after restart', async t => {
  const root = temp(t)
  const { DatabaseSync } = require('node:sqlite')
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  const list = ['old','new'].map((id,slot) => ({id,slot,root:path.join(root,id)}))
  const folder = v => path.join(v.root,'steamapps/common/Game')
  const file = v => path.join(v.root,'steamapps/appmanifest_42.acf')
  const write = (v,flags,appid = '42') => fs.writeFileSync(file(v), stringify({AppState:{
    appid, installdir:'Game', StateFlags:String(flags), buildid:'100'
  }}))
  const [from,to] = list
  fs.mkdirSync(folder(from), {recursive:true})
  fs.mkdirSync(path.dirname(folder(to)), {recursive:true})
  db.exec(`CREATE TABLE game_sources(id,store,store_game_id,owned);
    INSERT INTO game_sources VALUES(7,'steam','42',1);
    CREATE TABLE installations(game_source_id,install_path,install_state);`)
  const row = {app:'42',source:folder(from)}
  db.prepare("INSERT INTO installations VALUES(7,?,'installed')").run(row.source)
  const saved = () => db.prepare('SELECT install_path FROM installations').get().install_path
  write(from,4)
  const result = await native.moveSteam(db,7,row,to.id,list,async () => {
    fs.renameSync(row.source,folder(to))
    write(to,38)
    assert.equal(native.locate(row,list),undefined)
    fs.unlinkSync(file(from))
    return {success:true}
  }, { verifyFiles: async () => ({success:false}) })
  assert.equal(result.needsVerification,true)
  assert.equal(saved(),folder(to))
  db.prepare('UPDATE installations SET install_path=?').run(row.source)
  for (const flags of [0,2,1028,65540]) {
    write(to,flags)
    native.reconcile(db,list)
    assert.equal(saved(),row.source)
  }
  write(to,38,'99')
  native.reconcile(db,list)
  assert.equal(saved(),row.source)
  write(to,38)
  assert.equal(native.reconcile(db,list).get(7),'42')
  assert.equal(saved(),folder(to))
  write(to,4)
  assert.equal(native.reconcile(db,list).size,0)
  assert.equal(saved(),folder(to))
})

test('return to Steam home waits through a late missing-files flag and repairs once', async t => {
  const root = temp(t)
  const list = [{root,slot:'0',id:'home'}, {root:path.join(root,'extra'),slot:'1',id:'external'}]
  const folder = v => path.join(v.root,'steamapps/common/Game')
  const file = v => path.join(v.root,'steamapps/appmanifest_42.acf')
  const write = (v,flag) => fs.writeFileSync(file(v), stringify({AppState:{
    appid:'42', installdir:'Game', StateFlags:String(flag), buildid:'100'
  }}))
  const [home,external] = list
  fs.mkdirSync(folder(external),{recursive:true})
  fs.mkdirSync(path.dirname(folder(home)),{recursive:true})
  write(external,4)
  let stored, requests = 0, clock = 0
  const db = {prepare: () => ({run: folder => { stored = folder }})}
  const row = {app:'42',source:folder(external)}
  const states = [38,38,1030,4,4]
  const result = await native.moveSteam(db,7,row,'home',list,async (app,slot) => {
    assert.equal(slot,'0')
    fs.renameSync(folder(external),folder(home))
    fs.renameSync(file(external),file(home))
    return {success:true}
  }, {
    now: () => clock,
    wait: async () => { clock += 2000; write(home,states.shift() ?? 4) },
    verifyFiles: async app => {
      assert.equal(stored,folder(home))
      assert.equal(app,'42')
      requests++
      return {success:true}
    }
  })
  assert.deepEqual(result,{success:true,verified:true})
  assert.equal(requests,1)
  assert.equal(clock,12000)
  write(home,38)
  const stalled = await native.finishMove(row,list,folder(home),{
    now: () => clock, wait: async () => { clock += 30000 },
    verifyFiles: async () => { requests++; return {success:true} }
  })
  assert.equal(requests,2)
  assert.ok(stalled.needsVerification)
})
