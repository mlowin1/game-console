const test = require('node:test')
const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const { createGameOverlay } = require('../electron/services/game-overlay.cjs')

function setup() {
  const state = { commands: [], calls: [], focus: 0 }
  const handlers = {}
  class Window extends EventEmitter {
    constructor(options) {
      super()
      state.win = this
      this.options = options
      this.webContents = Object.assign(new EventEmitter(), {
        mainFrame: {}, setWindowOpenHandler() {}, send: (_, command) => state.commands.push(command),
      })
    }
    isDestroyed() { return this.closed }
    destroy() { this.closed = true; this.emit('closed') }
    loadFile() { return Promise.resolve() }
    show() {}
    focus() { this.focused = true }
    isFocused() { return this.focused }
    setAlwaysOnTop() {}
  }
  const main = { getBounds: () => ({}), webContents: { mainFrame: {} },
    isDestroyed: () => false, isFocused: () => true, focus: () => state.focus++ }
  const overlay = createGameOverlay({ BrowserWindow: Window, launcher: () => main,
    screen: { getDisplayMatching: () => ({ bounds: { x: 0, y: 0, width: 1280, height: 720 } }) },
    reset() {}, deployment: true,
    globalShortcut: { register(_, cb) { state.toggle = cb; return true }, unregister() { state.toggle = null } },
    quick: { audio: async action => state.calls.push(action) },
    ipcMain: { handle: (name, cb) => { handlers[name] = cb } },
  })
  return { state, overlay, action: handlers['overlay:action'],
    preview: () => handlers['overlay:preview']({ senderFrame: main.webContents.mainFrame }) }
}

test('game overlay scopes shortcuts, returns control on Back and closes on game exit', () => {
  const { state, overlay } = setup()
  assert.equal(overlay.command('menu', true), false)
  overlay.start(1, 'Test')
  assert.equal(overlay.command('menu', false), false)
  overlay.command('menu', true)
  state.win.emit('ready-to-show')
  overlay.command('down')
  assert.deepEqual(state.commands, ['down'])
  overlay.command('back')
  assert.ok(state.win.closed)
  assert.equal(state.focus, 0)
  state.toggle()
  overlay.end(1)
  assert.ok(state.win.closed)
  assert.equal(state.toggle, null)
})

test('preview restores launcher and overlay IPC accepts only focused audio writes', async () => {
  const { state, action, preview } = setup()
  preview()
  const sender = state.win.webContents
  const event = { sender, senderFrame: sender.mainFrame }
  await assert.rejects(action(event, 'volume', 80))
  state.win.emit('ready-to-show')
  await assert.rejects(action({ ...event, senderFrame: {} }, 'mute'))
  await assert.rejects(action(event, 'power', 'suspend'))
  await action(event, 'micMute')
  assert.deepEqual(state.calls, ['micMute'])
  state.win.emit('blur')
  assert.equal(state.focus, 1)
  await assert.rejects(action(event, 'read'))
})
