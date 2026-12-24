const { promisify } = require('node:util')
const exec = promisify(require('node:child_process').execFile)
const languages = ['english','french','german','spanish','italian','brazilian','polish','japanese','koreana','schinese','russian']
const locale = db => db.prepare("SELECT value FROM app_settings WHERE key='description_language'").get()?.value || 'english'
function setLocale(db, language) {
  if (!languages.includes(language)) throw Error('Unsupported language')
  db.prepare("INSERT OR REPLACE INTO app_settings VALUES('description_language',?)").run(language)
}
const pending = new Map()
async function json(url) {
  const response = await fetch(url,{ signal:AbortSignal.timeout(7000), headers:{'User-Agent':'FinalForm/1.0'} })
  if (!response.ok) throw Error('HTTP '+response.status)
  return response.json()
}
const normalize = s => String(s).replace(/[®™©]/g,'').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim()
async function matchingSteam(title) {
  const data = await json('https://store.steampowered.com/api/storesearch/?l=en&cc=US&term='+encodeURIComponent(title))
  const matches = data.items?.filter(item => item.type === 'app' && normalize(item.name) === normalize(title))
  if (matches?.length === 1) return String(matches[0].id)
}
async function steam(id, language = 'english') {
  if (!/^[1-9]\d*$/.test(id)) return null
  const data = await json('https://store.steampowered.com/api/appdetails?appids='+id+'&cc=US&l='+language)
  return data[id]?.data
}
function decode(text) {
  return text?.replace(/<[^>]*>/g,' ').replace(/&amp;/g,'&').replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/\s+/g,' ').trim()
}
function storage(data) {
  for (const requirements of [data?.linux_requirements,data?.pc_requirements]) {
    const found = decode(requirements?.minimum)?.match(/\b(?:Storage|Hard (?:Disk|Drive)(?: Space)?|HDD)\s*:?\s*([\d.,]+)\s*(MB|GB|TB)\b/i)
    if (found) return found[1]+' '+found[2]
  }
}
function depotSizes(depots,language) {
  const entries = Object.entries(depots || {}).filter(([id,d]) => /^\d+$/.test(id) && !d.dlcappid && !d.depotfromapp && !d.sharedinstall && !d.optional).map(([,d]) => d)
  const os = entries.some(d => d.config?.oslist?.split(',').includes('linux')) ? 'linux' : 'windows'
  const platform = entries.filter(d => (!d.config?.oslist || d.config.oslist.split(',').includes(os)) && d.config?.osarch !== '32')
  const lang = platform.some(d => d.config?.language === language) ? language : 'english'
  const chosen = platform.filter(d => !d.config?.language || d.config.language === lang)
  const result = {}
  if (!chosen.some(d => !d.config?.language)) return result
  for (const key of ['download','size']) {
    const bytes = chosen.map(d => Number(d.manifests?.public?.[key]))
    if (bytes.every(n => Number.isSafeInteger(n) && n > 0)) result[key] = bytes.reduce((a,b) => a+b,0)
  }
  return result
}
async function info(id) {
  if (!/^\d+$/.test(id)) return
  return (await json('https://api.steamcmd.net/v1/info/'+id)).data?.[id]
}
async function portrait(id, record) {
  const art = record?.common?.library_assets_full?.library_capsule
  for (const file of [art?.image2x?.english, art?.image?.english,'library_600x900_2x.jpg','library_600x900.jpg']) {
    if (!/^([a-f0-9]+\/)?library_(capsule|600x900)(_2x)?\.(jpg|png|webp)$/.test(file)) continue
    const url = 'https://shared.steamstatic.com/store_item_assets/steam/apps/'+id+'/'+file
    if (await require('./steam-metadata-service.cjs').imageExists(url)) return url
  }
}
async function fixArtwork(db,changed,store=null) {
  const bad = db.prepare(`SELECT g.id,g.title,g.cover_image,s.store,s.store_game_id app
    FROM games g JOIN game_sources s ON g.id=s.game_id
    WHERE s.owned=1 AND (? IS NULL OR s.store=?) AND (g.cover_image IS NULL OR g.cover_image LIKE '%/header%')
    ORDER BY g.cover_image IS NULL, s.store='steam' DESC`).all(store,store)
  const grid = require('./steamgriddb-service.cjs')
  for (const row of bad) {
    try {
      let image, provider
      if (row.store==='gog') {
        const products=await json('https://catalog.gog.com/v1/catalog?query=like:'+encodeURIComponent(row.title)+'&countryCode=US&currencyCode=USD&locale=en-US').catch(()=>null)
        const cover=products?.products?.find(item=>String(item.id)===row.app)?.coverVertical
        if (/^https:\/\/images\.gog-statics\.com\/[a-z0-9]+\.(png|jpg)$/i.test(cover)) {
          image=cover
          provider='gog'
        }
      }
      if (!image) {
        const app=row.store==='steam' ? row.app : await matchingSteam(row.title).catch(()=>null)
        if (app && /^\d+$/.test(app)) {
          const canonical = String((await steam(app).catch(()=>null))?.steam_appid || app)
          if (/^\d+$/.test(canonical)) {
            image=await portrait(canonical,await info(canonical).catch(()=>null))
            provider='steam'
          }
        }
        if (!image && process.env.STEAMGRIDDB_API_KEY) {
          const result=app ? await grid.getSteamGridArtwork(app) : await grid.getSteamGridArtworkByName(row.title)
          if (result && (app || normalize(result.name)===normalize(row.title))) {
            image=result.coverImage
            provider='steamgriddb'
          }
        }
      }
      if (image && db.prepare('UPDATE games SET cover_image=?,cover_source=? WHERE id=? AND cover_image IS ?')
        .run(image,provider,row.id,row.cover_image).changes) changed()
    } catch { /* Keep cached art offline. */ }
    await new Promise(resolve => setTimeout(resolve,400))
  }
}
async function epicSizes(app) {
  if (!/^[\w][\w.-]*$/.test(app)) return {}
  const cli = require('../integrations/epic/legendary.cjs').getCommand()
  const {stdout} = await exec(cli,['info',app,'--json'],{timeout:18000,maxBuffer:4*1024*1024})
  const manifest = JSON.parse(stdout).manifest
  return { download:manifest?.download_size, size:manifest?.disk_size }
}
async function details(db,row,language) {
  const cached = db.prepare('SELECT * FROM game_facts WHERE source_id=? AND language=?').get(row.source_id,language)
  if (cached && Date.now()-cached.checked < 86400000) return JSON.parse(cached.payload)
  const app = row.store_game_id
  const native = row.store === 'steam'
  const id = native ? app : await matchingSteam(row.title).catch(()=>null)
  const [data,record,other] = await Promise.all([
    id ? steam(id,language).catch(()=>null) : null,
    native ? info(app).catch(()=>null) : null,
    row.store === 'epic' ? epicSizes(app).catch(()=>null)
      : row.store === 'gog' && /^\d+$/.test(app) ? json('https://api.gog.com/products/'+app+'?expand=downloads,description&locale=en-US').catch(()=>null) : null,
  ])
  const previous = cached ? JSON.parse(cached.payload) : {}
  const result = { ...previous }
  const text = decode(data?.short_description) || (language === 'english' && decode(other?.description?.lead))
  if (text) {
    result.description = text
    if (language==='english' && native)
      db.prepare('UPDATE games SET description=? WHERE id=(SELECT game_id FROM game_sources WHERE id=? AND owned=1)').run(text,row.source_id)
  }
  if (record) Object.assign(result,depotSizes(record.depots,language))
  if (native && language === 'english' && storage(data)) result.required = storage(data)
  if (row.store === 'epic' && other?.download) Object.assign(result,other)
  if (row.store === 'gog') {
    const installers = other?.downloads?.installers?.filter(item=>item.language==='en') || []
    const file = installers.find(item=>item.os===(row.launch_target || 'linux')) || installers.find(item=>item.os==='windows')
    if (file?.total_size) { result.download=file.total_size; result.installer=file.os }
  }
  if (text || result.download || result.required) db.prepare('INSERT OR REPLACE INTO game_facts VALUES(?,?,?,?)').run(row.source_id,language,JSON.stringify(result),Date.now())
  return result
}
async function gameInfo(db,sourceId) {
  const row = db.prepare(`SELECT s.id source_id,s.store,s.store_game_id,g.title,i.install_path,i.install_state,i.launch_target
    FROM game_sources s JOIN games g ON g.id=s.game_id LEFT JOIN installations i ON i.game_source_id=s.id
    WHERE s.id=? AND s.owned=1`).get(sourceId)
  if (!row) throw Error('Unknown edition')
  const language = locale(db)
  const key = sourceId+'-'+language+'-'+row.install_state
  if (!pending.has(key)) pending.set(key,Promise.all([
    details(db,row,language).catch(()=>({})),
    row.install_state==='installed' ? require('./storage.cjs').measureGame(row.install_path).catch(()=>null) : null,
  ]).then(([facts,installed])=>({...facts,installed})).finally(()=>pending.delete(key)))
  return pending.get(key)
}
module.exports={gameInfo,locale,setLocale,fixArtwork,storage,depotSizes,steam,normalize,json,matchingSteam}
