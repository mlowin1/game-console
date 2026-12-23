const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const exec = require('node:util').promisify(require('node:child_process').execFile)
const io = fs.promises
const home = os.homedir()
let database
const native = require('./native-storage.cjs')
const eaStorage = require('./ea-storage.cjs')

function locations() {
  const list = [
    { id: 'home', label: 'Home · Games', root: path.join(home, 'Games') },
    { id: 'local', label: 'Home · FinalForm', root: path.join(home, 'Games', 'FinalForm') },
  ]
  if (process.platform !== 'linux') return list
  for (const line of fs.readFileSync('/proc/self/mountinfo', 'utf8').split('\n')) {
    const fields = line.split(' ')
    if (!/^\/(mnt|media|run\/media)\//.test(fields[4]) || !fields[5].startsWith('rw,') ||
        fields[5].includes('noexec') || !/ - (ext4|btrfs|xfs|ext3|f2fs) /.test(line)) continue
    const mount = fields[4].replace(/\\([0-7]{3})/g, (_, n) => String.fromCharCode(parseInt(n, 8)))
    const root = path.join(mount, 'FinalForm')
    try {
      fs.accessSync(fs.existsSync(root) ? root : mount, fs.constants.W_OK | fs.constants.X_OK)
      list.push({ id: mount, label: mount, root })
    } catch { /* inaccessible drive */ }
  }
  return list
}

function folder(location, store) {
  if (location.id === 'home') return store === 'gog'
    ? process.env.FINALFORM_GOG_GAMES || path.join(location.root, 'GOG') : location.root
  return path.join(location.root, store === 'gog' ? 'GOG' : 'Epic')
}

function defaultId(db = database) {
  return db?.prepare("SELECT value FROM app_settings WHERE key='install_library'").get()?.value || 'home'
}

function installFolder(store) {
  const location = locations().find(l => l.id === defaultId())
  if (!location) throw Error('Connect the selected drive or change the default library in Storage.')
  const root = folder(location, store)
  fs.mkdirSync(root, { recursive: true })
  if (fs.realpathSync(root) !== root) throw Error('Choose a library without symbolic links.')
  return root
}

function gogRoots() {
  return locations().map(l => folder(l, 'gog'))
}

async function vacant(target) {
  try { await io.lstat(target) } catch (error) {
    if (error.code === 'ENOENT') return
    throw error
  }
  throw Error('A folder with this name already exists at the destination.')
}

async function transfer(source, root, commit, busy = () => false, publish = null) {
  const destination = path.join(root, path.basename(source))
  if (source === destination || destination.startsWith(source + path.sep)) throw Error('Choose another library.')
  if (await io.realpath(source) !== source || !(await io.stat(source)).isDirectory()) throw Error('Invalid source folder.')
  const nestedMount = () => process.platform === 'linux' && fs.readFileSync('/proc/self/mountinfo', 'utf8').split('\n').some(line => {
    const mount = (line.split(' ')[4] || '').replace(/\\([0-7]{3})/g, (_, n) => String.fromCharCode(parseInt(n, 8)))
    return mount === source || mount.startsWith(source + '/')
  })
  if (nestedMount()) throw Error('This folder contains a mounted filesystem.')
  const original = await io.stat(source)
  await io.mkdir(root, { recursive: true })
  if (await io.realpath(root) !== root) throw Error('Choose a library without symbolic links.')
  await vacant(destination)
  const { stdout } = await exec('du', ['-sk', source])
  const space = await io.statfs(root)
  if (Number(stdout.split(/\s/)[0]) * 1024 > space.bavail * space.bsize) throw Error('Not enough available space.')
  const stage = await io.mkdtemp(path.join(root, '.ff-move-'))
  try {
    await exec('rsync', ['-aH', '--', source + '/', stage + '/'])
    const verify = await exec('rsync', ['-aHcni', '--delete', '--', source + '/', stage + '/'])
    if (verify.stdout || busy()) throw Error('Game files changed or are in use. Try again later.')
    await vacant(destination)
    await exec('mv', ['-nT', '--', stage, destination])
    await vacant(stage)
    await exec('sync', ['-f', destination])
    await commit(destination)
    // Never discard a source that changed while the provider was being updated.
    const final = await exec('rsync', ['-aHcni', '--delete', '--', source + '/', destination + '/'])
    if (final.stdout || busy()) throw Error('The original changed. Both copies were kept.')
    const current = await io.lstat(source)
    if (current.dev !== original.dev || current.ino !== original.ino || nestedMount()) throw Error('Original folder changed. Both copies were kept.')
    const retired = publish ? publish(destination) : source
    await io.rm(retired, { recursive: true })
    if (retired !== source) await io.rmdir(path.dirname(retired))
    return destination
  } finally {
    await io.rm(stage, { recursive: true, force: true }).catch(() => {})
  }
}

