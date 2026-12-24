const test = require('node:test')
const assert = require('node:assert/strict')
const { DatabaseSync } = require('node:sqlite')
const { createGameSettings, argumentsFor } = require('../electron/services/game-settings.cjs')

function fixture(t) {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  db.exec(`
    CREATE TABLE game_sources(id INTEGER PRIMARY KEY,game_id,store_game_id,owned);
    CREATE TABLE installations(id INTEGER PRIMARY KEY,game_source_id,launch_method,install_state);
    CREATE TABLE game_monitor (
      source_id INTEGER PRIMARY KEY REFERENCES game_sources(id) ON DELETE CASCADE,
      mode TEXT NOT NULL
    );
    CREATE TABLE game_performance(source_id INTEGER PRIMARY KEY,method,preset,cap,scale,filter);
    CREATE TABLE game_settings(source_id INTEGER PRIMARY KEY,method,runner,engine,resolution,display,graphics);
    INSERT INTO game_sources VALUES (1,10,'a',1),(2,10,'b',1),(3,11,'c',0),(4,12,'d',1);
    INSERT INTO installations VALUES (1,1,'epic','installed'),(2,2,'steam','installed'),
      (3,3,'epic','installed'),(4,4,'gog','installed');
  `)
  db.exec("ALTER TABLE installations ADD COLUMN install_path TEXT")
  const options = { db, device: () => ({ width: 1920, height: 1080, hud: "/usr/bin/mangohud" }), busy: () => false, gogWindows: () => false,
    runners: { forGame: () => ({ available: [{ id: 'wine:one' }] }) } }
  return { ...createGameSettings(options), options }
}

test('settings survive reopening, isolate editions, and reset independently', t => {
  const { request, options } = fixture(t)
  request(1, { field: 'runner', value: 'wine:one' })
  request(1, { field: 'engine', value: 'Unity' })
  request(1, { field: 'resolution', value: '1280x720' })
  request(1, { field: 'display', value: 'Windowed' })
  request(1, { field: 'graphics', value: 'Vulkan' })
  const { launch } = createGameSettings(options)
  assert.deepEqual(launch({ source_id: 1, launch_method: 'epic' }), { runner: 'wine:one',
    args: ['-screen-width','1280','-screen-height','720','-screen-fullscreen','0','-force-vulkan'] })
  assert.deepEqual(launch({ source_id: 2, launch_method: 'steam' }), {})
  assert.deepEqual(launch({ source_id: 1, launch_method: 'native' }), {})
  request(2, { field: 'engine', value: 'Source' })
  assert.deepEqual(request(1, { field: 'engine', value: 'Unreal' }).args, [])
  assert.equal(request(1).values.runner, 'wine:one')
  request(1, null)
  assert.deepEqual(launch({ source_id: 1, launch_method: 'epic' }), {})
  assert.equal(request(2).values.engine, 'Source')
})

test('rejects invalid, unavailable and busy edits', t => {
  const { request, options } = fixture(t)
  for (const id of [3, 100, '1']) assert.throws(() => request(id))
  for (const id of [2,4]) assert.throws(() => request(id, { field: 'runner', value: 'wine:one' }))
  for (const field of ['runner','engine','__proto__','resolution','command'])
    assert.throws(() => request(1, { field, value: '/bin/sh' }))
  assert.throws(() => createGameSettings({ ...options, busy: () => true }).request(1, null))
  options.db.exec("UPDATE installations SET install_state='downloading'")
  assert.throws(() => request(1, null))
})

test('preset compiler cannot inject unrecognized options', () => {
  assert.deepEqual(argumentsFor({ engine: 'Unreal', resolution: '1920x1080', display: 'Fullscreen', graphics: 'DirectX 11' }),
    ['-ResX=1920','-ResY=1080','-fullscreen','-dx11'])
  assert.deepEqual(argumentsFor({ engine: 'Source', resolution: '1x2 --foo', graphics: 'Skip intro' }), ['-novid'])
  assert.deepEqual(argumentsFor({ engine: 'Unity', graphics: '__proto__', display: '--foo' }), [])
})

