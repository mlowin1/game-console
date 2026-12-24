const fs = require('node:fs/promises')
const path = require('node:path')
const { createHash, randomUUID } = require('node:crypto')
const { createReadStream, constants } = require('node:fs')
const { locate } = require('./save-locations.cjs')

const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/
const hash = value => createHash('sha256').update(value).digest('hex')
const mkdir = dir => fs.mkdir(dir, { recursive:true, mode:0o700 })
const unsafe = () => { throw Error('Unsafe save location') }

async function stat(file) {
  try { return await fs.lstat(file) } catch (e) { if (e.code !== 'ENOENT') throw e }
}

// Check existing ancestors too, including when a save directory has been removed.
async function safe(dir) {
  if (!path.isAbsolute(dir)) unsafe()
  while (dir !== path.dirname(dir)) {
    if (await stat(dir)) {
      if (await fs.realpath(dir) !== dir) unsafe()
      return
    }
    dir = path.dirname(dir)
  }
}

async function digest(file) {
  const sum = createHash('sha256')
  for await (const data of createReadStream(file, { flags:constants.O_RDONLY | constants.O_NOFOLLOW })) sum.update(data)
  return sum.digest('hex')
}

async function scan(root, include, verify = false) {
  await safe(root)
  const files = []
  let bytes = 0, latest = 0, entries = 0
  async function walk(relative, depth) {
    if (depth > 24) unsafe()
    for (const name of (await fs.readdir(path.join(root,relative))).sort()) {
      if (++entries > 20000) unsafe()
      const key = path.join(relative,name)
      const file = path.join(root,key)
      const info = await fs.lstat(file)
      if (info.isSymbolicLink()) unsafe()
      if (info.isDirectory()) { await walk(key,depth+1); continue }
      if (!info.isFile() || info.nlink !== 1) unsafe()
      if (name === 'steam_autocloud.vdf' || (include && !include(key))) continue
      bytes += info.size
      if (bytes > 2 * 1024 ** 3) throw Error('Save size limit')
      latest = Math.max(latest,info.mtimeMs)
      files.push({ key, size:info.size, stamp:info.mtimeMs, ...(verify && { digest:await digest(file) }) })
    }
  }
  if (await stat(root)) await walk('',0)
  return { files, bytes, latest }
}

const fingerprint = files => hash(JSON.stringify(files.map(({key,size,digest}) => [key,size,digest])))

async function copyFiles(from, to, files) {
  for (const {key} of files) {
    const target = path.join(to,key)
    await mkdir(path.dirname(target))
    await fs.copyFile(path.join(from,key), target, constants.COPYFILE_EXCL)
    await fs.chmod(target,0o600)
  }
}

async function snapshot(location, base, before, safety) {
  if (!before.files.length) throw Error('No saves')
  await safe(base)
  await mkdir(base)
  const id = randomUUID()
  const temp = path.join(base,'.partial-'+id)
  const data = path.join(temp,'files')
  await fs.mkdir(temp,{mode:0o700})
  try {
    await copyFiles(location.dir,data,before.files)
    const copy = await scan(data, location.include, true)
    const current = await scan(location.dir, location.include, true)
    if (JSON.stringify(current.files) !== JSON.stringify(before.files) || fingerprint(copy.files) !== fingerprint(before.files))
      throw Error('Save changed during backup')
    const meta = { id, created:Date.now(), count:copy.files.length, bytes:copy.bytes, safety,
      checksum:fingerprint(copy.files) }
    await fs.writeFile(path.join(temp,'info.json'), JSON.stringify(meta), { mode:0o600 })
    await fs.rename(temp,path.join(base,id))
    return meta
  } finally { await fs.rm(temp,{recursive:true,force:true}) }
}

async function history(base) {
  await safe(base)
  if (!await stat(base)) return []
  const result = []
  for (const id of await fs.readdir(base)) {
    if (!uuid.test(id)) continue
    const file = path.join(base,id,'info.json')
    await safe(file)
    const info = await stat(file)
    if (!info?.isFile() || info.size > 4096) continue
    try {
      const record = JSON.parse(await fs.readFile(file,'utf8'))
      if (record.id === id && Number.isSafeInteger(record.created) && Number.isSafeInteger(record.count) &&
          Number.isSafeInteger(record.bytes) && typeof record.checksum === 'string') result.push(record)
    } catch { /* Incomplete metadata is never used to restore. */ }
  }
  return result.sort((a,b) => b.created-a.created)
}

