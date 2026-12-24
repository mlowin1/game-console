const path = require('node:path')
const { createMonitor, toggleHud } = require('./monitor.cjs')
const accelerator = 'Control+Shift+F10'

function createGameOverlay({ BrowserWindow, screen, globalShortcut, ipcMain, quick, reset, deployment, launcher }) {
  const games = new Map()
  let panel = null
  let registered = false
  let sample
  const active = () => Array.from(games.values()).at(-1)

  function close() {
    if (panel && !panel.isDestroyed()) panel.destroy()
  }

  function toggle() {
    if (panel) return close()
    const game = active()
    const display = screen.getDisplayMatching(launcher().getBounds())
    const { x, y, width, height } = display.bounds
    const w = Math.min(width, Math.max(384, Math.min(504, Math.round(width * .31))))
    const h = Math.min(height, 698)
    sample = createMonitor()
    reset()
    const win = panel = new BrowserWindow({
      title: 'FinalForm · Game overlay', show: false, frame: false, resizable: false,
      alwaysOnTop: true, skipTaskbar: true, backgroundColor: '#09152c',
      x: x + Math.max(0, width - w - 24), y: y + Math.floor((height - h) / 2), width: w, height: h,
      webPreferences: { preload: path.join(__dirname, '../overlay-preload.cjs'),
        sandbox: true, contextIsolation: true, nodeIntegration: false },
    })
    win.setAlwaysOnTop(true, 'screen-saver')
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    win.webContents.on('will-navigate', event => event.preventDefault())
    win.once('closed', () => {
      if (panel !== win) return
      panel = null
      reset()
      if (!game && !active() && !launcher()?.isDestroyed()) launcher()?.focus()
    })
    win.once('ready-to-show', () => {
      if (panel !== win) return
      win.show()
      win.focus()
    })
    win.on('blur', () => { if (panel === win) close() })
    win.webContents.once('render-process-gone', () => { if (panel === win) close() })
    const loading = deployment
      ? win.loadFile(path.join(__dirname, '../../dist/index.html'), { hash: 'game-overlay' })
      : win.loadURL('http://localhost:5173/#game-overlay')
    loading.catch(() => { if (panel === win) close() })
  }

  ipcMain.handle('overlay:preview', event => {
    const main = launcher()
    if (!main?.isFocused() || event.senderFrame !== main.webContents.mainFrame || active()) return
    toggle()
  })
  ipcMain.handle('overlay:action', async (event, action, value) => {
    if (!panel || event.sender !== panel.webContents || event.senderFrame !== panel.webContents.mainFrame)
      throw Error('Overlay required')
    if (action === 'metrics') return sample()
    if (action === 'hud' && panel.isFocused() && active()?.control) return toggleHud(active().control)
    if (action === 'close') return close()
    if (action !== 'read' && (!panel.isFocused() || !['volume', 'mute', 'micMute', 'output'].includes(action)))
      throw Error('Invalid overlay action')
    const game = active()
    return { game: game && { title: game.title, started: game.started, monitor: Boolean(game.control) }, audio: await quick.audio(action, value) }
  })

  function stop() {
    games.clear()
    close()
    if (registered) globalShortcut.unregister(accelerator)
    registered = false
  }
  return {
    start(id, title, control) {
      games.set(id, { title, control, started: Date.now() })
      close()
      if (!registered) {
        try { registered = globalShortcut.register(accelerator, () => { if (active()) toggle() }) }
        catch { registered = false }
        if (!registered) console.warn('Overlay shortcut unavailable. Use Create + Options.')
      }
    },
    end(id) {
      if (!games.delete(id)) return
      if (!games.size) stop()
      else close()
    },
    command(command, chord) {
      if (chord && (active() || panel)) { toggle(); return true }
      if (!panel) return false
      if (command === 'back') close()
      else if (panel.isFocused()) panel.webContents.send('overlay:command', command)
      return true
    },
    close, stop,
  }
}
module.exports = { createGameOverlay }
