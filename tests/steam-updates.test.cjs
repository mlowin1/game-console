const { test } = require('node:test')
const assert = require('node:assert/strict')
const { DatabaseSync } = require('node:sqlite')
const { createSteamUpdates } = require('../electron/services/steam-updates.cjs')

function setup(t) {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  db.exec('CREATE TABLE app_settings(key TEXT PRIMARY KEY, value TEXT); CREATE TABLE game_sessions(status TEXT)')
  const calls = []
  const rows = [{ appId: '42', paused: true, targetBuild: '10' }, { appId: '43', targetBuild: '11' }]
  const options = {
    db, scan: () => ({ updates: rows, unavailable: false }),
    queue: async id => { calls.push(id); return { success: true } },
  }
  return { db, calls, rows, options, manager: createSteamUpdates(options) }
}

test('auto updates persist, wait for games, serialize requests and respect subsequent pauses', async t => {
  const { db, calls, rows, manager, options } = setup(t)
  assert.equal(manager.snapshot().automatic, false)
  await manager.tick()
  assert.deepEqual(calls, [])
  assert.throws(() => manager.setEnabled('false'))
  manager.setEnabled(true)
  const restored = createSteamUpdates(options)
  db.exec("INSERT INTO game_sessions VALUES ('launching')")
  await restored.tick()
  assert.equal((await restored.request('42')).reason, 'playing')
  assert.deepEqual(calls, [])
  db.exec("UPDATE game_sessions SET status='exited'")
  await Promise.all([restored.tick(), restored.tick()])
  assert.deepEqual(calls, ['42'])
  rows[0].active = true
  await restored.tick()
  assert.deepEqual(calls, ['42'])
  rows[0].active = false
  await restored.tick()
  assert.deepEqual(calls, ['42', '43'])
  await createSteamUpdates(options).tick()
  assert.equal(calls.length, 2)
  manager.setEnabled(false)
  rows[0].targetBuild = '12'
  await manager.tick()
  assert.equal(calls.length, 2)
  manager.setEnabled(true)
  await manager.tick()
  assert.equal(calls.at(-1), '42')
})

test('manual requests recheck eligibility, reject duplicates and permit retry on timeout', async t => {
  const { options, calls, rows } = setup(t)
  let time = 0
  const service = createSteamUpdates({ ...options, now: () => time })
  await assert.rejects(service.request('42 +quit'))
  assert.equal((await service.request('999')).success, false)
  await service.request('42')
  assert.equal(service.snapshot().updates[0].state, 'Requested')
  assert.equal((await service.request('42')).success, false)
  time = 61000
  assert.equal(service.snapshot().updates[0].state, 'Not started')
  await service.request('42')
  assert.deepEqual(calls, ['42', '42'])
  rows.shift()
  assert.equal((await service.request('42')).success, false)
})

test('a failed Steam invocation never reports a download or retries in a loop', async t => {
  const { options, rows } = setup(t)
  rows.pop()
  let attempts = 0
  const service = createSteamUpdates({ ...options, queue: async () => { attempts++; throw Error('offline') } })
  service.setEnabled(true)
  await service.tick()
  await service.tick()
  assert.equal(attempts, 1)
  assert.equal(service.snapshot().updates[0].state, 'Not started')
})

test('Steamworks scheduled patch with equal build IDs clears after Steam finishes', t => {
  const fs = require('node:fs')
  const path = require('node:path')
  const { steamworksUpdate } = require('../electron/services/steam-install-status-service.cjs')
  const root = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'ff-works-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  fs.mkdirSync(path.join(root, 'steamapps'))
  const write = flags => fs.writeFileSync(path.join(root, 'steamapps', 'appmanifest_228980.acf'),
    '"AppState"\n{\n"appid" "228980"\n"name" "Steamworks Common Redistributables"\n"StateFlags" "' + flags +
    '"\n"buildid" "27272748"\n"TargetBuildID" "27272748"\n"ScheduledAutoUpdate" "1799067137"\n}')
  assert.equal(steamworksUpdate([root]), null)
  write(6)
  assert.equal(steamworksUpdate([root]).state, 'Scheduled')
  assert.equal(steamworksUpdate([root]).scheduledAt, 1799067137)
  write(518)
  assert.equal(steamworksUpdate([root]).state, 'Paused')
  write(1030)
  assert.equal(steamworksUpdate([root]).state, 'Updating')
  write(4)
  assert.equal(steamworksUpdate([root]), null)
})

test('Steamworks accepts one manual request only while pending', async t => {
  const { options, calls } = setup(t)
  let steamworks = null
  const service = createSteamUpdates({ ...options, scan: () => ({ updates: [], steamworks }) })
  assert.equal((await service.request('228980')).success, false)
  steamworks = { state: 'Scheduled', targetBuild: '42' }
  assert.equal((await service.request('228980')).success, true)
  assert.equal(service.snapshot().steamworks.state, 'Requested')
  assert.equal((await service.request('228980')).success, false)
  steamworks.state = 'Updating'
  assert.equal((await service.request('228980')).success, false)
  assert.deepEqual(calls, ['228980'])
})
