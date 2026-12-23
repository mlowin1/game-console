const fs = require('node:fs')
const path = require('node:path')
const ea = require('../integrations/ea/ea-app.cjs')
const library = () => path.join(ea.getPrefixPath(), 'drive_c/Program Files/EA Games')
const base = location => path.join(location.root, 'EA')
const offline = 'Reconnect the EA drive before changing storage.'

function disconnected(source, root = library()) {
  for (const file of [root, source]) {
    if (!file) continue
    try { if (fs.lstatSync(file).isSymbolicLink() && !fs.existsSync(file)) return true }
    catch { /* a normal missing directory can be an uninstall */ }
  }
  return false
}

function running() {
  if (process.platform !== 'linux') return false
  return fs.readdirSync('/proc').some(pid => {
    if (!/^\d+$/.test(pid)) return false
    try {
      return /^(EADesktop|EALauncher|EALaunchHelper|EAUpdater)/i.test(fs.readFileSync('/proc/' + pid + '/comm','utf8'))
    } catch { return false }
  })
}

function owner(real, list, root) {
  if (real === root || real.startsWith(root + '.ff-original-')) return 'home'
  return list.find(l => path.dirname(real) === base(l) &&
    /^(active-[a-zA-Z0-9]+|copies)$/.test(path.basename(real)))?.id
}

function current(list, root = library()) {
  try { return owner(fs.realpathSync(root), list, root) || 'offline' }
  catch {
    try { fs.lstatSync(root); return 'offline' } catch { return 'home' }
  }
}

function sourceId(source, list, root = library()) {
  if (!source || path.dirname(source) !== root) return
  try {
    const real = fs.realpathSync(source)
    if (path.basename(real) === path.basename(source)) return owner(path.dirname(real), list, root)
  } catch { return }
}

// Keep EA's Windows path unchanged. A fresh directory receives new downloads.
// Existing game directories stay on their drives, reached through absolute links.
function redirect(location, list, root = library()) {
  if (current(list, root) === location.id) return
  if (current(list, root) === 'offline') throw Error(offline)
  if (!fs.existsSync(path.dirname(root))) throw Error('Set up EA first.')
  fs.mkdirSync(root, { recursive: true })
  const previous = fs.realpathSync(root)
  const original = previous === root
  const parent = base(location)
  fs.mkdirSync(parent, { recursive: true })
  if (fs.realpathSync(parent) !== parent) throw Error('Invalid EA destination.')
  const next = fs.mkdtempSync(path.join(parent, 'active-'))
  const backup = root + '.ff-original-' + path.basename(next)
  const staged = backup + '.link'
  for (const name of fs.readdirSync(root)) {
    const file = path.join(root, name)
    if (!sourceId(file, list, root) || !fs.statSync(file).isDirectory()) throw Error(offline)
    const target = original && !fs.lstatSync(file).isSymbolicLink() ? path.join(backup, name) : fs.realpathSync(file)
    fs.symlinkSync(target, path.join(next, name))
  }
  fs.symlinkSync(next, staged)
  if (original) {
    if (fs.existsSync(backup)) throw Error('EA backup path already exists.')
    fs.renameSync(root, backup)
  }
  try { fs.renameSync(staged, root) }
  catch (error) {
    if (original) fs.renameSync(backup, root)
    throw error
  }
}

// Called only after transfer's second comparison. Preserve the source until
// the Windows-facing path resolves to the verified destination.
function switchGame(logical, source, destination) {
  if (fs.realpathSync(logical) !== source || fs.realpathSync(destination) !== destination) throw Error(offline)
  const native = !fs.lstatSync(logical).isSymbolicLink()
  const scratch = fs.mkdtempSync(path.join(path.dirname(source), '.ff-switch-'))
  const old = path.join(scratch, 'original')
  const link = logical + '.ff-' + path.basename(scratch)
  fs.symlinkSync(destination, link)
  if (native) fs.renameSync(source, old)
  try { fs.renameSync(link, logical) }
  catch (error) {
    if (native) fs.renameSync(old, source)
    throw error
  }
  if (fs.realpathSync(logical) !== destination) throw Error('EA location changed. Both copies retained.')
  if (!native) fs.rmdirSync(scratch)
  return native ? old : source
}

async function move(row, location, list, transfer, busy) {
  const id = sourceId(row.source, list)
  if (!id || id === location.id || !ea.scanInstalledGames().some(g => g.installPath === row.source)) throw Error('Refresh the EA installation.')
  if (running()) throw Error('Exit EA before moving games.')
  const original = fs.realpathSync(row.source)
  await transfer(original, path.join(base(location), 'copies'), async () => {}, () => busy() || running(),
    destination => switchGame(row.source, original, destination))
  return { success: true }
}
module.exports = { disconnected, current, sourceId, redirect, move, running, switchGame }
