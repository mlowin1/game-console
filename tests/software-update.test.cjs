const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const { softwareUpdates } = require('../electron/services/software-update.cjs')

function setup(t) {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'ff-update-')))
  t.after(() => fs.rmSync(home, { recursive: true, force: true }))
  const root = path.join(home, '.local/share/finalform-test')
  const dir = path.join(root, 'releases/old')
  const id = '20261224T024050Z-fPrOI1'
  const candidate = path.join(root, 'releases', id)
  const marker = path.join(dir, '.pending')
  fs.mkdirSync(dir, { recursive: true })
  fs.symlinkSync(dir, path.join(root, 'current'))
  fs.writeFileSync(marker, id)
  const exec = path.join(candidate, 'node_modules/electron/dist/electron')
  fs.mkdirSync(path.dirname(exec), { recursive: true })
  fs.writeFileSync(exec, '', { mode: 0o700 })
  fs.writeFileSync(path.join(candidate, 'main'), 'test')
  fs.writeFileSync(path.join(candidate, '.manifest'), require('node:crypto').createHash('sha256').update('test').digest('hex') + '  main\n')
  const select = (mode = 'login', expected = '') => {
    const result = spawnSync('/bin/bash', ['-c',
      'set -eu; source scripts/updates.sh; select_update "$mode" "$expected"; echo "$target"'],
    { encoding: 'utf8', env: { ...process.env, root, old: dir, mode, expected } })
    assert.equal(result.status, 0, result.stderr)
    return result.stdout.trim()
  }
  const calls = []
  const options = { home, dir, busy: () => false, launch: async (...args) => calls.push(args) }
  return { options, calls, id, candidate, dir, marker, select }
}

test('updates default on, respect manual mode across restarts and consume a build once', async t => {
  const { options, select, dir, candidate, id } = setup(t)
  const update = softwareUpdates(options)
  assert.equal((await update()).automatic, true)
  await update('automatic', false)
  assert.equal((await softwareUpdates(options)()).automatic, false)
  assert.equal(select(), dir)
  assert.equal(select('apply', 'stale'), dir)
  assert.equal(select('apply', id), candidate)
  assert.equal(select(), dir)
})

test('automatic launch accepts a complete release', t => {
  const { select, candidate } = setup(t)
  assert.equal(select(), candidate)
})

test('an incomplete release stays quarantined instead of looping on startup', async t => {
  const { options, select, candidate, dir } = setup(t)
  fs.writeFileSync(path.join(candidate, 'main'), 'damaged')
  assert.equal(select(), dir)
  assert.equal((await softwareUpdates(options)()).failed, true)
  assert.equal(select(), dir)
})

test('manual update guards active workloads, sessions, invalid paths and stale confirmations', async t => {
  const { options, calls, id, marker } = setup(t)
  const update = softwareUpdates(options)
  await assert.rejects(softwareUpdates({ ...options, busy: () => true })('install', id))
  await assert.rejects(softwareUpdates({ ...options, session: 'weston' })('install', id))
  await assert.rejects(update('install', 'different'))
  await assert.rejects(update('automatic', 'false'))
  assert.equal(calls.length, 0)
  await update('install', id)
  assert.equal(calls.length, 1)
  assert.deepEqual(calls[0][1].slice(-2), ['apply', id])
  fs.writeFileSync(marker, '../other')
  await assert.rejects(update('install', '../other'))
  assert.equal(calls.length, 1)
})
