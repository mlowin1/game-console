const { STREAMING_SERVICES, openStreamingService, raiseWindow } = require('./media-service.cjs')

function createMediaWindows(BrowserWindow, launch = openStreamingService) {
  const windows = new Map()
  const pending = new Map()
  const focused = () => [...windows.values()].find(w => !w.isDestroyed() && w.isFocused())

  function show(win) {
    if (win.isMinimized()) win.restore()
    win.show()
    win.moveTop()
    win.focus()
  }

  async function open(id, bounds) {
    if (!Object.hasOwn(STREAMING_SERVICES, id)) throw new Error('Unknown media app')
    if (id === 'spotify') {
      if (await raiseWindow('spotify')) return { player: 'desktop' }
      return launch(id)
    }
    const url = STREAMING_SERVICES[id]
    const existing = windows.get(id)
    if (existing && !existing.isDestroyed()) {
      show(existing)
      return { player: 'kiosk', url }
    }
    try {
      return await launch(id)
    } catch {
      // The system browser may be unavailable or unable to open an X11 display.
      const win = new BrowserWindow({
        ...bounds, show: false, fullscreen: true, autoHideMenuBar: true,
        backgroundColor: '#060a18', title: 'FinalForm Media',
        webPreferences: {
          partition: 'persist:media-' + id, sandbox: true,
          nodeIntegration: false, contextIsolation: true
        }
      })
      windows.set(id, win)
      win.once('closed', () => windows.delete(id))
      const web = win.webContents
      web.session.setPermissionRequestHandler((_web, _permission, callback) => callback(false))
      web.session.setPermissionCheckHandler(() => false)
      const secure = (event, target) => {
        if (!target.startsWith('https://')) event.preventDefault()
      }
      web.on('will-navigate', secure)
      web.on('will-redirect', secure)
      web.setWindowOpenHandler(({ url }) => {
        if (url.startsWith('https://')) void web.loadURL(url).catch(() => {})
        return { action: 'deny' }
      })
      show(win)
      const loading = win.loadURL(url).catch(error => {
        if (win.isDestroyed() || error.code === 'ERR_ABORTED') return
        win.destroy()
        throw error
      })
      return { player: 'kiosk', url, loading }
    }
  }
  return {
    focused,
    closeAll() { for (const win of windows.values()) win.destroy() },
    open(id, bounds) {
      if (!pending.has(id)) pending.set(id, open(id, bounds).finally(() => pending.delete(id)))
      return pending.get(id)
    }
  }
}

module.exports = { createMediaWindows }
