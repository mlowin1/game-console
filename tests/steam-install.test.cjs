const { test } = require('node:test')
const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')

test('Steam queues installs without the interactive install URI', async t => {
  const calls = []
  let failure
  t.mock.method(require('node:child_process'), 'spawn', (command, args) => {
    calls.push([command, ...args])
    const child = new EventEmitter()
    child.unref = () => {}
    process.nextTick(() => failure ? child.emit('error', failure) : child.emit('spawn'))
    return child
  })
  const { installSteamGame, uninstallSteamGame } = require('../electron/installers/steam.cjs')
  for (const id of [null, '', 0, -1, '42 +quit', '4294967296']) {
    assert.equal((await installSteamGame(id)).success, false)
  }
  assert.equal((await installSteamGame('42')).success, true)
  assert.deepEqual(calls, [['steam', '-silent', '+app_install', '42']])
  await uninstallSteamGame(42)
  assert.deepEqual(calls[1], ['steam', '-silent', 'steam://uninstall/42'])
  failure = Object.assign(new Error(), { code: 'ENOENT' })
  assert.match((await installSteamGame(42)).error, /Steam is unavailable/)
  assert.equal(calls.length, 3)
  failure = null
  await installSteamGame(42, '5')
  await require('../electron/installers/steam.cjs').moveSteamGame('42','3')
  assert.deepEqual(calls[3], ['steam','-silent','+app_install','42','5'])
  assert.deepEqual(calls[4], ['steam','-silent','+app_move','42','3'])
})
