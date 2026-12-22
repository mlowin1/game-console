const { test } = require('node:test')
const assert = require('node:assert/strict')
const { recoveryFor, waitForRemoval } = require('../src/recovery.ts')

test('store diagnostics yield specific guidance without exposing command output', () => {
  for (const [error, hint] of [
    ['ENOSPC', /Free space/],
    ['Disk full', /Free space/],
    ['EAI_AGAIN', /connection/],
    ['ECONNRESET', /connection/],
    ['HTTP 503', /Wait/],
    ['EACCES', /permissions/],
    ['session expired', /Sign in/],
    ['Installation is no longer active', /Retry/],
    ['Steam is unavailable', /store client/],
    ['unknown', /Installation failed/],
  ]) {
    const result = recoveryFor(new Error(error + ' /private/raw-output'), 'install')
    assert.match(result.message, hint)
    assert.doesNotMatch(result.message, /raw-output/)
  }
  assert.equal(recoveryFor('invalid_grant', 'sync').services, true)
  assert.match(recoveryFor('Game executable not found', 'launch').message, /repair/)
  assert.match(recoveryFor('Wine required', 'launch').message, /Proton/)
})

test('removal polling stops on confirmation, error or exhaustion', async () => {
  let count = 0
  const wait = async () => {}
  await waitForRemoval(async () => ({ removed: ++count === 2 }), wait)
  assert.equal(count, 2)
  await assert.rejects(waitForRemoval(async () => ({ error: 'Denied' }), wait), /Denied/)
  count = 0
  await assert.rejects(waitForRemoval(async () => {
    count++
    return { unavailable: true }
  }, wait, 3), /not confirmed/)
  assert.equal(count, 3)
})

test('a stalled removal check releases the UI at the deadline', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const result = waitForRemoval(() => new Promise(() => {}))
  t.mock.timers.tick(60000)
  await assert.rejects(result, /not confirmed/)
})
