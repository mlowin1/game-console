const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { execFile } = require('node:child_process')

const caps = ['Off', '30', '40', '45', '60', '72', '90', '120', '144', '165', '240']
const profiles = {
  Default: ['Off', 'Off'],
  Economy: ['30', '67%'],
  Balanced: ['60', '75%'],
  Performance: ['120', '67%'],
  Quality: ['60', 'Off'],
}
const filters = { FSR: 'fsr', NIS: 'nis', Linear: 'linear', Pixel: 'nearest' }

function executable(file) {
  try { fs.accessSync(file, fs.constants.X_OK); return fs.statSync(file).isFile() }
  catch { return false }
}

function detectPerformance(screen) {
  const scope = ['/usr/games/gamescope', '/usr/bin/gamescope'].find(executable)
  const local = path.join(os.homedir(), '.local/share/finalform-test/bin/ff-mangohud')
  const hud = ['/usr/bin/mangohud', ...(process.env.FINALFORM_RELEASE ? [local] : [])].find(executable)
  let gamescope
  // A CPU Vulkan implementation alone cannot start Gamescope on VMware.
  if (scope) execFile('/usr/bin/vulkaninfo', ['--summary'], { timeout: 5000 }, (err, output) => {
    if (!err && /deviceType.*(DISCRETE_GPU|INTEGRATED_GPU|VIRTUAL_GPU)/.test(output)) gamescope = scope
  })
  return () => {
    const { size, scaleFactor } = screen.getPrimaryDisplay()
    return { width: Math.round(size.width * scaleFactor), height: Math.round(size.height * scaleFactor),
      scope: gamescope && executable(gamescope) ? gamescope : null,
      hud: hud && executable(hud) ? hud : null }
  }
}

function performancePlan(saved, method, game, device, { mode, id } = {}) {
  const { scope, hud, width, height } = device
  const source = game.engine === 'Source'
  const engine = ['Source','Unity','Unreal'].includes(game.engine)
  const canScale = scope || engine
  const canLimit = hud || scope || source || method === 'epic'
  const presets = Object.keys(profiles).filter(name => name === 'Default' || canLimit)
  const scales = canScale ? ['Off', '50%', '67%', '75%', '85%'] : ['Off']
  const modes = scope ? Object.keys(filters) : engine ? ['Game fullscreen'] : []
  const preset = Object.hasOwn(profiles, saved?.preset) ? saved.preset : 'Default'
  const custom = saved?.preset === 'Custom'
  const [target, ratio] = custom ? [saved.cap, saved.scale] : profiles[preset]
  const cap = canLimit && caps.includes(target) ? target : 'Off'
  const scale = scales.includes(ratio) ? ratio : 'Off'
  const filter = custom && modes.includes(saved.filter) ? saved.filter : modes[0]
  const values = { preset: custom ? 'Custom' : preset, cap, scale, filter }
  const choices = { preset: presets, ...(canLimit && { cap: caps }), ...(canScale && { scale: scales }),
    ...(scale !== 'Off' && modes.length > 1 && { filter: modes }) }
  const monitors = ['Off', 'Frames', 'Detailed']
  const monitor = monitors.includes(mode) ? mode : 'Off'
  if (hud || monitor !== 'Off') choices.monitor = hud ? monitors : ['Off']
  values.monitor = monitor
  const control = hud && monitor !== 'Off' && Number.isSafeInteger(id)
    ? 'finalform-' + (process.getuid?.() ?? 0) + '-' + id : null
  const prefix = []
  const extra = []
  const notes = []
  let resolution
  if (scale !== 'Off') {
    const factor = scale === '67%' ? 2/3 : parseInt(scale, 10)/100
    const scaled = n => Math.round(n * factor / 2) * 2
    const w = scaled(width), h = scaled(height)
    resolution = w + 'x' + h
    notes.push(resolution + ' → ' + width + 'x' + height + ' · ' + filter)
    if (scope) prefix.push(scope, '-f', '-w', String(w), '-h', String(h), '-W', String(width),
      '-H', String(height), '-F', filters[filter])
  }
  if (!scope && game.engine !== 'Knytt Classic') notes.push(engine ? 'Scaling requests a lower fullscreen resolution. The game or display handles stretching.'
    : 'Choose the game engine for fullscreen scaling. FSR and NIS need Gamescope with hardware Vulkan.')
  if (target !== 'Off' && !canLimit) notes.push('Frame limiting unavailable. Install MangoHud.')
  if (cap !== 'Off' && !hud && !source && scope) {
    if (!prefix.length) prefix.push(scope, '-f', '-W', String(width), '-H', String(height), '-w', String(width), '-h', String(height))
    prefix.push('-r', cap, '--framerate-limit', cap)
    notes.push('Gamescope target · actual cap depends on refresh rate')
  }
  if (prefix.length) prefix.push('--')
  const limit = cap !== 'Off' && !source
  if (source && cap !== 'Off') extra.push('+fps_max', cap)
  if (hud && (limit || control)) {
    const config = control ? ['control=' + control, 'fps', 'frametime', 'frame_timing', 'position=top-left',
      ...(monitor === 'Detailed' ? ['cpu_stats','gpu_stats','ram','cpu_temp','gpu_temp'] : ['cpu_stats=0','gpu_stats=0'])]
      : ['no_display']
    if (limit) config.push('fps_limit=' + cap)
    prefix.push('/usr/bin/env', 'MANGOHUD_CONFIG=' + config.join(','), hud)
    notes.push('MangoHud · compatible OpenGL and Vulkan games')
  } else if (limit && !scope) {
    prefix.push('/usr/bin/env', 'DXVK_FRAME_RATE=' + cap)
    notes.push('DXVK games only')
  }
  if (!hud) notes.push('Frame monitoring unavailable · install MangoHud.')
  else if (control) notes.push('FPS and frame time appear in the game. Toggle them in the in-game overlay.')
  else notes.push('Choose Frames or Detailed for live game statistics. Leave off for games that block overlays.')
  const manual = method === 'steam' && prefix.length > 0
  return { values, choices, notes, control, resolution: engine ? resolution : undefined, extra,
    steam: manual ? [...prefix.map(item => /^[\w./=,-]+$/.test(item) ? item : "'" + item.replaceAll("'", "'\\''") + "'"), '%command%'].join(' ') : '',
    prefix: manual ? [] : prefix }
}

function wrapLaunch(command, args, prefix = []) {
  return prefix.length ? [prefix[0], [...prefix.slice(1), command, ...args]] : [command, args]
}

module.exports = { detectPerformance, performancePlan, wrapLaunch }