function createLibraries(db, epic, gog, busy) {
  database = db
  let moving = false
  async function selectStore(store, id) {
    if (moving || busy()) throw Error('Finish active transfers first.')
    if (store === 'steam' && typeof id === 'string' && id.startsWith('add:')) {
      const location = locations().find(l => l.id.startsWith('/') && 'add:' + l.id === id)
      if (!location) throw Error('Drive offline')
      moving = true
      try { id = await native.register(location) }
      finally { moving = false }
    }
    if (store === 'steam' && (id === 'auto' || native.volumes().some(v => v.id === id))) {
      db.prepare("INSERT OR REPLACE INTO app_settings(key,value) VALUES('steam_library',?)").run(id)
    } else if (store === 'ea') {
      const list = locations()
      const location = list.find(l => l.id === id)
      if (!location || eaStorage.running()) throw Error('Exit EA and reconnect the drive.')
      eaStorage.redirect(location, list)
    } else throw Error('Library unavailable')
    return describe()
  }
  const describe = () => ({ steamLocations: native.volumes(), steamDefault: native.steamDefault(db),
    eaDefault: eaStorage.current(locations()), locations: locations().map(({ id, label }) => ({ id, label })), defaultId: defaultId(db) })
  function select(id) {
    if (!locations().some(l => l.id === id)) throw Error('Drive unavailable')
    db.prepare("INSERT OR REPLACE INTO app_settings(key,value) VALUES('install_library',?)").run(id)
    return describe()
  }
  async function move(sourceId, id) {
    if (moving || busy()) return { success: false, error: 'Close games and finish downloads first.' }
    moving = true
    try {
      const row = db.prepare(`SELECT s.store, s.store_game_id AS app, i.install_path AS source
        FROM game_sources s JOIN installations i ON s.id=i.game_source_id
        WHERE s.id=? AND s.owned=1 AND i.install_state='installed' AND s.store IN ('epic','gog','steam','ea')`).get(sourceId)
      if (row?.store === 'steam') return await native.moveSteam(db, sourceId, row, id)
      const list = locations()
      const location = list.find(l => l.id === id)
      if (row?.store === 'ea' && location) return await eaStorage.move(row, location, list, transfer, busy)
      if (!row?.source || !location || !list.some(l => folder(l,row.store) === path.dirname(row.source))) {
        throw Error('Choose an available library and a managed game folder.')
      }
      const { source, store, app } = row
      const root = folder(location, store)
      const conflicting = db.prepare("SELECT install_path AS p FROM installations WHERE game_source_id<>? AND install_state='installed'").all(sourceId)
      if (conflicting.some(({p}) => p && (p === source || p.startsWith(source + '/') || source.startsWith(p + '/')))) {
        throw Error('Shared game folders cannot be moved.')
      }
      const registered = store === 'epic'
        ? (await epic.listInstalledGames(true)).some(g => g.appId === app && g.installPath === source)
        : gog.scanInstalledGames().some(g => g.id === app && g.installPath === source)
      if (store === 'gog' && !gog.scanInstalledGames(root).every(g => g.id !== app)) throw Error('Game already present at destination.')
      if (!registered || busy()) throw Error('Refresh the library and close the game before moving.')
      await transfer(source, root, async destination => {
        if (store === 'epic') await epic.relocate(app, destination)
        const changed = db.prepare("UPDATE installations SET install_path=? WHERE game_source_id=? AND install_path=? AND install_state='installed'").run(destination, sourceId, source)
        if (!changed.changes) throw Error('Library changed during the move. Both copies were kept.')
      }, busy)
      return { success: true }
    } catch (error) {
      return { success: false, error: error.code ? 'Move interrupted. Check free space, permissions and rsync.' : error.message }
    } finally { moving = false }
  }
  return { describe, select, selectStore, move, moving: () => moving }
}
function libraryId(store, source) {
  if (!source) return
  if (store === 'steam') return native.steamSource(source, native.volumes())?.id
  if (store === 'ea') return eaStorage.sourceId(source, locations())
  if (!['epic','gog'].includes(store)) return
  return locations().find(l => folder(l, store) === path.dirname(source))?.id
}
module.exports = { libraryId, createLibraries, installFolder, gogRoots, transfer }
