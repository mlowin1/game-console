const fs = require('node:fs')
const path = require('node:path')
const { crc32 } = require('node:zlib')
const { spawn } = require('node:child_process')

async function verifyGog(root, progress = () => {}) {
  const base = await fs.promises.realpath(root)
  const manifest = path.join(base, '.gogdl-linux-manifest')
  const stat = await fs.promises.lstat(manifest)
  if (!stat.isFile() || stat.size > 32 * 1024 * 1024) throw Error('Invalid manifest')
  const { files } = JSON.parse(await fs.promises.readFile(manifest, 'utf8'))
  if (!Array.isArray(files) || !files.length) throw Error('Empty manifest')
  let changed = 0, missing = 0, skipped = 0, checked = 0
  for (const item of files) {
    const name = item.file_name
    if (item.is_symlink || !name?.startsWith('data/noarch/') || !Number.isInteger(item.crc32) ||
        !Number.isSafeInteger(item.size) || item.size < 0) { skipped++; continue }
    const file = path.resolve(base, name.slice('data/noarch/'.length))
    if (!file.startsWith(base + path.sep)) throw Error('Invalid manifest entry')
    try {
      if (await fs.promises.realpath(file) !== file) { skipped++; continue }
      const info = await fs.promises.lstat(file)
      if (!info.isFile()) { skipped++; continue }
      if (info.size !== item.size) changed++
      else {
        let sum = 0
        for await (const chunk of fs.createReadStream(file, { highWaterMark: 512 * 1024,
          flags: fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW })) sum = crc32(chunk, sum)
        if (sum !== item.crc32) changed++
      }
    } catch (e) {
      if (e.code === 'ENOENT') missing++
      else { skipped++; continue }
    }
    checked++
    progress(checked + skipped, files.length)
  }
  return { checked, changed, missing, skipped }
}

function epicResult(text) {
  const failed = /Verification failed, (\d+) file\(s\) corrupted, (\d+) file\(s\) are missing/.exec(text)
  if (failed) return { changed: Number(failed[1]), missing: Number(failed[2]) }
  if (/Verification finished successfully\./.test(text)) return { changed: 0, missing: 0 }
  throw Error('Incomplete Epic verification')
}

async function epicFiles(source, repair, progress) {
  const client = require('../integrations/epic/legendary.cjs')
  const app = source.store_game_id
  if (!/^[a-z0-9][a-z0-9_.-]*$/i.test(app) ||
      !(await client.listInstalledGames(true)).some(row => row.appId === app && row.installPath === source.install_path))
    throw Error('Installation changed')
  function run(args) {
    return new Promise((resolve, reject) => {
      const child = spawn(client.getCommand(), args, { stdio: ['ignore','pipe','pipe'] })
      let text = ''
      const collect = chunk => {
        text = (text + chunk).slice(-8192)
        const match = /Verification progress: (\d+)\/(\d+)/.exec(chunk.toString())
        if (match) progress(Number(match[1]), Number(match[2]))
      }
      child.stdout.on('data', collect)
      child.stderr.on('data', collect)
      child.once('error', reject)
      child.once('close', code => code === 0 ? resolve(text) : reject(Error('Legendary failed')))
    })
  }
  if (repair) await run(['--yes','repair',app])
  return epicResult(await run(['verify',app]))
}

