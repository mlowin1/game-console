const { test } = require('node:test')
const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const { startController, discoverControllers } = require('../electron/services/controller-service.cjs')
const { getControllerMapping } = require('../electron/controllers/mappings.cjs')

const device = { file: '/dev/input/js0', mapping: getControllerMapping('Sony DualSense') }
function event(type, number, value) {
  const bytes = Buffer.alloc(8)
  bytes.writeInt16LE(value, 4)
  bytes[6] = type
  bytes[7] = number
  return bytes
}
const right = event(2, 6, 32767)
const select = event(1, 0, 1)

function setup(t, supported = [device]) {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] })
  const streams = []
  const statuses = []
  const commands = []
  let disconnects = 0
  const controller = startController({
    discover: () => ({ supported, status: 'disconnected' }),
    open(file) {
      const stream = new EventEmitter()
      stream.file = file
      stream.destroy = () => stream.emit('close')
      streams.push(stream)
      return stream
    },
    onStatus: status => statuses.push(status),
    onCommand: command => commands.push(command),
    onDisconnected: () => disconnects++,
  })
  t.after(() => controller.stop())
  return { streams, statuses, commands, controller, disconnects: () => disconnects }
}

test('discovery skips generic and event nodes and deduplicates js aliases', () => {
  const io = {
    readdirSync: dir => dir.endsWith('by-id')
      ? ['generic-joystick', 'Sony-DualSense-event-joystick', 'Sony-DualSense-joystick']
      : ['js0', 'js1', 'event0'],
    realpathSync: file => file.includes('generic') ? '/dev/input/js0'
      : file.includes('Sony') ? '/dev/input/js1' : file,
    readFileSync: () => 'Unknown',
  }
  const { supported } = discoverControllers(io)
  assert.deepEqual(supported.map(d => d.file), ['/dev/input/by-id/Sony-DualSense-joystick'])
  io.readdirSync = dir => dir.endsWith('by-id') ? [] : ['js1']
  assert.equal(discoverControllers(io).status, 'unsupported')
  io.readFileSync = () => 'Sony DualSense Wireless Controller'
  assert.equal(discoverControllers(io).supported[0].file, '/dev/input/js1')
})

test('hotplug reports connected only after open and retries after access denial', t => {
  const list = []
  const { streams, statuses, controller } = setup(t, list)
  list.push(device, { ...device, file: '/dev/input/js1' })
  t.mock.timers.tick(1000)
  assert.equal(controller.getConnectedDevice(), null)
  streams[0].emit('error', { code: 'EACCES' })
  t.mock.timers.tick(1000)
  streams[1].emit('open')
  assert.equal(controller.getConnectedDevice(), '/dev/input/js1')
  assert.deepEqual(statuses, ['disconnected', 'denied', 'connected'])
})

test('unplug during repeat clears timers once and rejects stale events after reconnect', t => {
  const { streams, statuses, commands, disconnects } = setup(t)
  const old = streams[0]
  old.emit('open')
  old.emit('data', right)
  t.mock.timers.tick(300)
  old.emit('error', { code: 'ENODEV' })
  old.emit('close')
  t.mock.timers.tick(1000)
  streams[1].emit('open')
  old.emit('data', select)
  old.emit('end')
  streams[1].emit('data', select)
  assert.deepEqual(commands, ['right', 'right', 'select'])
  assert.equal(disconnects(), 1)
  assert.deepEqual(statuses, ['connected', 'disconnected', 'connected'])
})

test('held inputs at connection wait for neutral and buttons fire once per press', t => {
  const { streams: [stream], commands } = setup(t)
  stream.emit('open')
  stream.emit('data', Buffer.concat([event(0x81, 0, 1), select, event(0x82, 0, 24000), event(2, 0, 26000)]))
  t.mock.timers.tick(500)
  assert.deepEqual(commands, [])
  stream.emit('data', Buffer.concat([event(1, 0, 0), select, select, event(2, 0, 0), event(2, 0, 24000)]))
  assert.deepEqual(commands, ['select', 'right'])
})