test('presets use per-edition overrides and preserve manual compatibility on reset', t => {
  const { request, launch, options } = fixture(t)
  const source = { source_id: 1, launch_method: 'epic' }
  const set = (field, value) => request(1, { field, value })
  set('engine', 'Unity')
  set('display', 'Windowed')
  set('resolution', '1600x900')
  const original = launch(source)
  set('preset', 'Economy')
  assert.deepEqual(launch(source).args, ['-screen-width','1280','-screen-height','720','-screen-fullscreen','1'])
  assert.deepEqual(launch(source).prefix, ['/usr/bin/env','MANGOHUD_CONFIG=no_display,fps_limit=30','/usr/bin/mangohud'])
  assert.deepEqual(launch({source_id: 2, launch_method: 'steam'}), {})
  assert.equal(set('cap','45').performance.values.preset, 'Custom')
  assert.equal(createGameSettings(options).launch(source).prefix[1], 'MANGOHUD_CONFIG=no_display,fps_limit=45')
  set('preset','Default')
  assert.deepEqual(launch(source), original)
  set('preset','Performance')
  request(1, null)
  assert.equal(launch(source).prefix[1], 'MANGOHUD_CONFIG=no_display,fps_limit=120')
  assert.deepEqual(launch(source).args, [])
})

test('performance rejects untrusted options and busy games', t => {
  const { request, options } = fixture(t)
  for (const field of ['cap','preset','scale','filter'])
    assert.throws(() => request(1,{field,value:'-- /bin/sh'}))
  assert.throws(() => request(1,{field:'filter',value:'FSR'}))
  assert.throws(() => createGameSettings({ ...options, busy: () => true }).request(1,{field:'preset',value:'Balanced'}))
  assert.equal(request(1).performance.values.preset, 'Default')
})

const { performancePlan, wrapLaunch } = require('../electron/services/performance.cjs')
const hardware = { width: 1920, height: 1080, scope: '/usr/games/gamescope', hud: '/usr/bin/mangohud' }

test('hardware scaling wraps game with dimensions, filter and limiter, preserving argument boundaries', () => {
  const plan = performancePlan({ preset: 'Balanced' }, 'gog', {}, hardware)
  const [exe, args] = wrapLaunch('/games/a b/run', ['--one two'], plan.prefix)
  assert.equal(exe, hardware.scope)
  assert.deepEqual(args, ['-f','-w','1440','-h','810','-W','1920','-H','1080','-F','fsr','--',
    '/usr/bin/env','MANGOHUD_CONFIG=no_display,fps_limit=60',hardware.hud,'/games/a b/run','--one two'])
  for (const [filter, flag] of [['NIS','nis'],['Pixel','nearest'],['Linear','linear']]) {
    const plan = performancePlan({ preset: 'Custom', scale: '50%', filter, cap: 'Off' }, 'native', {}, hardware)
    assert.equal(plan.prefix.at(-2), flag)
  }
})

test('Steam separates client-managed wrappers from automatic Source flags', () => {
  const plan = performancePlan({ preset: 'Quality' }, 'steam', {}, hardware)
  assert.deepEqual(plan.prefix, [])
  assert.match(plan.steam, /fps_limit=60 .*mangohud %command%$/)
  const auto = performancePlan({ preset: 'Quality' }, 'steam', { engine: 'Source' }, hardware)
  assert.equal(auto.steam, '')
  assert.deepEqual(auto.extra,['+fps_max','60'])
})

test('no software Vulkan wrapper or unknown arguments when capabilities change', () => {
  const vm = { ...hardware, scope: null, hud: null }
  const saved = { preset:'Custom', scale:'50%', cap:'40', filter:'NIS' }
  const plan = performancePlan(saved,'epic',{},vm)
  assert.deepEqual(plan.prefix, ['/usr/bin/env','DXVK_FRAME_RATE=40'])
  assert.equal(plan.values.scale, 'Off')
  assert.equal(plan.choices.filter, undefined)
  assert.deepEqual(performancePlan(saved,'native',{},vm).prefix, [])
  assert.deepEqual(performancePlan({...saved, cap: '40; echo', scale: '--bad'},'native',{},hardware).prefix, [])
})

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { applyKnytt, detectEngine, ready } = require('../electron/services/game-display.cjs')

function knyttFixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ff-display-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  fs.mkdirSync(path.join(root, 'game'))
  for (const name of ['Knytt Classic', 'FNA.dll']) fs.writeFileSync(path.join(root,'game',name), '')
  const file = path.join(root, 'config.ini')
  const original = 'Fullscreen=0\r\nFullscreenIndex=1\r\nFitToScreen=0\r\nWindowScale=2\r\nSoundVolume=1'
  fs.writeFileSync(file, original)
  return { root, file, original }
}