function createRecovery({ db, busy, steam, ea, settings, gogGame, epic = epicFiles }) {
  const get = db.prepare(`SELECT s.id,s.store_game_id,s.game_id,i.launch_method AS method,i.install_path,i.launch_target
    FROM game_sources s JOIN installations i ON s.id=i.game_source_id
    WHERE s.id=? AND s.owned=1 AND i.install_state='installed' ORDER BY i.id LIMIT 1`)
  const last = db.prepare('SELECT status FROM game_sessions WHERE source_id=? ORDER BY id DESC LIMIT 1')
  const reports = new Map()
  let active = null
  async function diagnose(row) {
    const notes = []
    const folder = row.install_path
    const exists = folder && path.isAbsolute(folder) && fs.statSync(folder, { throwIfNoEntry: false })?.isDirectory()
    if (!exists) notes.push('Game folder unavailable. Reconnect the drive and refresh the library.')
    if (!row.launch_target) notes.push('Missing launch target. Refresh the store library.')
    if (row.method === 'native' && !fs.existsSync(row.launch_target))
      notes.push('The native executable is missing. Restore it from its installer.')
    if (row.method === 'ea' && exists) {
      const exe = row.launch_target?.split('|')[1]
      if (exe && !fs.existsSync(path.join(folder, exe))) notes.push('Game executable missing. Use Repair in the EA app.')
    }
    if (row.method === 'epic' && exists) {
      try {
        const games = await require('../integrations/epic/legendary.cjs').listInstalledGames(true)
        const game = games.find(g => g.appId === row.store_game_id && g.installPath === folder)
        if (!game) notes.push('Legendary lists a different installation. Sync Epic before checking files.')
        else if (game.executable && !fs.existsSync(path.join(folder, game.executable.replaceAll('\\', '/'))))
          notes.push('Epic executable missing. Verify files and repair this edition.')
      } catch { notes.push('Cannot read the Epic installation list. Check Legendary in Services.') }
    }
    if (row.method === 'gog' && exists) {
      const game = gogGame(row)
      if (!game?.task || !fs.existsSync(path.join(folder, game.task.path)))
        notes.push('GOG launch information or executable missing. Check the installation.')
    }
    if (row.method !== 'ea') {
      const { tools, values } = settings.request(row.id)
      if (tools && !tools.current && !tools.available.length) notes.push('No compatible runner found. Check Proton & Wine in Settings.')
      if (tools && values.runner && !tools.available.some(t => t.id === values.runner))
        notes.push('Selected runner unavailable. Choose an installed version or return to the store default.')
    }
    if (last.get(row.id)?.status === 'failed') notes.push(row.method === 'ea'
      ? 'Last launch failed. Check EA sign-in and pending updates.'
      : 'Last launch failed. Try store defaults once, then verify files if it still fails.')
    if (!notes.length) notes.push('No obvious launch problem found. Run a file check to look for missing or modified files.')
    return notes.join(' ')
  }

  async function request(id, action) {
    if (!Number.isSafeInteger(id)) throw Error('Invalid edition')
    const row = get.get(id)
    if (!row) throw Error('Installation unavailable')
    const key = JSON.stringify(row)
    if (action === 'status') return reports.get(key) || null
    if (active !== null || busy()) throw Error('Game services busy')
    if (action === 'diagnose') return { message: await diagnose(row) }
    if (action === 'reset' && row.method !== 'ea') {
      db.transaction(() => {
        for (const table of ['game_settings','game_monitor','game_performance'])
          db.prepare('DELETE FROM ' + table + ' WHERE source_id=?').run(id)
      })()
      return { message: 'FinalForm overrides cleared for this edition. Store settings and saves are unchanged.' }
    }
    const repair = action === 'repair' && row.method === 'epic' && reports.get(key)?.repairable
    if (action !== 'verify' && !repair) throw Error('Invalid recovery action')
    active = id
    const progress = (n,total) => reports.set(key,{ working:true, message: 'Checking files · ' + n + ' / ' + total })
    reports.set(key, { working:true, message: repair ? 'Repairing Epic files…' : 'Checking installation…' })
    try {
      let message, repairable = false
      if (row.method === 'steam') {
        const result = await steam(row.store_game_id)
        message = result?.success ? 'Verification requested. Check Steam Downloads for progress and results.' : 'Could not open Steam. Check Services.'
      } else if (row.method === 'ea') {
        const result = await ea()
        message = result?.success ? 'In the EA app, select Library → Manage → Repair for this game.' : 'Could not open the EA app. Check Services.'
      } else if (row.method === 'epic' || (row.method === 'gog' && row.launch_target === 'linux')) {
        const result = row.method === 'epic' ? await epic(row, repair, progress) : await verifyGog(row.install_path, progress)
        const { missing, changed, skipped = 0, checked } = result
        repairable = row.method === 'epic' && changed + missing > 0
        message = (checked == null ? 'Epic verification' : checked + ' files checked') +
          ' · ' + missing + ' missing · ' + changed + ' modified' + (skipped ? ' · ' + skipped + ' unchecked' : '')
        if (missing + changed && !repairable) message += '. Back up saves and mods before restoring files from GOG.'
      } else message = 'Full file checks are unavailable for this edition. Use the original installer to restore missing files.'
      reports.set(key, { message, repairable })
    } catch {
      reports.set(key, { message: 'Check incomplete. Confirm the game drive and store installation are available, then retry.' })
    } finally { active = null }
    return reports.get(key)
  }
  return { request, busy: () => active !== null }
}
module.exports = { createRecovery, verifyGog, epicResult }
