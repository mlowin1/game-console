const test = require('node:test')
const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const { createShop } = require('../electron/services/shop.cjs')

class Window extends EventEmitter {
  constructor(options) {
    super()
    this.options = options
    this.webContents = Object.assign(new EventEmitter(), {
      session: { setPermissionRequestHandler() {}, setPermissionCheckHandler() {} },
      setWindowOpenHandler() {}
    })
    Window.last = this
  }
  show() {}
  focus() {}
  isFocused() { return true }
  isDestroyed() { return !!this.destroyed }
  destroy() { this.destroyed = true; this.emit('closed') }
  async loadURL(url) { this.url = url }
}

test('store buttons open isolated HTTPS windows and return cleanly', async () => {
  const shop = createShop(Window)
  assert.throws(() => shop.open('https://example.org'), /Unknown/)
  for (const [store, host] of Object.entries({
    steam: 'store.steampowered.com', epic: 'store.epicgames.com', gog: 'www.gog.com', ea: 'www.ea.com'
  })) {
    await shop.open(store).loading
    const win = Window.last
    assert.equal(new URL(win.url).hostname, host)
    assert.equal(win.options.webPreferences.partition, store==='gog' ? 'persist:finalform-gog-login' : 'persist:shop-' + store)
    assert.equal(win.options.webPreferences.sandbox, true)
    assert.equal(shop.focused(), true)
    assert.equal(shop.close(), true)
    assert.equal(shop.focused(), false)
  }
})

test('failed loads close the window and surface the error to the launcher', async () => {
  class Offline extends Window {
    async loadURL() { throw new Error('Offline') }
  }
  const shop = createShop(Offline)
  await assert.rejects(shop.open('steam').loading, /Store unavailable/)
  assert.equal(shop.focused(), false)
})

test('Epic attempts first-party sign-in before an offer, with fallback and no renderer-supplied destinations',async()=>{
  const visits=[]
  class Browser extends Window {
    async loadURL(url) { visits.push(url) }
  }
  const shop=createShop(Browser,async()=>'https://www.epicgames.com/id/exchange')
  const offer={url:'https://store.epicgames.com/en-US/browse?q=Test'}
  await shop.open('epic',{},offer).loading
  assert.deepEqual(visits,['https://www.epicgames.com/id/exchange',offer.url])
  assert.throws(()=>shop.open('epic',{}, {url:'https://example.org/'}))
  const fallback=createShop(Browser,async()=>{throw Error('Expired')})
  await fallback.open('epic').loading
  assert.equal(visits.at(-1),'https://store.epicgames.com/')
})

const {openGogStore}=require('../electron/services/gog-store.cjs')
const linked={getGogConnectionStatus:()=>({connected:true,username:'player'})}
const product='https://www.gog.com/en/game/knytt_classic'
function gogWindow(user) {
  const win=new Window({})
  const session=win.webContents.session
  session.user=user
  session.cookies={flushStore: async()=>{session.flushed=true}}
  session.fetch=async(url,options)=>{
    assert.equal(options.redirect,'error')
    if(url==='https://embed.gog.com/userData.json'){
      assert.equal(options.headers.Authorization,'Bearer fixture')
      session.user={username:'player',userId:'11'}
    }else{
      assert.equal(url,'https://www.gog.com/userData.json')
      assert.equal(options.headers,undefined)
    }
    return {ok:true,json:async()=>({isLoggedIn:!!session.user,...session.user})}
  }
  return win
}

test('GOG signs in through its fixed API endpoint and opens the exact offer',async()=>{
  const win=gogWindow()
  const api={getCredentials:async()=>({access_token:'fixture'}),
    getUserData:(token,{getJsonImpl})=>getJsonImpl('https://embed.gog.com/userData.json',token)}
  await openGogStore(win,product,linked,api,assert.fail)
  assert.equal(win.url,product)
  assert.equal(win.webContents.session.flushed,true)
})

test('GOG reuses the matching web session and stops on another account',async()=>{
  const win=gogWindow({username:'Player'})
  await openGogStore(win,product,linked,{},assert.fail)
  assert.equal(win.url,product)
  const other=gogWindow({username:'elsewhere'})
  let warned=false
  await openGogStore(other,product,linked,{},async()=>{warned=true})
  assert.equal(warned,true)
  assert.equal(other.url,'https://www.gog.com/account')
})

test('GOG uses interactive fallback for an expired connection and allows disconnected browsing',async()=>{
  const win=gogWindow()
  await openGogStore(win,product,linked,{getCredentials:async()=>null},assert.fail)
  assert.equal(win.url,'https://www.gog.com/account')
  win.destroy()
  const guest=gogWindow()
  await openGogStore(guest,product,{getGogConnectionStatus:()=>({connected:false})},{},assert.fail)
  assert.equal(guest.url,product)
})

test('a background Steam window is raised, without stealing focus after a return', async () => {
  const {showSteamStore} = require('../electron/services/shop.cjs')
  let attempts=0
  const action={
    launch: async()=>({success:true}), waiting:()=>true, delay:async()=>{},
    raise:async name=>{assert.equal(name,'steam');return ++attempts===2},
  }
  assert.equal(await showSteamStore(action),true)
  assert.equal(attempts,2)
  assert.equal(await showSteamStore({...action,waiting:()=>false}),true)
  assert.equal(attempts,2)
  assert.equal(await showSteamStore({...action,launch:async()=>({success:false})}),false)
  assert.equal(await showSteamStore({...action,raise:async()=>false}),false)
})