test('Knytt uses its own display adapter even with a legacy Unity preference', t => {
  const { root } = knyttFixture(t)
  const { request, launch, options: { db } } = fixture(t)
  const source = { source_id: 4, launch_method: 'gog', store_game_id: '1940274368', install_path: root }
  assert.equal(detectEngine({ ...source, store_game_id: 'other' }), 'FNA')
  db.prepare('UPDATE installations SET install_path=? WHERE id=4').run(root)
  db.exec("UPDATE game_sources SET store_game_id='1940274368' WHERE id=4")
  db.exec("INSERT INTO game_settings VALUES (4,'gog','','Unity','1920x1080','Fullscreen','Vulkan')")
  assert.deepEqual(Object.keys(request(4).choices), ['display'])
  assert.deepEqual(launch(source).args, [])
  assert.equal(launch(source).knytt.display, 'Fullscreen')
  request(4, {field:'display',value:'Windowed'})
  request(4, {field:'resolution',value:'1800x720'})
  assert.equal(launch(source).knytt.resolution, '1800x720')
  assert.throws(() => request(4, {field:'resolution',value:'1920x1080'}))
  request(4, null)
  assert.deepEqual(launch(source), {})
})

test('Knytt restores video fields while preserving unrelated changes and formatting', t => {
  const { file, original } = knyttFixture(t)
  const restore = applyKnytt({ display: 'Fullscreen' }, file)
  assert.equal(fs.readFileSync(file + '.finalform-original','utf8'), original)
  const applied = fs.readFileSync(file, 'utf8')
  assert.match(applied, /Fullscreen=1\r\nFullscreenIndex=1\r\nFitToScreen=1/)
  fs.writeFileSync(file, applied.replace('SoundVolume=1','SoundVolume=0'))
  restore()
  assert.equal(fs.readFileSync(file,'utf8'), original.replace('SoundVolume=1','SoundVolume=0'))
  assert.equal(fs.existsSync(file + '.finalform-original'), false)
})

test('Knytt recovers after interrupted launches and refuses malformed settings', t => {
  const { file, original } = knyttFixture(t)
  applyKnytt({ display:'Windowed', resolution:'600x240' }, file)
  assert.match(fs.readFileSync(file,'utf8'), /WindowScale=1/)
  applyKnytt(undefined, file)
  assert.equal(fs.readFileSync(file,'utf8'), original)
  fs.writeFileSync(file,'Fullscreen=0')
  assert.equal(ready(file),false)
  assert.throws(() => applyKnytt({display:'Fullscreen'}, file))
  assert.equal(fs.readFileSync(file,'utf8'),'Fullscreen=0')
})

test('automatic Unity detection enables engine flags without a manual choice', t => {
  const { root } = knyttFixture(t)
  fs.mkdirSync(path.join(root,'Game_Data'))
  fs.writeFileSync(path.join(root,'UnityPlayer.dll'),'')
  const { request, launch, options: { db } } = fixture(t)
  db.prepare('UPDATE installations SET install_path=? WHERE id=1').run(root)
  assert.equal(request(1).automatic,'Unity')
  request(1,{field:'display',value:'Fullscreen'})
  assert.deepEqual(launch({source_id:1,launch_method:'epic',install_path:root}).args,['-screen-fullscreen','1'])
})

test('frame monitoring is opt-in, scoped by edition and shares the cap wrapper', t => {
  const { request, launch, options } = fixture(t)
  const source = { source_id: 1, launch_method: 'epic' }
  assert.deepEqual(launch(source), {})
  const set = value => request(1, {field:'monitor',value})
  assert.throws(() => set('control=other'))
  set('Frames')
  const frames = launch(source)
  assert.match(frames.control, /^finalform-\d+-1$/)
  assert.match(frames.prefix[1], /fps,frametime,frame_timing/)
  assert.doesNotMatch(frames.prefix[1], /fps_limit|no_display/)
  assert.equal(request(2).performance.values.monitor,'Off')
  set('Detailed')
  request(1,{field:'preset',value:'Economy'})
  const detailed = createGameSettings(options).launch(source)
  assert.match(detailed.prefix[1], /cpu_temp,gpu_temp,fps_limit=30/)
  assert.equal(detailed.prefix.filter(p => p === '/usr/bin/mangohud').length,1)
  set('Off')
  assert.equal(launch(source).prefix[1],'MANGOHUD_CONFIG=no_display,fps_limit=30')
  const steam = request(2,{field:'monitor',value:'Frames'})
  assert.match(steam.performance.steam, /control=finalform-\d+-2,.* %command%$/)
  assert.equal(launch({source_id:2,launch_method:'steam'}).prefix,undefined)
})
