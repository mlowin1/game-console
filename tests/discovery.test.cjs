const test = require('node:test')
const assert = require('node:assert/strict')
const { DatabaseSync } = require('node:sqlite')
const { rank,comparison,card } = require('../electron/services/discovery.cjs')
const { storage,depotSizes,locale,setLocale,gameInfo } = require('../electron/services/game-info.cjs')
const { createRefresh } = require('../electron/services/library-refresh.cjs')

test('recommendations favor recently played titles and exclude owned IDs and title aliases',()=>{
  const seed=[{title:'My Game',app:'2',tags:['rpg'],recent:1},{title:'Other',tags:['race']}]
  const result=rank([{title:'My Game™',id:1,tags:['rpg']},{id:2,title:'Renamed',tags:['rpg']},
    {id:3,title:'Game',tags:['race']},{id:4,title:'Adventure',tags:['rpg']}],seed,seed)
  assert.deepEqual(result.map(x=>x.id),[4,3])
  assert.match(result[0].reason,/played My Game/)
  assert.equal(card({type:0,id:9,name:'Steam Machine',linux_available:true}),undefined)
})

test('compare exact editions, order USD offers and retain partner redirect links',async()=>{
  const response=await comparison({id:3,title:'Star'}, async url=>{
    if(url.includes('gog.com')) return {products:[{title:'Star Deluxe',slug:'deluxe',price:{finalMoney:{currency:'USD',amount:'1.25'}}}]}
    if(url.includes('title=')) return [{external:'Star®',gameID:'42',steamAppID:'3'}]
    if(url.endsWith('stores')) return [{storeID:'25',storeName:'Epic',isActive:'1'}]
    return {info:{title:'Star'},deals:[{storeID:'25',dealID:'test%3D',price:'3.99'}]}
  },async()=>({steam_appid:3,price_overview:{currency:'USD',final:999}}))
  assert.deepEqual(response.offers.map(o=>o.price),[3.99,9.99])
  assert.equal(response.offers[0].url,'https://www.cheapshark.com/redirect?dealID=test%3D')
  assert.deepEqual(response.search.map(x=>x.store),['gog','ea'])
})
test('partial outage preserves genuine free offers without fabricating missing prices',async()=>{
  const response=await comparison({id:5,title:'Free'}, async()=>{throw Error('offline')},async()=>({steam_appid:5,is_free:true}))
  assert.equal(response.partial,true)
  assert.deepEqual(response.offers.map(x=>x.price),[0])
})
test('depot estimates skip other platforms, unrelated languages, shared depots and DLC',()=>{
  const d=(oslist,language)=>({config:{oslist,language},manifests:{public:{size:'30',download:'10'}}})
  const depots={1:d('linux'),2:d('windows'),3:d('linux','english'),4:d('linux','french'),5:{...d('linux'),dlcappid:42},6:{...d('linux'),sharedinstall:1}}
  assert.deepEqual(depotSizes(depots,'english'),{download:20,size:60})
  assert.deepEqual(depotSizes({1:{}},'english'),{})
  assert.equal(storage({pc_requirements:{minimum:'RAM: 4 GB<br><strong>Storage:</strong> 13 GB available'}}),'13 GB')
})
test('language is persisted and offline descriptions remain isolated by edition and locale',async()=>{
  const db=new DatabaseSync(':memory:')
  db.exec(`CREATE TABLE app_settings(key TEXT PRIMARY KEY,value TEXT);
    CREATE TABLE games(id,title); INSERT INTO games VALUES(1,'Moonlighter');
    CREATE TABLE game_sources(id,game_id,owned,store,store_game_id); INSERT INTO game_sources VALUES(12,1,1,'steam','606150');
    CREATE TABLE installations(game_source_id,install_path,install_state,launch_target);
    CREATE TABLE game_facts(source_id,language,payload,checked)`)
  for(const lang of ['english','french']) db.prepare('INSERT INTO game_facts VALUES(12,?,?,?)').run(lang,JSON.stringify({description:lang}),Date.now())
  assert.equal(locale(db),'english')
  assert.equal((await gameInfo(db,12)).description,'english')
  setLocale(db,'french')
  assert.equal((await gameInfo(db,12)).description,'french')
  assert.throws(()=>setLocale(db,'unknown'))
  await assert.rejects(gameInfo(db,9))
  db.close()
})
test('return refresh coalesces, throttles, skips busy work and isolates failures',async()=>{
  let busy=true,time=0
  const changes=[],results=[]
  const refresh=createRefresh({busy:()=>busy,now:()=>time,providers:{
    steam:async()=>{throw Error('offline')}, epic:async()=>({found:4,added:1}),gog:async()=>false
  },changed:name=>changes.push(name),record:(name,r)=>results.push([name,r.success])})
  await refresh()
  assert.equal(results.length,0)
  busy=false
  await Promise.all([refresh(),refresh()])
  await refresh()
  assert.deepEqual(changes,['epic'])
  assert.deepEqual(results,[['steam',false],['epic',true]])
  time=35000
  await refresh()
  assert.equal(changes.length,2)
})
test('GOG uses the owned product ID for portrait art and preserves manual selections',async t=>{
  const db=new DatabaseSync(':memory:')
  db.exec(`CREATE TABLE games(id,title,cover_image,cover_source,cover_override);
    INSERT INTO games VALUES(1,'Same','https://cdn/header.jpg','steam','manual');
    CREATE TABLE game_sources(game_id,owned,store,store_game_id);
    INSERT INTO game_sources VALUES(1,1,'gog','11')`)
  t.mock.method(globalThis,'fetch',async()=>({ok:true,json:async()=>({products:[
    {id:'12',coverVertical:'https://images.gog-statics.com/abc.jpg'},
    {id:'11',coverVertical:'https://images.gog-statics.com/def.jpg'}]})}))
  let count=0
  await require('../electron/services/game-info.cjs').fixArtwork(db,()=>count++)
  assert.equal(count,1)
  const row=db.prepare('select * from games').get()
  assert.equal(row.cover_image,'https://images.gog-statics.com/def.jpg')
  assert.equal(row.cover_override,'manual')
  db.close()
})
