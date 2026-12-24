const fs = require('node:fs')
const path = require('node:path')
const run = require('node:util').promisify(require('node:child_process').execFile)

// Builds arrive over authenticated SSH. The renderer cannot supply paths or commands.
function softwareUpdates({ home, dir, session, busy, launch = run }) {
  const root = path.join(home, '.local/share/finalform-test')
  const manual = path.join(root, 'manual-updates')
  const marker = path.join(dir, '.pending')
  let installing = false

  function status() {
    let pending = ''
    try { pending = fs.readFileSync(marker, 'utf8').trim() }
    catch (error) { if (error.code !== 'ENOENT') throw error }
    if (pending && !/^[0-9]{8}T[0-9]{6}Z-[a-zA-Z0-9]{6}$/.test(pending)) throw Error('Invalid release')
    return { current: path.basename(dir), automatic: !fs.existsSync(manual), pending,
      failed: !pending && fs.existsSync(path.join(dir, '.failed-update')),
      session: Boolean(session), busy: Boolean(pending && busy()) }
  }

  return async (action = 'read', value) => {
    if (action === 'read') return status()
    if (installing || fs.realpathSync(path.join(root, 'current')) !== dir) throw Error('Release changing')
    if (action === 'automatic' && typeof value === 'boolean') {
      if (value) fs.rmSync(manual, { force: true })
      else if (!fs.existsSync(manual)) fs.writeFileSync(manual, '', { flag: 'wx', mode: 0o600 })
      return status()
    }
    const state = status()
    if (action !== 'install' || !state.pending || value !== state.pending || session || state.busy) {
      throw Error('Update unavailable')
    }
    installing = true
    try {
      // The updater must survive the launcher service stopping itself.
      await launch('systemd-run', ['--user', '--collect', '--wait', '--unit=finalform-update',
        '/bin/bash', path.join(dir, 'scripts/remote.sh'), 'apply', state.pending])
      return status()
    } finally { installing = false }
  }
}
module.exports = { softwareUpdates }