test('fragmented packets, stick hysteresis and shared D-pad repeats', t => {
  const { streams: [stream], commands } = setup(t)
  stream.emit('open')
  stream.emit('data', right.subarray(0, 3))
  stream.emit('data', Buffer.concat([right.subarray(3), event(2, 0, 20000), event(2, 6, 0), event(2, 0, 11000)]))
  t.mock.timers.tick(300)
  stream.emit('data', event(2, 0, 4000))
  t.mock.timers.tick(500)
  assert.deepEqual(commands, ['right', 'right'])
})

test('focus reset and shutdown cancel repeats without reopening a device', t => {
  const { streams, controller, commands } = setup(t)
  streams[0].emit('open')
  streams[0].emit('data', right)
  controller.resetInput()
  streams[0].emit('data', right)
  t.mock.timers.tick(500)
  streams[0].emit('data', Buffer.concat([event(2, 6, 0), right]))
  controller.stop()
  t.mock.timers.tick(2000)
  assert.equal(streams.length, 1)
  assert.deepEqual(commands, ['right', 'right'])
})

test('pending Discord input is discarded when focus or controller changes', async () => {
  const { createDiscordControllerBridge } = require('../electron/services/discord-controller-bridge.cjs')
  for (const change of ['focus', 'disconnect']) {
    let focused = false
    let connected = true
    const pressed = []
    const bridge = createDiscordControllerBridge({
      isLauncherFocused: () => focused,
      isDiscordRunningImpl: async () => true,
      injector: { press: key => pressed.push(key) },
    })
    const pending = bridge.handleCommand('select', () => connected)
    if (change === 'focus') focused = true
    else connected = false
    assert.equal(await pending, false)
    assert.deepEqual(pressed, [])
  }
})

test('DualSense Options emits Menu once and PS is reserved for Steam', t => {
  const { streams: [stream], commands } = setup(t)
  stream.emit('open')
  stream.emit('data', Buffer.concat([event(1, 10, 1), event(1, 9, 1), event(1, 9, 1)]))
  assert.deepEqual(commands, ['menu'])
  assert.equal(getControllerMapping('Sony DualSense Motion Sensors').id, 'generic')
})

test('wake reopens the controller and ignores the old stream and repeat timer', t => {
  const { controller, streams, commands } = setup(t)
  streams[0].emit('open')
  streams[0].emit('data', right)
  const initial = commands.length
  controller.reconnect()
  streams[0].emit('data', select)
  t.mock.timers.tick(500)
  assert.equal(commands.length, initial)
  streams[1].emit('open')
  streams[1].emit('data', select)
  assert.equal(commands.length, initial + 1)
  assert.equal(controller.getStatus(), 'connected')
})

test('the overlay chord requires Create held before a fresh Options press', t => {
  const stream = new EventEmitter()
  stream.destroy = () => {}
  const calls = []
  const controller = startController({
    discover: () => ({ supported: [device] }), open: () => stream,
    onCommand: (command, button, chord) => calls.push([button, chord]),
  })
  t.after(() => controller.stop())
  stream.emit('open')
  for (const [button, value] of [[9,1],[9,0],[8,1],[9,1],[9,1],[9,0],[8,0],[9,1]])
    stream.emit('data', event(1, button, value))
  assert.deepEqual(calls, [[9,false],[8,false],[9,true],[9,false]])
})

test('DualSense right stick scrolls, repeats and stops at neutral',t=>{
  const {streams:[stream],commands}=setup(t)
  stream.emit('open')
  stream.emit('data',event(2,4,3000))
  stream.emit('data',event(2,4,22000))
  t.mock.timers.tick(300)
  stream.emit('data',event(2,4,0))
  t.mock.timers.tick(800)
  stream.emit('data',event(2,4,-16000))
  assert.deepEqual(commands,['scrollDown','scrollDown','scrollUp'])
})
