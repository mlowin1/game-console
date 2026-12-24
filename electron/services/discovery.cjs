const {json,normalize,steam,matchingSteam,storage} = require('./game-info.cjs')
const root = 'https://www.cheapshark.com/api/1.0/'
const money = n => Number.isFinite(n) && n >= 0 && n < 1e6
const steamUrl = id => 'https://store.steampowered.com/app/'+id+'/'
const steamImage = url => /^https:\/\/[\w.-]+\.steamstatic\.com\//.test(url) ? url : null
function card(item) {
  if (!Number.isSafeInteger(item.id) || item.id <= 0 || !item.name || item.type !== 0 ||
    /^(Steam Machine|Steam Deck|Steam Frame|Steam Controller)\b/i.test(item.name) ||
    !item.windows_available && !item.linux_available) return
  return {id:item.id,title:item.name,image:steamImage(item.large_capsule_image) || steamImage(item.header_image),
    price:item.currency==='USD' && money(item.final_price) ? item.final_price/100 : null,
    discount:item.discount_percent || 0}
}
function rank(items,owned,seeds) {
  const titles = new Set(owned.map(row=>normalize(row.title)))
  const ids = new Set(owned.map(row=>row.app))
  return items.filter(item=>!titles.has(normalize(item.title)) && !ids.has(String(item.id)))
    .map(item=>{
      let score=0, reason=''
      for (const seed of seeds) {
        const shared = seed.tags.filter(tag=>item.tags.includes(tag))
        const weight = shared.reduce((sum,t)=>sum+1/(2+seed.tags.indexOf(t))+1/(2+item.tags.indexOf(t)),0)
          * (seed.recent ? 2 : 1) * (1+Math.min(1,Math.log1p(seed.minutes || 0)/10))
        if(weight>score) { score=weight; reason='Because you '+(seed.recent || seed.minutes ? 'played ' : 'own ')+seed.title }
      }
      return {...item,score,reason}
    }).filter(item=>item.score>0).sort((a,b)=>b.score-a.score)
}
async function comparison(game,load=json,details=steam,language='english') {
  const offers = []
  function add(name,price,url,store,via) {
    if (!name || !money(price) || offers.some(o=>o.name===name)) return
    offers.push({name,price,url,store,via})
  }
  const [app,gog,others] = await Promise.allSettled([
    details(String(game.id),language),
    load('https://catalog.gog.com/v1/catalog?query=like:'+encodeURIComponent(game.title)+'&countryCode=US&currencyCode=USD&locale=en-US'),
    (async()=>{
      const matches=await load(root+'games?title='+encodeURIComponent(game.title)+'&limit=30')
      const exact=matches.filter(x=>normalize(x.external)===normalize(game.title) && (!x.steamAppID || String(x.steamAppID)===String(game.id)))
      const match=exact.find(x=>String(x.steamAppID)===String(game.id)) || (exact.length===1 && exact[0])
      if(!match || !/^\d+$/.test(match.gameID)) return []
      const [stores,result]=await Promise.all([load(root+'stores'),load(root+'games?id='+match.gameID)])
      if(normalize(result.info.title)!==normalize(game.title)) return []
      return result.deals.map(d=>({...d,name:stores.find(s=>s.storeID===d.storeID && Number(s.isActive))?.storeName}))
    })()
  ])
  const data=app.value
  if (data && String(data.steam_appid)===String(game.id)) {
    const price=data.price_overview
    add('Steam',data.is_free ? 0 : price?.currency==='USD' ? price.final/100 : null, steamUrl(game.id),'steam','Steam')
  }
  for(const product of gog.value?.products || []) {
    if(normalize(product.title)!==normalize(game.title) || !/^[a-z0-9_-]+$/i.test(product.slug)) continue
    const amount=product.price?.finalMoney
    if(amount?.currency==='USD' && amount.amount) add('GOG',Number(amount.amount),'https://www.gog.com/en/game/'+product.slug,'gog','GOG')
  }
  for(const deal of others.value || []) {
    if (!deal.name || !/^[a-z0-9%_+=/-]+$/i.test(deal.dealID) || !deal.price) continue
    const store=({1:'steam',7:'gog',8:'ea',25:'epic'})[deal.storeID] || 'partner'
    if (store==='steam' && app.status==='fulfilled') continue
    add(deal.name,Number(deal.price),'https://www.cheapshark.com/redirect?dealID='+deal.dealID,store,'CheapShark')
  }
  const search=[]
  for(const [store,name,base] of [
    ['epic','Epic Games','https://store.epicgames.com/en-US/browse?q='],
    ['gog','GOG','https://www.gog.com/en/games?query='],
    ['ea','EA','https://www.ea.com/search?q='],
    ['steam','Steam','https://store.steampowered.com/search/?term=']
  ]) {
    if(!offers.some(o=>o.store===store)) search.push({store,name,url:base+encodeURIComponent(game.title),via:'Search',price:null})
  }
  return {search,offers:offers.sort((a,b)=>a.price-b.price),checked:Date.now(),description:data?.short_description,
    required:storage(data),partial:[app,gog,others].some(r=>r.status==='rejected')}
}
function createDiscovery(db) {
  const known = new Map(), offers = new Map(), tags = new Map()
  let feed, pending
  async function tagsFor(id) {
    if (!/^\d+$/.test(id)) return []
    if (!tags.has(id)) {
      const common=(await json('https://api.steamcmd.net/v1/info/'+id)).data?.[id]?.common
      if (common) tags.set(id,{name:common.name,tags:Object.values(common.store_tags || {}).slice(0,12),type:common.type})
    }
    return tags.get(id)?.tags || []
  }
  async function populate(force) {
    if (force || !feed || Date.now()-feed.time>600000) {
      const [data,charts]=await Promise.all([
        json('https://store.steampowered.com/api/featuredcategories?cc=US&l=english'),
        json('https://api.steampowered.com/ISteamChartsService/GetMostPlayedGames/v1/').catch(()=>null)
      ])
      const entries=key=>(data[key]?.items || []).map(card).filter(Boolean)
      const popular=entries('top_sellers')
      for(const {appid} of charts?.response?.ranks?.slice(0,12) || []) {
        if(Number.isSafeInteger(appid) && !popular.some(g=>g.id===appid))
          popular.push({id:appid,title:null,price:null,discount:0,image:'https://shared.steamstatic.com/store_item_assets/steam/apps/'+appid+'/header.jpg'})
      }
      feed={popular,deals:entries('specials').filter(x=>x.discount>0 && x.price!==null),
        fresh:entries('new_releases'),time:Date.now()}
    }
    const owned=db.prepare(`SELECT g.title,s.store,CASE WHEN s.store='steam' THEN s.store_game_id END app,
      s.playtime_minutes minutes,(SELECT MAX(started_at) FROM game_sessions WHERE game_id=g.id AND status IN ('running','exited')) recent
      FROM games g JOIN game_sources s ON s.game_id=g.id WHERE s.owned=1
      ORDER BY recent DESC,minutes DESC,s.id`).all()
    const seeds=owned.slice(0,5)
    const cards=[...new Map([...feed.popular,...feed.deals,...feed.fresh].map(g=>[g.id,g])).values()]
    const jobs=[...seeds,...cards]
    const deadline=Date.now()+6000
    for (const row of jobs) row.tags=[]
    // Bound lookups and keep the live shelves usable when tags are down.
    await Promise.all(Array.from({length:4},async()=>{
      while(jobs.length && Date.now()<deadline) {
        const row=jobs.shift()
        try { row.tags=await tagsFor(row.app || (row.id ? String(row.id) : await matchingSteam(row.title))) }
        catch { row.tags=[] }
      }
    }))
    for (const game of cards) game.title ||= tags.get(String(game.id))?.name
    const valid=g=>g.title && (!tags.get(String(g.id))?.type || tags.get(String(g.id)).type.toLowerCase()==='game')
    for(const item of cards.filter(valid)) known.set(item.id,item)
    return {time:feed.time,popular:feed.popular.filter(valid),deals:feed.deals.filter(valid).sort((a,b)=>b.discount-a.discount),
      picks:rank(cards.filter(valid),owned,seeds).slice(0,10),fresh:feed.fresh.filter(valid)}
  }
  return {
    catalog(force) { return pending ??= populate(force).finally(()=>{pending=null}) },
    async compare(id) {
      const game=known.get(id)
      if (!game) throw Error('Unknown game')
      const result=await comparison(game,json,steam,require('./game-info.cjs').locale(db))
      const list=[...result.offers,...result.search].map(({url,...offer})=>{
        const key=require('node:crypto').randomUUID()
        offers.set(key,{...offer,url,id,expires:Date.now()+900000})
        return {...offer,key}
      })
      for(const [key,value] of offers) if(value.expires<Date.now()) offers.delete(key)
      return {...result,offers:list.filter(o=>o.via!=='Search'),search:list.filter(o=>o.via==='Search')}
    },
    resolve(key) {
      const offer=offers.get(key)
      if (!offer || offer.expires<Date.now()) throw Error('Refresh prices')
      return offer
    }
  }
}
module.exports={createDiscovery,comparison,rank,card}
