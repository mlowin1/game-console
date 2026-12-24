const test = require('node:test')
const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const { wireless } = require('../electron/services/wireless.cjs')

test('wireless credentials only use stdin and errors are sanitized', async () => {
  const request = { kind: 'wifi', action: 'connect', id: 'ap', password: 'test-secret' }
  const result = await wireless(request, (file, args, options, done) => {
    assert.equal(file, 'python3')
    assert.ok(!JSON.stringify([args, options]).includes(request.password))
    const stdin = new EventEmitter()
    stdin.end = input => {
      assert.deepEqual(JSON.parse(input), request)
      done(Error(request.password))
    }
    return { stdin }
  })
  assert.ok(result.error && !result.error.includes(request.password))
})

test('rejects mismatched wireless actions and missing targets before dispatch', async () => {
  for (const req of [{ kind: 'wifi', action: 'pair', id: 'device' },
    { kind: 'bluetooth', action: 'forget' }, { kind: 'wifi', action: 'scan', password: 'bad' },
    { kind: 'wifi', action: 'shell' }]) await assert.rejects(wireless(req), /Invalid wireless/)
})
