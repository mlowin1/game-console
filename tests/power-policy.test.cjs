const test = require('node:test')
const assert = require('node:assert/strict')
const { DatabaseSync } = require('node:sqlite')
const { createPowerPolicy } = require('../electron/services/power-policy.cjs')

function setup(t) {
  const db = new DatabaseSync(':memory:')
  db.exec('CREATE TABLE app_settings(key TEXT PRIMARY KEY, value TEXT)')
  t.after(() => db.close())
  const state = { time: 0, busy: false, focused: true, dispatches: 0, calls: [] }
  const options = { db, now: () => state.time, busy: () => state.busy, focused: () => state.focused,
    suspend: async valid => {
      if (valid()) state.dispatches++
      if (state.deny) throw Error('Denied')
    },
    blocker: { start(type) { state.calls.push(type); return 0 }, stop(id) { state.calls.push(id) } } }
  const policy = createPowerPolicy(options)
  async function advance(seconds) {
    let result
    for (let n = 0; n < seconds; n++) {
      state.time += 1000
      result = await policy.poll()
    }
    return result
  }
  return { state, policy, advance, options }
}

test('idle sleep defaults off, persists only supported choices and warns a minute ahead', async t => {
  const { policy, state, advance, options } = setup(t)
  assert.equal(policy.configure().minutes, 0)
  await advance(1200)
  assert.equal(state.dispatches, 0)
  assert.throws(() => policy.configure(1))
  policy.configure(15)
  assert.equal(createPowerPolicy(options).configure().minutes, 15)
  assert.equal(await advance(840), 60)
  assert.equal(await advance(59), 1)
  policy.reset()
  await advance(2)
  assert.equal(state.dispatches, 0)
  await advance(900)
  assert.equal(state.dispatches, 1)
})

test('busy work prevents sleep, releases the inhibitor, and requires fresh idle time', async t => {
  const { policy, state, advance } = setup(t)
  policy.configure(15)
  await advance(895)
  state.busy = true
  policy.protect()
  policy.protect()
  await advance(30)
  state.busy = false
  policy.protect()
  await advance(60)
  assert.deepEqual(state.calls, ['prevent-app-suspension', 0])
  assert.equal(state.dispatches, 0)
})

test('wake, lost focus and missed heartbeat clear an impending sleep', async t => {
  const { policy, state, advance } = setup(t)
  policy.configure(15)
  await advance(890)
  policy.pause()
  await advance(900)
  policy.resume()
  await advance(890)
  state.focused = false
  await advance(15)
  state.focused = true
  await advance(890)
  state.time += 60000
  assert.equal(await advance(10), 0)
  assert.equal(state.dispatches, 0)
})

test('permission failure pauses automatic sleep until the user reselects a timer', async t => {
  const { policy, state, advance } = setup(t)
  state.deny = true
  policy.configure(15)
  assert.equal(await advance(900), -1)
  await advance(1000)
  assert.equal(state.dispatches, 1)
  assert.equal(policy.configure().failed, true)
  assert.equal(policy.configure(0).failed, false)
})

test('VMware detection uses systemd or DMI without matching physical hardware', async () => {
  const { detectVMware } = require('../electron/services/power-policy.cjs')
  const missing = async () => { throw Error('unavailable') }
  assert.equal(await detectVMware(async () => ({ stdout: 'vmware\n' }), missing), true)
  assert.equal(await detectVMware(missing, async path => path.endsWith('sys_vendor') ? 'VMware, Inc.' : ''), true)
  assert.equal(await detectVMware(missing, async path => path.endsWith('product_name') ? 'VMware Virtual Platform' : missing()), true)
  assert.equal(await detectVMware(missing, async () => 'Dell Inc.'), false)
  assert.equal(await detectVMware(async () => ({ stdout: 'kvm' }), missing), false)
})

test('VMware ignores a saved timer without erasing the physical console preference', async t => {
  const { policy, state, options } = setup(t)
  policy.configure(15)
  const guest = createPowerPolicy({ ...options, vmware: true })
  assert.deepEqual(guest.configure(), { minutes: 0, failed: false, vmware: true })
  assert.throws(() => guest.configure(30), /VMware/)
  for (let i = 0; i < 1000; i++) {
    state.time += 1000
    assert.equal(await guest.poll(), 0)
  }
  assert.equal(state.dispatches, 0)
  assert.equal(createPowerPolicy(options).configure().minutes, 15)
})
