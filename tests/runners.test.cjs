const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { DatabaseSync } = require('node:sqlite')
const { discover, createRunners } = require('../electron/services/runners.cjs')
const runtime = require('../electron/integrations/windows-runtime.cjs')

function fixture(t) {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ff-tools-')))
  const db = new DatabaseSync(':memory:')
  db.exec('CREATE TABLE app_settings(key TEXT PRIMARY KEY, value TEXT)')
  t.after(() => { runtime.useRunners(null); db.close(); fs.rmSync(home, { recursive: true, force: true }) })
  const file = (name, data = '') => {
    const target = path.join(home, name)
    fs.mkdirSync(path.dirname(target), { recursive: true })
    fs.writeFileSync(target, data, { mode: 0o755 })
    return target
  }
  const proton = name => {
    file(name + '/files/bin/wine')
    file(name + '/version', '1797844437 experimental-11.0\n')
    return file(name + '/proton')
  }
  const library = path.join(home, 'Games SSD')
  file('.local/share/Steam/steamapps/libraryfolders.vdf', `"libraryfolders"
{
  "0"
  {
    "path" "${library}"
  }
}`)
  const exp = proton('.local/share/Steam/steamapps/common/Proton - Experimental')
  const stable = proton('Games SSD/steamapps/common/Proton 10.0')
  const custom = proton('.local/share/Steam/compatibilitytools.d/GE-Proton-Test')
  file('Games SSD/steamapps/common/Proton incomplete/proton')
  fs.mkdirSync(path.join(home, '.steam'))
  fs.symlinkSync(path.join(home, '.local/share/Steam'), path.join(home, '.steam/steam'))
  const wine = file('bin/wine')
  const wine64 = file('bin/wine64')
  const alt = file('.local/share/lutris/runners/wine/wine-test/bin/wine')
  const env = { PATH: path.dirname(wine) }
  const options = { db, scan: () => discover({ home, env }), busy: () => false, eaBusy: () => false }
  const manager = createRunners(options)
  return { home, options, manager, exp, stable, wine, wine64, custom, alt, env }
}

test('runner discovery reads additional Steam libraries, custom versions and aliases, omitting partial installs', async t => {
  const { manager, exp, stable, custom, wine, alt } = fixture(t)
  const { tools, choices } = await manager.request()
  assert.deepEqual(tools.map(tool => tool.file).sort(), [exp,stable,custom,wine,alt].sort())
  assert.equal(tools.find(tool => tool.file === exp).build, 'experimental-11.0')
  assert.equal(choices.find(row => row.store === 'ea').available.length, 3)
  assert.equal(choices.find(row => row.store === 'epic').available.length, 2)
  assert.equal(manager.resolve('gog').file, exp)
})

test('store preferences persist and affect actual launch commands without switching other stores', async t => {
  const { manager, stable, exp, wine64, wine, alt, options } = fixture(t)
  const { tools } = await manager.request()
  const id = file => tools.find(tool => tool.file === file).id
  runtime.useRunners(manager)
  assert.equal(runtime.findProton(), exp)
  assert.equal(runtime.wineFor('epic'), wine64)
  const first = runtime.buildWindowsCommand('Test.exe', ['-window'], '/prefix')
  assert.deepEqual(first.args, ['run', 'Test.exe', '-window'])
  assert.equal(first.env.STEAM_COMPAT_DATA_PATH, '/prefix')
  await manager.request('set','gog', id(wine))
  const second = runtime.buildWindowsCommand('Test.exe', [], '/prefix')
  assert.equal(second.command, wine)
  assert.equal(second.env.WINEPREFIX, '/prefix/pfx')
  assert.deepEqual(second.args, ['Test.exe'])
  assert.equal(runtime.findProton(), exp)
  assert.equal(runtime.wineFor('epic'), wine64)
  await manager.request('set','ea',id(stable))
  await manager.request('set','epic',id(alt))
  runtime.useRunners(createRunners(options))
  assert.equal(runtime.findProton(), stable)
  assert.equal(runtime.wineFor('epic'), alt)
  assert.equal(runtime.buildWindowsCommand('Test.exe', [], '/prefix').command, wine)
  await manager.request('set','gog','auto')
  assert.equal(runtime.buildWindowsCommand('Test.exe', [], '/prefix').command, exp)
})

test('store locks, arbitrary commands and cross-family EA changes are rejected', async t => {
  const { options, manager } = fixture(t)
  const { tools } = await manager.request()
  const wine = tools.find(tool => tool.kind === 'wine').id
  const proton = tools.find(tool => tool.kind === 'proton').id
  for (const pair of [['steam',proton],['epic',proton],['ea',wine],['gog','/bin/sh'],['__proto__','auto']])
    await assert.rejects(manager.request('set',...pair), /Invalid runner/)
  await assert.rejects(createRunners({ ...options, busy: () => true }).request('set','gog',wine), /busy/)
  await assert.rejects(createRunners({ ...options, eaBusy: () => true }).request('set','ea',proton), /busy/)
  assert.equal(options.db.prepare('SELECT COUNT(*) AS n FROM app_settings').get().n, 0)
})

test('a missing pinned build falls back, stays selected and recovers on refresh', async t => {
  const { manager, stable, exp } = fixture(t)
  const choice = (await manager.request()).tools.find(tool => tool.file === stable)
  await manager.request('set','gog',choice.id)
  fs.renameSync(stable,stable + '.offline')
  assert.equal(manager.resolve('gog').file,exp)
  const row = (await manager.request()).choices.find(item => item.store === 'gog')
  assert.equal(row.saved,choice.id)
  assert(!row.available.includes(row.saved))
  fs.renameSync(stable + '.offline',stable)
  await manager.request()
  assert.equal(manager.resolve('gog').file,stable)
})

test('an external EA handoff leaves GOG and Epic usable', async t => {
  const { options } = fixture(t)
  const service = createRunners({ ...options, busy: store => store === 'ea' })
  const state = await service.request()
  assert.deepEqual(state.choices.map(item => item.busy), [false, true, false])
  await assert.rejects(service.request('set', 'ea', 'auto'), /busy/)
  await service.request('set', 'gog', 'auto')
})

test('empty installations still expose a recoverable automatic choice', async t => {
  const { options } = fixture(t)
  const service = createRunners({ ...options, scan: () => ({ tools: new Map(), defaults: {} }) })
  const result = await service.request()
  assert.deepEqual(result.tools, [])
  assert.equal(service.resolve('gog'), null)
  assert(result.choices.every(item => !item.active && item.available.length === 0))
})

test('per-game runner respects store capabilities and falls back to saved store default', async t => {
  const { manager, stable, custom, alt, wine64 } = fixture(t)
  runtime.useRunners(manager)
  await manager.request('set', 'gog', 'proton:' + stable)
  const command = id => runtime.buildWindowsCommand('game.exe', ['-windowed'], '/prefix', id)
  assert.equal(command('proton:' + custom).command, custom)
  assert.equal(command().command, stable)
  assert.equal(command('wine:' + alt).command, alt)
  assert.equal(runtime.wineFor('epic', 'wine:' + alt), alt)
  assert.equal(runtime.wineFor('epic', 'proton:' + stable), wine64)
  fs.unlinkSync(custom)
  assert.equal(command('proton:' + custom).command, stable)
})
