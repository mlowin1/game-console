const test = require('node:test')
const assert = require('node:assert/strict')
const { DatabaseSync } = require('node:sqlite')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { createSaves } = require('../electron/services/game-saves.cjs')
const { locate } = require('../electron/services/save-locations.cjs')

function fixture(t) {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'ff-saves-')))
  const dir = path.join(home,'Knytt Classic/Saves')
  const archive = path.join(home,'archive')
  const file = path.join(dir,'slot0.sav')
  fs.mkdirSync(dir,{recursive:true})
  fs.writeFileSync(file,'level 1')
  const db = new DatabaseSync(':memory:')
  t.after(() => {db.close();fs.rmSync(home,{recursive:true,force:true})})
  db.exec(`CREATE TABLE game_sources(id,store,store_game_id,owned);
    CREATE TABLE installations(id,game_source_id,install_path,launch_target,install_state);
    INSERT INTO game_sources VALUES (1,'gog','1940274368',1),(2,'gog','other',1),(3,'gog','private',0);
    INSERT INTO installations VALUES (1,1,'dir','linux','installed'),(2,2,'dir','linux','installed'),(3,3,'dir','linux','installed');`)
  const resolve = row => locate(row,{home,data:home})
  const options = {db,archive,busy:()=>false,resolve}
  return {home,dir,archive,file,options,...createSaves(options)}
}

test('restore verifies contents, protects later progress and leaves extra slots alone', async t=>{
  const {file,dir,request,options} = fixture(t)
  const extra = path.join(dir,'slot1.sav')
  const first = await request(1,'backup')
  assert.equal(first.count,1)
  fs.writeFileSync(file,'level 2')
  fs.writeFileSync(extra,'new slot')
  const after = await createSaves(options).request(1,'restore',first.backups[0].id)
  assert.equal(fs.readFileSync(file,'utf8'),'level 1')
  assert.equal(fs.readFileSync(extra,'utf8'),'new slot')
  const safety = after.backups.find(item=>item.safety)
  assert.equal(safety.count,2)
  await request(1,'restore',safety.id)
  assert.equal(fs.readFileSync(file,'utf8'),'level 2')
})

test('nested slots can be restored into a missing directory', async t=>{
  const {dir,request} = fixture(t)
  fs.mkdirSync(path.join(dir,'slots'))
  fs.writeFileSync(path.join(dir,'slots/1'),'nested')
  const first = await request(1,'backup')
  fs.rmSync(dir,{recursive:true})
  assert.equal((await request(1,'read')).count,0)
  const after = await request(1,'restore',first.backups[0].id)
  assert.equal(after.backups.length,1)
  assert.equal(fs.readFileSync(path.join(dir,'slots/1'),'utf8'),'nested')
})

test('damaged snapshots, unowned editions and invalid selections cannot overwrite saves', async t=>{
  const {file,archive,request,options} = fixture(t)
  const id = (await request(1,'backup')).backups[0].id
  const second = createSaves({...options,resolve:()=>options.resolve({store:'gog',store_game_id:'1940274368',launch_target:'linux'})})
  await assert.rejects(second.request(2,'restore',id),/Unknown backup/)
  await assert.rejects(request(1,'restore','../'),/Unknown backup/)
  await assert.rejects(request(3,'read'))
  await assert.rejects(request(2,'backup'))
  await assert.rejects(request(1,'delete'))
  fs.writeFileSync(path.join(archive,fs.readdirSync(archive)[0],id,'files/slot0.sav'),'level X')
  await assert.rejects(request(1,'restore',id),/integrity/)
  assert.equal(fs.readFileSync(file,'utf8'),'level 1')
})

test('unsafe links and overlapping operations are rejected', async t=>{
  const {home,dir,file,options,request,busy} = fixture(t)
  const creating = request(1,'backup')
  assert.equal(busy(),true)
  await assert.rejects(request(1,'backup'),/busy/)
  const id = (await creating).backups[0].id
  await assert.rejects(createSaves({...options,busy:()=>true}).request(1,'restore',id),/busy/)
  fs.symlinkSync(file,path.join(dir,'link'))
  await assert.rejects(request(1,'backup'),/Unsafe/)
  fs.renameSync(dir,path.join(home,'moved'))
  fs.symlinkSync(path.join(home,'moved'),dir)
  await assert.rejects(request(1,'restore',id),/Unsafe/)
  assert.equal(busy(),false)
})

test('Steam reports the latest matching log event, isolates accounts and avoids mixed profiles', async t=>{
  const {home} = fixture(t)
  const opts = {home,steamRoot:()=>home}
  const row = {store:'steam',store_game_id:'123'}
  const root = path.join(home,'userdata/1/123/remote')
  fs.mkdirSync(root,{recursive:true})
  fs.mkdirSync(path.join(home,'logs'))
  fs.writeFileSync(path.join(home,'logs/cloud_log.txt'),'[2026-03-03 12:00:00] [AppID 123] Successfully synced\n[AppID 124] conflict')
  const found = await locate(row,opts)
  assert.equal(found.dir,root)
  assert.match(found.cloud,/succeeded.*2026/)
  fs.appendFileSync(path.join(home,'logs/cloud_log.txt'),'\n[AppID 123] sync failed')
  assert.match((await locate(row,opts)).cloud,/error/)
  fs.mkdirSync(path.join(home,'userdata/2/123/remote'),{recursive:true})
  assert.equal((await locate(row,opts)).dir,undefined)
})

test('Epic metadata cannot supply a restore path or claim a successful sync', async t=>{
  const {home} = fixture(t)
  const app='19927295d6e3467887d4e830d8c85963'
  const base=path.join(home,'.config/legendary/metadata')
  fs.mkdirSync(base,{recursive:true})
  fs.writeFileSync(path.join(base,app+'.json'),JSON.stringify({metadata:{customAttributes:{CloudSaveFolder:{value:'/tmp'}}}}))
  const found=await locate({store:'epic',store_game_id:app},{home,user:'test',wine:path.join(home,'wine')})
  assert.match(found.cloud,/unconfirmed/)
  assert.match(found.dir,/Absolute Drift\/EOS_cloud$/)
})
