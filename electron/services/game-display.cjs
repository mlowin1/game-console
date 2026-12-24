const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { randomUUID } = require('node:crypto')

const windowSizes = ['600x240', '1200x480', '1800x720']

function detectEngine(source) {
  const root = source.install_path
  if (!root || !path.isAbsolute(root)) return null
  const exists = name => fs.existsSync(path.join(root, name))
  if (source.launch_method === 'gog' && String(source.store_game_id) === '1940274368' &&
      exists('game/Knytt Classic') && exists('game/FNA.dll')) return 'Knytt Classic'
  for (const dir of ['', 'game']) {
    let files
    try { files = fs.readdirSync(path.join(root, dir)) } catch { continue }
    if (files.some(name => name.endsWith('_Data') &&
        (files.includes(name.slice(0, -5) + '.x86_64') || files.includes('UnityPlayer.dll') || files.includes('UnityPlayer.so') ||
         exists(path.join(dir, name, 'globalgamemanagers')) || exists(path.join(dir, name, 'Managed/UnityEngine.dll')))))
      return 'Unity'
    if (exists(path.join(dir, 'Engine/Binaries')) && exists(path.join(dir, 'Engine/Content'))) return 'Unreal'
    if (exists(path.join(dir, 'bin/engine.dll')) || exists(path.join(dir, 'bin/engine.so'))) return 'Source'
    if (files.includes('FNA.dll')) return 'FNA'
  }
  return null
}

function location() {
  const data = process.env.XDG_DATA_HOME
  return path.join(data && path.isAbsolute(data) ? data : path.join(os.homedir(), '.local/share'), 'Knytt Classic', 'config.ini')
}

function read(file) {
  const stat = fs.lstatSync(file)
  if (!stat.isFile() || stat.size > 65536) throw Error('Unexpected Knytt configuration file')
  return fs.readFileSync(file, 'utf8')
}

function fields(text) {
  const values = {}
  for (const key of ['Fullscreen', 'FitToScreen', 'WindowScale']) {
    const matches = [...text.matchAll(new RegExp('^' + key + '=(\\d+)\\r?$', 'gm'))]
    if (matches.length !== 1) throw Error('Unsupported Knytt configuration format')
    values[key] = matches[0][1]
  }
  return values
}

function ready(file = location()) {
  try { fields(read(file)); return true } catch { return false }
}

function write(file, text) {
  const tmp = file + '.' + randomUUID()
  try {
    fs.writeFileSync(tmp, text, { flag: 'wx', mode: 0o600 })
    if (fs.existsSync(file)) fs.chmodSync(tmp, fs.lstatSync(file).mode & 0o777)
    fs.renameSync(tmp, file)
  } finally { fs.rmSync(tmp, { force: true }) }
}

function replace(text, values) {
  fields(text)
  return text.replace(/^(Fullscreen|FitToScreen|WindowScale)=\d+/gm, (line, key) =>
    Object.hasOwn(values, key) ? key + '=' + values[key] : line)
}

// Keep a recovery copy until the foreground GOG script exits. Only restore
// video fields so input, audio and other settings saved in-game survive.
function applyKnytt(settings, file = location()) {
  const backup = file + '.finalform-original'
  function restore() {
    if (!fs.existsSync(backup)) return
    const original = read(backup)
    const current = read(file)
    const restored = replace(current, fields(original))
    if (current !== restored) write(file, restored)
    fs.unlinkSync(backup)
  }
  restore() // interrupted launch
  if (!settings || !['Fullscreen','Windowed'].includes(settings.display)) return
  if (!ready(file)) throw Error('Open Knytt once with default display settings to create a supported config.ini.')
  const original = read(file)
  const full = settings.display === 'Fullscreen'
  const scale = windowSizes.indexOf(settings.resolution) + 1
  const updated = replace(original, { Fullscreen: +full, FitToScreen: +full,
    ...(!full && scale && { WindowScale: scale }) })
  if (updated === original) return
  write(backup, original)
  write(file, updated)
  return restore
}

module.exports = { detectEngine, applyKnytt, ready, windowSizes }
