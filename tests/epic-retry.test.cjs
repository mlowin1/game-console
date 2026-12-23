const test = require('node:test')
const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')

test('Epic waits for cancellation, retries a signal exit and prevents duplicates', async t => {
  const cp = require('node:child_process')
  const children = []
  t.mock.method(cp, 'spawnSync', () => ({ status: 0 }))
  t.mock.method(cp, 'spawn', () => {
    const child = Object.assign(new EventEmitter(), {
      exitCode: null, stdout: new EventEmitter(), stderr: new EventEmitter(),
      kill(signal) { assert.equal(signal, 'SIGINT'); return true },
    })
    children.push(child)
    return child
  })
  const epic = require('../electron/integrations/epic/legendary.cjs')
  const start = () => epic.startOperation('game', 'install')
  assert.equal(start().success, true)
  assert.equal(epic.cancelOperation('game').success, true)
  const retry = start()
  assert.equal(children.length, 1)
  children[0].emit('close', null, 'SIGINT')
  assert.equal((await retry).success, true)
  assert.equal(start().success, false)
  assert.equal(children.length, 2)
  assert.equal(epic.cancelOperation('game').success, true)
  children[1].emit('close', null, 'SIGINT')
  assert.equal(start().success, true)
})
