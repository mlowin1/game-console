const storefronts = new Map([
  ['steam', 'https://store.steampowered.com/'],
  ['epic', 'https://store.epicgames.com/'],
  ['gog', 'https://www.gog.com/'],
  ['ea', 'https://www.ea.com/games']
])

// A Legendary session may obtain a single-use Epic exchange code. Never
// expose it to the renderer, an affiliate link, logs or a different origin.
async function epicLogin() {
  const cli = require('../integrations/epic/legendary.cjs')
  if (!(await cli.getConnectionStatus()).connected) return null
  const exec = require('node:util').promisify(require('node:child_process').execFile)
  const {stdout} = await exec(cli.getCommand(),['get-token','--json'],{timeout:10000})
  const code = JSON.parse(stdout).code
  if (typeof code !== 'string' || !/^[a-z0-9_-]{16,128}$/i.test(code)) return null
  const url = new URL('https://www.epicgames.com/id/exchange')
  url.searchParams.set('exchangeCode',code)
  url.searchParams.set('redirectUrl',storefronts.get('epic'))
  return url.href
}

function createShop(BrowserWindow, login, gogStore) {
  let current
  function close() {
    if (!current || current.isDestroyed()) return false
    current.destroy()
    return true
  }

  function open(store, bounds, offer) {
    const url = offer?.url || storefronts.get(store)
    if (offer) {
      const dest = new URL(url)
      if (dest.protocol !== 'https:' || !['www.gog.com','store.steampowered.com','www.cheapshark.com','www.ea.com','store.epicgames.com'].includes(dest.host))
        throw Error('Unsupported store link')
    }
    if (!url) throw new Error('Unknown storefront')
    close()
    const win = new BrowserWindow({
      ...bounds, show: false, autoHideMenuBar: true,
      backgroundColor: '#060a18', title: 'FinalForm Store',
      webPreferences: {
        partition: store==='gog' ? 'persist:finalform-gog-login' : 'persist:shop-' + store,
        sandbox: true, contextIsolation: true, nodeIntegration: false
      }
    })
    current = win
    win.once('closed', () => { if (current === win) current = null })
    const web = win.webContents
    web.session.setPermissionRequestHandler((_web, _permission, callback) => callback(false))
    web.session.setPermissionCheckHandler(() => false)
    const secureOnly = (event, target) => {
      if (!target.startsWith('https://')) event.preventDefault()
    }
    web.on('will-navigate', secureOnly)
    web.on('will-redirect', secureOnly)
    web.setWindowOpenHandler(({ url }) => {
      if (url.startsWith('https://')) void web.loadURL(url).catch(() => {})
      return { action: 'deny' }
    })
    web.on('before-input-event', (event, input) => {
      if (input.type === 'keyDown' && input.key === 'Escape') {
        event.preventDefault()
        win.destroy()
      }
    })
    win.show()
    win.focus()
    async function load() {
      if (store==='gog' && gogStore) return gogStore(win,url)
      if (store==='epic' && login) {
        const entry=await login().catch(()=>null)
        if (win.isDestroyed()) return
        if (entry) {
          try { await win.loadURL(entry) } catch { /* Continue to normal store sign-in. */ }
          if (win.isDestroyed()) return
          web.navigationHistory?.clear()
        }
      }
      await win.loadURL(url)
    }
    const loading = load().then(() => {
      if (!win.isDestroyed()) console.info('Storefront loaded:', store)
    }).catch(error => {
      if (win.isDestroyed() || error.code === 'ERR_ABORTED') return
      win.destroy()
      throw Error('Store unavailable')
    })
    return { loading }
  }
  return { open, close, focused: () => Boolean(current && !current.isDestroyed() && current.isFocused()) }
}

// Ubuntu can leave a running Steam window behind the full-screen launcher.
// Only raise it while the original request still owns focus.
async function showSteamStore({ launch, raise, waiting, delay = ms => new Promise(resolve => setTimeout(resolve,ms)) }) {
  const result = await launch()
  if (!result?.success) return false
  for (const ms of [450, 800, 1500, 2500]) {
    await delay(ms)
    if (!waiting() || await raise('steam')) return true
  }
  return !waiting()
}

module.exports = { createShop, epicLogin, showSteamStore }
