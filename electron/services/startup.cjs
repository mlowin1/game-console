const fs = require('node:fs')
const path = require('node:path')

function startup(home, config, enabled) {
  const script = path.join(home, '.local/share/finalform-test/current/scripts/remote.sh')
  if (!/^\/[a-zA-Z0-9_. /-]+$/.test(script)) throw Error('Unsupported home directory')
  const file = path.join(config, 'autostart', 'finalform-test.desktop')
  const entry = [
    '[Desktop Entry]', 'Type=Application', 'Name=FinalForm',
    'Exec=/bin/bash "' + script + '" login', 'Terminal=false', ''
  ].join('\n')
  let existing
  try { existing = fs.readFileSync(file, 'utf8') }
  catch (error) { if (error.code !== 'ENOENT') throw error }
  if (existing !== undefined && existing !== entry) throw Error('Custom startup entry')
  if (enabled === undefined) return existing === entry
  if (typeof enabled !== 'boolean') throw Error('Expected boolean')
  if (enabled && !existing) {
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 })
    fs.writeFileSync(file, entry, { flag: 'wx', mode: 0o600 })
  } else if (!enabled && existing) fs.unlinkSync(file)
  return enabled
}
module.exports = { startup }
