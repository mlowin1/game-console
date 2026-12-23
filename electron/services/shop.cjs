const storefronts = new Map([
  ['steam', 'https://store.steampowered.com/'],
  ['epic', 'https://store.epicgames.com/'],
  ['gog', 'https://www.gog.com/'],
  ['ea', 'https://www.ea.com/games']
])

function createShop(BrowserWindow) {
  let current
  function close() {
    if (!current || current.isDestroyed()) return false
    current.destroy()
    return true
  }

  function open(store, bounds) {
    const url = storefronts.get(store)
    if (!url) throw new Error('Unknown storefront')
    close()
    const win = new BrowserWindow({
      ...bounds, show: false, autoHideMenuBar: true,
      backgroundColor: '#060a18', title: 'FinalForm Store',
      webPreferences: {
        partition: 'persist:shop-' + store,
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
    const loading = win.loadURL(url).then(() => {
      if (!win.isDestroyed()) console.info('Storefront loaded:', store)
    }).catch(error => {
      if (win.isDestroyed() || error.code === 'ERR_ABORTED') return
      win.destroy()
      throw error
    })
    return { loading }
  }
  return { open, close, focused: () => Boolean(current && !current.isDestroyed() && current.isFocused()) }
}

module.exports = { createShop }
