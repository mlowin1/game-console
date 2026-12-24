const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const execFile = require('node:util').promisify(require('node:child_process').execFile)

// Count allocated blocks, without descending into other mounted filesystems.
async function measure(folder) {
  const { stdout } = await execFile('du', ['-skx', folder], { timeout: 30000 })
  const kb = Number(stdout.split(/\s/)[0])
  return Number.isSafeInteger(kb) && kb >= 0 ? kb * 1024 : null
}

async function scanStorage(db, home = os.homedir(), size = measure) {
  const rows = db.prepare(`
    SELECT g.id, g.title, s.id AS sourceId, s.store, i.install_path AS folder
    FROM installations i JOIN game_sources s ON s.id=i.game_source_id
    JOIN games g ON g.id=s.game_id
    WHERE i.install_state='installed' AND s.owned=1
    ORDER BY g.title, s.id
  `).all()
  const drives = new Map()
  const sizes = new Map()
  async function driveFor(folder) {
    const stat = await fs.stat(folder)
    if (!stat.isDirectory()) throw Error('Missing directory')
    if (!drives.has(stat.dev)) {
      const info = await fs.statfs(folder)
      let mount = folder
      while (path.dirname(mount) !== mount) {
        const parent = path.dirname(mount)
        if ((await fs.stat(parent)).dev !== stat.dev) break
        mount = parent
      }
      drives.set(stat.dev, { mount, total: info.blocks * info.bsize,
        used: (info.blocks - info.bfree) * info.bsize, available: info.bavail * info.bsize })
    }
    return drives.get(stat.dev).mount
  }
  const root = await fs.realpath(home)
  const primary = await driveFor(root)
  const games = []
  for (const { folder, ...row } of rows) {
    const item = { ...row, libraryId: require('./libraries.cjs').libraryId(row.store, folder), mount: null, bytes: null }
    games.push(item)
    if (!folder || !path.isAbsolute(folder)) continue
    try {
      const real = await fs.realpath(folder)
      item.mount = await driveFor(real)
      if (real === item.mount || real === root || root.startsWith(real + path.sep)) continue
      if (!sizes.has(real)) sizes.set(real, await size(real))
      item.bytes = sizes.get(real)
    } catch { /* Keep unavailable installations visible without guessing sizes. */ }
  }
  games.sort((a,b) => (b.bytes ?? -1) - (a.bytes ?? -1))
  return { primary, drives: [...drives.values()], games }
}

function createStorageReader(db) {
  let pending
  return () => {
    if (!pending) pending = scanStorage(db).finally(() => { pending = null })
    return pending
  }
}
module.exports = { scanStorage, createStorageReader }

module.exports.measureGame = async function(folder) {
  if (!folder || !path.isAbsolute(folder)) return null
  const real = await fs.realpath(folder)
  const home = await fs.realpath(os.homedir())
  if (home === real || home.startsWith(real + path.sep) || real === path.parse(real).root) return null
  const stat = await fs.stat(real)
  if (!stat.isDirectory() || (await fs.stat(path.dirname(real))).dev !== stat.dev) return null
  return measure(real)
}
