const { test } = require('node:test')
const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const { createExternalControls } = require('../electron/services/external-controls.cjs')

function setup(t) {
  t.mock.timers.enable({ apis: ['setInterval'] })
  const writes = []
  const child = Object.assign(new EventEmitter(), {
    stdin: Object.assign(new EventEmitter(), { write: line => writes.push(line.trim()), end() {} }),
    stdout: new EventEmitter(),
  })
  const view = { render(model) { this.model = model }, close() { this.closed = true } }
  const pad = createExternalControls({ start: () => child, show: () => view })
  t.after(pad.stop)
  assert.equal(pad.axis(0, 30000), false)
  pad.command('external')
  pad.command('select')
  assert.deepEqual(writes, [])
  child.stdout.emit('data', 'ready')
  return { pad, view, writes }
}

test('pointer moves and scrolls only while active and outside the dead zone', t => {
  const { pad, view, writes } = setup(t)
  pad.axis(0, 32767)
  pad.axis(4, 32767)
  t.mock.timers.tick(80)
  assert.deepEqual(writes.at(-1), 'move 15 0 -1')
  pad.axis(0, 400)
  pad.axis(4, 0)
  t.mock.timers.tick(100)
  assert.equal(writes.length, 5)
  for (const command of ['select', 'secondary', 'back', 'up', 'down', 'enter']) pad.command(command)
  assert.deepEqual(writes.slice(5), ['click','rightclick','escape','shift+tab','tab','enter'])
  pad.axis(1, 30000)
  pad.stop()
  t.mock.timers.tick(500)
  assert.equal(writes.length, 11)
  assert.ok(view.closed)
})

test('keyboard consumes directions and clicks, supports shift, and closes without sending Escape', t => {
  const { pad, view, writes } = setup(t)
  pad.command('menu')
  assert.equal(view.model.labels[10], 'q')
  assert.equal(view.model.labels.length, 50)
  for (const key of ['select','up','left','left','left','left','select']) pad.command(key)
  assert.equal(view.model.index, 46)
  assert.equal(view.model.labels[10], 'Q')
  for (const key of ['right','right','right','right','select','back']) pad.command(key)
  assert.deepEqual(writes, ['code16', 'shift+code2'])
  assert.equal(view.model.labels, undefined)
})

const { createAutoMouse } = require('../electron/services/external-controls.cjs')

test('one activation per successful launch regardless of focus event ordering', async () => {
  let focused = true, count = 0
  const auto = createAutoMouse({ focused: () => focused, available: () => true, activate: () => count++ })
  const result = { launched: true }
  assert.equal(await auto.open(() => result), result)
  assert.equal(count, 0)
  focused = false
  auto.blur()
  auto.blur()
  assert.equal(count, 1)
  focused = true
  const pending = Promise.withResolvers()
  const opening = auto.open(() => pending.promise)
  focused = false
  auto.blur()
  assert.equal(count, 1)
  pending.resolve({ success: true })
  await opening
  assert.equal(count, 2)
})

test('ignore ordinary blurs, background installs, failures, stale launches and active games', async () => {
  let focused = true, available = true, time = 0
  const auto = createAutoMouse({ focused: () => focused, available: () => available,
    now: () => time, activate: () => assert.fail('Unexpected mouse activation') })
  function blur() { focused = false; auto.blur(); focused = true }
  blur()
  await auto.open(() => ({ success: true }), r => r.handedOff)
  blur()
  await auto.open(() => ({ success: false }))
  blur()
  await assert.rejects(auto.open(() => Promise.reject(new Error('failed'))))
  blur()
  const late = auto.open(() => ({}))
  auto.cancel()
  await late
  blur()
  await auto.open(() => ({}))
  time += 16000
  blur()
  await auto.open(() => ({}))
  available = false
  blur()
  available = true
  blur()
})

test('external keyboard shortcuts send space and delete without moving focus', t => {
  const { pad, view, writes } = setup(t)
  for (const command of ['menu', 'topbar', 'secondary']) pad.command(command)
  assert.deepEqual(writes, ['space', 'delete'])
  assert.equal(view.model.index, 10)
})
