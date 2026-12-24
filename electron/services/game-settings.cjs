const { detectEngine, ready, windowSizes } = require('./game-display.cjs')
const { performancePlan } = require('./performance.cjs')
const defaults = { runner: '', engine: 'Default', resolution: 'Default', display: 'Default', graphics: 'Default' }
const engines = ['Default', 'Unity', 'Unreal', 'Source']
const resolutions = ['Default', '1280x720', '1280x800', '1600x900', '1920x1080', '2560x1440', '3840x2160']
const displays = ['Default', 'Windowed', 'Fullscreen']
const graphics = {
  Default: { Default: '' },
  Unity: { Default: '', 'DirectX 11': '-force-d3d11', Vulkan: '-force-vulkan', OpenGL: '-force-glcore' },
  Unreal: { Default: '', 'DirectX 11': '-dx11', 'DirectX 12': '-dx12', Vulkan: '-vulkan' },
  Source: { Default: '', 'Skip intro': '-novid' },
}

// Compile only known presets. Neither IPC nor stored values supply raw arguments.
function argumentsFor({ engine, resolution, display, graphics: api }, scaled) {
  if (!engines.includes(engine) || engine === 'Default') return []
  const args = []
  const unity = engine === 'Unity'
  const unreal = engine === 'Unreal'
  if ((resolutions.includes(resolution) || (scaled === resolution && /^\d{1,5}x\d{1,5}$/.test(resolution))) && resolution !== 'Default') {
    const [w,h] = resolution.split('x')
    if (unreal) args.push('-ResX=' + w, '-ResY=' + h)
    else args.push(unity ? '-screen-width' : '-w', w, unity ? '-screen-height' : '-h', h)
  }
  if (displays.includes(display) && display !== 'Default') {
    if (unity) args.push('-screen-fullscreen', display === 'Windowed' ? '0' : '1')
    else args.push(display === 'Windowed' ? '-windowed' : '-fullscreen')
  }
  if (Object.keys(graphics[engine]).includes(api) && api !== 'Default') args.push(graphics[engine][api])
  return args
}

