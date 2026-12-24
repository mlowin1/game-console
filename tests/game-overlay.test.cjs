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

test('panel metrics require the overlay frame and preview cannot control a HUD', async () => {
  const { state, action, preview } = setup()
  preview()
  const sender = state.win.webContents
  const event = { sender, senderFrame: sender.mainFrame }
  await assert.rejects(action({ ...event, senderFrame: {} }, 'metrics'))
  state.win.emit('ready-to-show')
  await assert.rejects(action(event,'hud'))
  assert.equal((await action(event,'metrics')).cpu,null)
  assert.deepEqual(state.calls,[])
})

test('monitor calculates CPU deltas and reports absent readings without invented values', async () => {
  const { createMonitor, toggleHud } = require('../electron/services/monitor.cjs')
  const stats = ['cpu  10 0 10 80 0 0 0 0 1 1', 'cpu  20 0 20 155 5 0 0 0 3 2', '']
  const sample = createMonitor({
    readFile: async file => file === '/proc/stat' ? stats.shift() : 'MemTotal: 8388608 kB\nMemAvailable: 3145728 kB',
    hardware: async () => ({ gpu: null, gpuTemp: null, cpuTemp: 44 }),
  })
  assert.equal((await sample()).cpu, null)
  assert.deepEqual(await sample(), {cpu:20, cpuTemp:44, gpu:null, gpuTemp:null, ram:{used:5,total:8}})
  assert.equal((await sample()).cpu,null)
  assert.equal(await toggleHud('/tmp/other'),false)
})
