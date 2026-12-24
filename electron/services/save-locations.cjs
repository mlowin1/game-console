const fs = require('node:fs/promises')
const path = require('node:path')
const os = require('node:os')

async function names(folder) {
  try { return await fs.readdir(folder) }
  catch (error) { if (error.code === 'ENOENT') return []; throw error }
}

// Only report what the local client actually observed. A cached entry is not proof
// that subsequent edits were uploaded.
async function steamCloud(root, app, cached) {
  let handle
  try {
    handle = await fs.open(path.join(root, 'logs/cloud_log.txt'), 'r')
    const end = (await handle.stat()).size
    const buf = Buffer.alloc(Math.min(end, 512 * 1024))
    await handle.read(buf, 0, buf.length, end - buf.length)
    for (const line of buf.toString().split('\n').reverse()) {
      if (!line.includes('[AppID ' + app + ']')) continue
      const date = line.match(/^\[([0-9: -]+)\]/)?.[1]
      const state = /conflict|sync failed|failed to sync|upload failed|download failed/i.test(line) ? 'Check Steam for a conflict or error'
        : /Successfully synced|already synced|Upload complete in build list/i.test(line) ? 'Last reported sync succeeded'
        : /Starting sync/i.test(line) ? 'Sync started, completion unknown' : null
      if (state) return 'Steam Cloud · ' + state + (date ? ' · ' + date : '')
    }
  } catch { /* No local sync history. */ }
  finally { await handle?.close() }
  return cached ? 'Steam Cloud · Local cache found, sync unconfirmed' : 'Steam Cloud · Status unknown'
}

async function locate(row, { home = os.homedir(), data = process.env.XDG_DATA_HOME || path.join(home,'.local/share'),
  user = os.userInfo().username, steamRoot = () => require('./steam-service.cjs').findSteamRoot(),
  wine = process.env.WINEPREFIX || path.join(home,'.wine') } = {}) {
  const app = row.store_game_id
  const unknown = { cloud: 'Cloud sync status unavailable' }
  if (row.store === 'gog' && app === '1940274368' && row.launch_target === 'linux')
    return { ...unknown, dir: path.join(data,'Knytt Classic/Saves'), label: 'Knytt Classic · Saves' }
  if (row.store === 'steam' && /^[1-9]\d*$/.test(app)) {
    const root = steamRoot()
    if (!root) return unknown
    const steam = await fs.realpath(root)
    const accounts = []
    for (const id of await names(path.join(steam,'userdata'))) {
      if (!/^[1-9]\d*$/.test(id)) continue
      const base = path.join(steam,'userdata',id,app)
      const entries = await names(base)
      if (entries.includes('remote') || entries.includes('remotecache.vdf')) accounts.push({ id, base })
    }
    const cloud = await steamCloud(steam, app, accounts.length > 0)
    if (accounts.length > 1) return { cloud, reason: 'Multiple Steam profiles found. Use Steam to manage these saves.' }
    const account = accounts[0]?.id
    const library = path.dirname(path.dirname(row.install_path || ''))
    if (path.isAbsolute(library) && path.basename(library) === 'steamapps') {
      const prefix = path.join(library,'compatdata',app,'pfx/drive_c/users/steamuser/AppData')
      if (app === '3115220') return { cloud, account, label:'Proton · Town to City', dir:path.join(prefix,'Local/TownToCity/Saved/SaveGames') }
      if (app === '3241660') return { cloud, account, label:'Proton · R.E.P.O. saves and settings',
        dir:path.join(prefix,'LocalLow/semiwork/Repo'), include: name => /\.es3$/i.test(name) }
    }
    if (account) return { cloud, account, dir:path.join(accounts[0].base,'remote'), label:'Steam · Local remote folder' }
    return { cloud }
  }
  if (row.store === 'epic' && /^[A-Za-z0-9_-]+$/.test(app)) {
    let cloud = 'Epic Cloud · Status unknown'
    try {
      const file = path.join(home,'.config/legendary/metadata',app+'.json')
      const attrs = JSON.parse(await fs.readFile(file,'utf8')).metadata?.customAttributes
      if (attrs?.CloudSaveFolder?.value) cloud = 'Epic Cloud · Supported, sync unconfirmed'
    } catch { /* Missing optional store metadata. */ }
    const base = path.join(wine,'drive_c/users',user,'AppData')
    if (app === '19927295d6e3467887d4e830d8c85963') return { cloud, label:'Wine · Absolute Drift',
      dir:path.join(base,'LocalLow/Funselektor Labs Inc_/Absolute Drift/EOS_cloud') }
    if (app === 'ba94c39030df477180e5141aadcc8b13') return { cloud, label:'Wine · Behind the Frame',
      dir:path.join(base,'LocalLow/Silver Lining Studio/Behind the Frame'), include: name => name === 'saveData.txt' }
    if (app === 'Ovenbird') return { cloud, label:'Wine · Surviving Mars', dir:path.join(base,'Roaming/Surviving Mars/Save') }
    return { cloud }
  }
  return row.store === 'ea' ? { cloud:'Check the EA app for online progress and cloud status.' } : unknown
}
module.exports = { locate, steamCloud }