function createGameSettings({ db, runners, busy, gogWindows, device }) {
  const read = db.prepare('SELECT * FROM game_settings WHERE source_id=?')
  const profile = db.prepare('SELECT * FROM game_performance WHERE source_id=? AND method=?')
  function compile(id, method, values, detected) {
    const knytt = detected === 'Knytt Classic'
    const engine = knytt ? detected : values.engine === 'Default' && engines.includes(detected) ? detected : values.engine
    values = { ...values, engine }
    const saved = profile.get(id, method)
    const mode = db.prepare('SELECT mode FROM game_monitor WHERE source_id=?').get(id)?.mode
    const plan = performancePlan(saved, method, values, device(), { mode, id })
    const effective = plan.resolution ? { ...values, resolution: plan.resolution, display: 'Fullscreen' } : values
    const args = [...argumentsFor(effective, plan.resolution), ...plan.extra]
    return { plan, args, saved }
  }
  function launch(source) {
    const saved = read.get(source.source_id)
    const values = saved?.method === source.launch_method ? saved : defaults
    const detected = detectEngine(source)
    const { plan, args, saved: performance } = compile(source.source_id, source.launch_method, values, detected)
    if (values === defaults && !performance && !plan.control) return {}
    return { runner: values.runner, args,
      ...(plan.control && { control: plan.control }),
      ...(detected === 'Knytt Classic' && { knytt: { display: values.display, resolution: values.resolution } }),
      ...(plan.prefix.length && { prefix: plan.prefix }) }
  }
  function request(id, change) {
    if (!Number.isSafeInteger(id)) throw Error('Invalid edition')
    const source = db.prepare(`SELECT s.game_id,s.store_game_id,i.install_path,i.launch_method AS method
      FROM game_sources s JOIN installations i ON s.id=i.game_source_id
      WHERE s.id=? AND s.owned=1 AND i.install_state='installed' ORDER BY i.id LIMIT 1`).get(id)
    if (!source || !['steam','epic','gog','native'].includes(source.method)) throw Error('Unavailable edition')
    const { method } = source
    const detected = detectEngine({ ...source, launch_method: method })
    const knytt = detected === 'Knytt Classic'
    const automatic = engines.includes(detected)
    const supportsRunner = method === 'epic' || (method === 'gog' && gogWindows(source.store_game_id))
    const tools = supportsRunner ? runners.forGame(method) : null
    const saved = read.get(id)
    const values = { ...defaults }
    if (saved?.method === method) for (const key of Object.keys(values)) values[key] = saved[key]
    if (knytt) {
      values.engine = 'Default'
      values.graphics = 'Default'
      if (!windowSizes.includes(values.resolution)) values.resolution = 'Default'
    }
    const choices = () => knytt ? {
      display: displays,
      ...(values.display === 'Windowed' && { resolution: ['Default', ...windowSizes] }),
    } : ({
      ...(tools && { runner: ['', ...tools.available.map(item => item.id)] }),
      engine: engines,
      ...((values.engine !== 'Default' || automatic) && { resolution: resolutions, display: displays,
        graphics: Object.keys(graphics[values.engine === 'Default' ? detected : values.engine]) }),
    })
    if (change?.field === 'monitor') {
      if (busy(source.game_id)) throw Error('Game busy')
      const { plan } = compile(id, method, values, detected)
      if (!plan.choices.monitor?.includes(change.value)) throw Error('Invalid monitor mode')
      if (change.value === 'Off') db.prepare('DELETE FROM game_monitor WHERE source_id=?').run(id)
      else db.prepare('INSERT OR REPLACE INTO game_monitor(source_id,mode) VALUES (?,?)').run(id, change.value)
    } else if (change && ['preset','cap','scale','filter'].includes(change.field)) {
      if (busy(source.game_id)) throw Error('Game busy')
      const { field, value } = change
      const { plan } = compile(id, method, values, detected)
      if (!plan.choices[field]?.includes(value)) throw Error('Invalid performance option')
      const next = { ...plan.values, preset: 'Custom', [field]: value }
      if (next.preset === 'Default') db.prepare('DELETE FROM game_performance WHERE source_id=?').run(id)
      else db.prepare('INSERT OR REPLACE INTO game_performance(source_id,method,preset,cap,scale,filter) VALUES (?,?,?,?,?,?)')
        .run(id, method, next.preset, next.cap, next.scale, next.filter ?? null)
    } else if (change !== undefined) {
      if (busy(source.game_id)) throw Error('Game busy')
      if (change === null) Object.assign(values, defaults)
      else {
        const { field, value } = change
        const options = choices()
        if (!Object.hasOwn(options, field) || typeof field !== 'string' || !options[field].includes(value))
          throw Error('Invalid game option')
        if (field === 'engine') Object.assign(values, defaults, { runner: values.runner })
        values[field] = value
      }
      if (Object.keys(defaults).every(key => values[key] === defaults[key]))
        db.prepare('DELETE FROM game_settings WHERE source_id=?').run(id)
      else db.prepare(`INSERT OR REPLACE INTO game_settings
        (source_id,method,runner,engine,resolution,display,graphics) VALUES (?,?,?,?,?,?,?)`)
        .run(id, method, values.runner, values.engine, values.resolution, values.display, values.graphics)
    }
    const { plan, args } = compile(id, method, values, detected)
    const displayInfo = knytt
      ? !ready() ? 'Knytt Classic · Configuration unavailable. Launch with Default display mode first.'
        : 'Knytt Classic · FNA · Direct configuration. Fullscreen uses the desktop size after startup. Windowed uses fixed sizes. Original display settings return on exit.'
      : detected === 'FNA' ? 'FNA detected · No direct display support. Use in-game settings.'
        : (detected ? detected + ' detected' : 'Engine unknown') +
          (method === 'gog' && !supportsRunner ? ' · The GOG script may discard launch options.' :
            ' · Launch options are requests. The game controls the final size.')
    return { values, choices: choices(), tools, args, displayInfo, knytt, automatic: automatic ? detected : null,
      performance: { values: plan.values, choices: plan.choices, notes: plan.notes, steam: plan.steam } }
  }
  return { request, launch }
}
module.exports = { createGameSettings, argumentsFor }
