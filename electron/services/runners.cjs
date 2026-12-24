const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { promisify } = require('node:util')
const exec = promisify(require('node:child_process').execFile)
const { parseLibraryFolders } = require('../integrations/steam/parser.cjs')

const stores = ['gog', 'ea', 'epic']

function executable(file) {
  if (!file || !path.isAbsolute(file)) return false
  try {
    fs.accessSync(file, fs.constants.X_OK)
    return fs.statSync(file).isFile()
  } catch { return false }
}

function subdirs(dir) {
  try { return fs.readdirSync(dir).sort((a,b) => b.localeCompare(a, 'en', { numeric: true })) }
  catch { return [] }
}

function version(dir) {
  try {
    const file = path.join(dir, 'version')
    const stat = fs.statSync(file)
    if (stat.isFile() && stat.size < 4096)
      return fs.readFileSync(file, 'utf8').split('\n')[0].replace(/^\d{9,}\s+/, '').trim().slice(0, 80)
  } catch {}
  return ''
}

// Never run a newly discovered custom binary just to populate the settings page.
function discover({ home = os.homedir(), env = process.env } = {}) {
  const tools = new Map()
  const roots = [path.join(home, '.local/share/Steam'), path.join(home, '.steam/steam'),
    path.join(home, '.var/app/com.valvesoftware.Steam/.local/share/Steam')]
  const steamRoot = roots.find(root => fs.existsSync(path.join(root, 'steamapps'))) ?? roots[0]
  function add(kind, file, name, origin, build = '') {
    if (!executable(file)) return
    let canonical
    try { canonical = fs.realpathSync(file) } catch { return }
    const id = kind + ':' + canonical
    if (!tools.has(id)) tools.set(id, { id, kind, file, name, origin, build, steamRoot })
    return tools.get(id)
  }
  const libraries = new Set(roots)
  for (const root of roots) {
    try {
      for (const lib of parseLibraryFolders(path.join(root, 'steamapps/libraryfolders.vdf')))
        if (path.isAbsolute(lib)) libraries.add(lib)
    } catch { /* An unreadable secondary library should not hide the others. */ }
  }
  function protonFolder(root, custom) {
    for (const name of subdirs(root)) {
      if (!custom && !/^Proton[ -]/i.test(name)) continue
      const dir = path.join(root, name)
      const binary = path.join(dir, 'proton')
      if (!executable(binary)) continue
      if (!['files/bin/wine', 'files/bin/wine64', 'dist/bin/wine', 'dist/bin/wine64']
        .some(file => executable(path.join(dir, file)))) continue
      add('proton', binary, name, custom ? 'Custom' : 'Steam', version(dir))
    }
  }
  for (const lib of libraries) protonFolder(path.join(lib, 'steamapps/common'), false)
  for (const root of roots) protonFolder(path.join(root, 'compatibilitytools.d'), true)
  const official = [...tools.values()].filter(tool => tool.origin === 'Steam')
  const proton = official.find(tool => tool.name === 'Proton - Experimental') ??
    official.find(tool => /^Proton \d/.test(tool.name)) ?? official[0]
  const dirs = (env.PATH ?? '').split(path.delimiter).filter(dir => path.isAbsolute(dir))
  const locate = name => dirs.map(dir => path.join(dir, name)).find(executable)
  const wine = locate('wine')
  const wine64 = locate('wine64')
  const system = add('wine', wine || wine64, 'System Wine', 'Linux')
  if (system && wine64) system.wine64 = wine64
  for (const [base, origin] of [['.local/share/lutris/runners/wine', 'Lutris'],
    ['.config/heroic/tools/wine', 'Heroic'], ['.local/share/bottles/runners', 'Bottles'],
    ['.local/share/finalform/runners/wine', 'Custom']]) {
    const root = path.join(home, base)
    for (const name of subdirs(root)) {
      const dir = path.join(root, name)
      const file = ['wine', 'wine64'].map(bin => path.join(dir, 'bin', bin)).find(executable)
      add('wine', file, name, origin, version(dir))
    }
  }
  const ea = add('proton', env.FINALFORM_EA_PROTON, 'Configured Proton', 'Environment') ?? proton ?? system
  const epic = add('wine', env.EPIC_WINE_BINARY, 'Configured Wine', 'Environment') ?? system
  return { tools, defaults: { ea, epic, gog: proton ?? system } }
}

function createRunners({ db, busy, eaBusy, scan = discover, readVersion = async file =>
  (await exec(file, ['--version'], { timeout: 2500, maxBuffer: 4096 })).stdout.trim().slice(0, 80) }) {
  const key = store => 'runner_' + store
  const preference = store => db.prepare('SELECT value FROM app_settings WHERE key=?').get(key(store))?.value ?? 'auto'
  let catalog = scan()
  // EA uses distinct Wine and Proton prefixes. Refreshing the inventory
  // must not redirect a live EA client to a different installation.
  let eaFamily = catalog.defaults.ea?.kind
  function refresh() {
    const next = scan()
    eaFamily ??= next.defaults.ea?.kind
    if (next.defaults.ea?.kind !== eaFamily)
      next.defaults.ea = [...next.tools.values()].find(item => item.kind === eaFamily && ['Steam','Linux'].includes(item.origin))
    catalog = next
  }
  const allowed = (store, tool) => store === 'epic' ? tool.kind === 'wine'
    : store === 'ea' ? tool.kind === (eaFamily ?? 'wine') : store === 'gog'
  function forGame(store) {
    refresh()
    return { current: resolve(store)?.name,
      available: [...catalog.tools.values()].filter(tool => allowed(store, tool))
        .map(({ id, name, origin }) => ({ id, name, origin })) }
  }
  function resolve(store, override) {
    const pinned = catalog.tools.get(override)
    const saved = pinned && allowed(store, pinned) && executable(pinned.file) ? override : preference(store)
    const choice = catalog.tools.get(saved)
    const tool = choice && allowed(store, choice) && executable(choice.file) ? choice : catalog.defaults[store]
    if (!tool || !executable(tool.file)) return null
    const file = store === 'epic' && executable(tool.wine64) ? tool.wine64 : tool.file
    return { ...tool, file }
  }
  async function request(action = 'read', store, id) {
    if (action !== 'read' && action !== 'set') throw Error('Invalid runner action')
    refresh()
    if (action === 'set') {
      const tool = catalog.tools.get(id)
      if (!stores.includes(store) || (id !== 'auto' && (!tool || !allowed(store, tool)))) throw Error('Invalid runner')
      if (busy(store) || (store === 'ea' && eaBusy())) throw Error('Runner busy')
      db.prepare('INSERT OR REPLACE INTO app_settings(key,value) VALUES (?,?)').run(key(store), id)
    }
    const snapshot = catalog
    const choices = stores.map(store => {
      const saved = preference(store)
      const current = resolve(store)
      return { store, saved, active: current?.id, recommended: snapshot.defaults[store]?.id,
        available: [...snapshot.tools.values()].filter(tool => allowed(store, tool)).map(tool => tool.id),
        busy: Boolean(busy(store) || (store === 'ea' && eaBusy())) }
    })
    const tools = [...snapshot.tools.values()].map(({ id, name, origin, kind, build, file }) =>
      ({ id, name, origin, kind, build, file }))
    const system = tools.find(tool => tool.origin === 'Linux')
    if (system && /^\/usr\/bin\/wine(64)?$/.test(system.file)) {
      try { system.build = await readVersion(system.file) } catch { /* Still show the installed binary. */ }
    }
    return { tools, choices }
  }
  return { resolve, request, forGame }
}
module.exports = { discover, createRunners }