// Stage and verify all replacements before touching live files. Only paths
// discovered by walking the snapshot are used. Preserve other slots and settings.
async function restore(location, base, before, record) {
  const root = location.dir
  const data = path.join(base,record.id,'files')
  const saved = await scan(data,location.include,true)
  if (!saved.files.length || fingerprint(saved.files) !== record.checksum) throw Error('Backup integrity check failed')
  const safety = before.files.length ? await snapshot(location,base,before,true) : null
  await safe(root)
  await mkdir(path.dirname(root))
  const stage = await fs.mkdtemp(path.join(path.dirname(root),'.finalform-restore-'))
  const committed = []
  try {
    await copyFiles(data,stage,saved.files)
    if (fingerprint((await scan(stage,location.include,true)).files) !== record.checksum) throw Error('Backup changed')
    if (JSON.stringify((await scan(root,location.include,true)).files) !== JSON.stringify(before.files))
      throw Error('Saves changed during restore')
    const prior = new Set(before.files.map(file => file.key))
    for (const {key} of saved.files) {
      const target = path.join(root,key)
      await safe(target)
      await mkdir(path.dirname(target))
      if (Boolean(await stat(target)) !== prior.has(key)) throw Error('Save target changed')
      await fs.rename(path.join(stage,key),target)
      committed.push({key,target,existed:prior.has(key)})
    }
  } catch (error) {
    for (const {key,target,existed} of committed.reverse()) {
      if (!existed) await fs.unlink(target)
      else {
        const tmp = path.join(stage,key)
        await fs.copyFile(path.join(base,safety.id,'files',key),tmp,constants.COPYFILE_EXCL)
        await fs.rename(tmp,target)
      }
    }
    throw error
  } finally { await fs.rm(stage,{recursive:true,force:true}) }
  return Boolean(safety)
}

function createSaves({ db, archive, busy, resolve = locate }) {
  const source = db.prepare(`SELECT s.store,s.store_game_id,i.install_path,i.launch_target
    FROM game_sources s JOIN installations i ON i.game_source_id=s.id
    WHERE s.id=? AND s.owned=1 AND i.install_state='installed' ORDER BY i.id LIMIT 1`)
  let active = false
  async function request(id, action, backup) {
    if (!Number.isSafeInteger(id) || !['read','backup','restore'].includes(action)) throw Error('Invalid save request')
    const row = source.get(id)
    if (!row) throw Error('Unavailable edition')
    const write = action !== 'read'
    if (write && (active || busy())) throw Error('Game services busy')
    if (write) active = true
    try {
      const location = await resolve(row)
      if (!location.dir) {
        if (write) throw Error('No save location')
        return { cloud:location.cloud, message:location.reason || 'No supported local save folder identified.', backups:[] }
      }
      const base = path.join(archive,hash(JSON.stringify([row.store,row.store_game_id,location.account ?? ''])))
      let current = await scan(location.dir,location.include,write)
      let message
      if (action === 'backup') {
        await snapshot(location,base,current,false)
        message = 'Backup created and verified.'
      } else if (action === 'restore') {
        const record = (await history(base)).find(entry => entry.id === backup)
        if (!record) throw Error('Unknown backup')
        const copied = await restore(location,base,current,record)
        message = copied ? 'Restored. Previous files are in a safety backup.' : 'Restored to the empty save folder.'
        current = await scan(location.dir,location.include)
      }
      return { cloud:location.cloud, label:location.label, count:current.files.length, bytes:current.bytes,
        latest:current.latest, message, backups:(await history(base)).map(({id,created,bytes,count,safety}) =>
          ({id,created,bytes,count,safety})) }
    } finally { if (write) active = false }
  }
  return { request, busy:()=>active }
}
module.exports = { createSaves }
