import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ChevronRight, ExternalLink, RefreshCw } from 'lucide-react'
import { focusControl } from './navigation'
import './Discovery.css'

const usd = (value:number|null) => value === null ? 'Check price' : value === 0 ? 'Free' : '$'+value.toFixed(2)
const shelves = [['picks','Picked for you'],['popular','Popular on Steam'],['deals','Deals worth a look'],['fresh','New releases']] as const

function Prices({ game, close }: { game:ShopCard; close:()=>void }) {
  const [report,setReport] = useState<Comparison>()
  const [error,setError] = useState('')
  const [attempt,retry] = useState(0)
  useEffect(()=>{
    let live=true
    window.launcher.comparePrices(game.id).then(value=>{if(live)setReport(value)})
      .catch(()=>{if(live)setError('Could not check prices. Try again.')})
    return ()=>{live=false}
  },[game.id,attempt])
  return <div className="price-shade"><section role="dialog" className="price-sheet" aria-modal="true" aria-label={'Compare prices for '+game.title}>
    <div className="price-head"><button className="quiet-action" autoFocus data-close-prices onClick={close}>‹ Back to store</button>
      <button className="quiet-action" onClick={()=>{setError('');setReport(undefined);retry(v=>v+1)}}>Refresh prices</button></div>
    <h2>{game.title}</h2>
    {report?.description && <p>{report.description}</p>}
    {report?.required && <p>Steam storage requirement · {report.required}</p>}
    <p role="status">{error || (report ? 'US prices in USD · Checked '+new Date(report.checked).toLocaleTimeString() : 'Comparing prices…')}</p>
    {report?.partial && <p>Some price sources are unavailable. Results may be incomplete.</p>}
    {report && !report.offers.length && <p>No matching offers found for this edition.</p>}
    {report?.offers.map((offer,i)=><button key={offer.key} className="offer-row" data-controller-focus onClick={async()=>{
      try { await window.launcher.browseStore(offer.store,offer.key) }
      catch { setError('Could not open this offer. Refresh prices and try again.') }
    }}>
      <strong>{offer.name}</strong><small>{i===0 && report.offers.length>1 ? 'Lowest listed · ' : ''}{offer.via==='CheapShark' ? 'via CheapShark' : 'Direct'}</small>
      <b>{usd(offer.price)}</b><ExternalLink size={19}/>
    </button>)}
    {Boolean(report?.search?.length) && <p>Price or availability unconfirmed · Check directly</p>}
    {report?.search?.map(offer=><button className="quiet-action" key={offer.key} onClick={()=>{
      window.launcher.browseStore(offer.store,offer.key).catch(()=>setError('Store unavailable'))
    }}>Search {offer.name}</button>)}
    <p>Check the account, platform, edition and final price at the store. Partner offers can include activation keys.</p>
  </section></div>
}

export function Discovery({ manage, library }: { manage:()=>void; library:Game[] }) {
  const [feed,setFeed] = useState<ShopFeed>()
  const [loading,setLoading]=useState(true)
  const [failed,setFailed] = useState(false)
  const [tick,reload] = useState(0)
  const [choice,setChoice] = useState<{game:ShopCard;origin:HTMLElement}>()
  const fingerprint=library.map(g=>g.id+'-'+g.stores).join(',')
  useEffect(()=>{
    let live=true
    setLoading(true)
    window.launcher.discover(tick>0).then(data=>{
      if(live) {setFeed(data);setFailed(false)}
    }).catch(()=>{if(live)setFailed(true)}).finally(()=>{if(live)setLoading(false)})
    return ()=>{live=false}
  },[tick,fingerprint])
  const hero=feed?.picks[0] ?? feed?.deals[0] ?? feed?.popular[0]
  const previous=useRef<HTMLElement | undefined>(undefined)
  useLayoutEffect(()=>{
    if (choice) previous.current=choice.origin
    else if(previous.current) {
      focusControl(previous.current)
      previous.current=undefined
    }
  },[choice])
  const close=()=>setChoice(undefined)
  return <div className="discovery">
    <div className="store-feature price-head">
      <h1 className="destination-title">Discover</h1>
      <span>US · USD {feed && ' · '+new Date(feed.time).toLocaleTimeString()}</span>
      <button className="quiet-action" data-pad-up=".hub-nav-item.active" data-controller-focus aria-disabled={loading} onClick={()=>{if(loading)return;setFailed(false);reload(v=>v+1)}}><RefreshCw size={16}/> {loading ? 'Checking…' : 'Refresh'}</button>
      <button className="quiet-action" data-pad-up=".hub-nav-item.active" data-controller-focus onClick={manage}>Manage stores</button>
    </div>
    {failed ? <p role="status">Store unavailable. Try refreshing or open a store below.</p> : !feed && <p role="status">Checking popular releases and deals…</p>}
    {hero && <button className="shop-spot" data-pad-up=".store-feature button" data-controller-focus onClick={event=>setChoice({game:hero,origin:event.currentTarget})}>
      {hero.image && <img src={hero.image} alt=""/>}
      <span><small>{hero.reason || 'Featured on Steam'}</small><strong>{hero.title}</strong>
        <b>Compare prices <ChevronRight size={20}/></b></span>
    </button>}
    {shelves.map(([key,label])=>{
      const games=feed?.[key]
      if(!games?.length)return null
      return <section key={key}><h2>{label}</h2><div className="shop-shelf">
        {games.map(game=><button className="shop-card" key={game.id} data-controller-focus
          onClick={event=>setChoice({game,origin:event.currentTarget})}>
          {game.image && <img src={game.image} loading="lazy" alt="" onError={e=>{e.currentTarget.hidden=true}}/>}
          <strong>{game.title}</strong>
          <span>{game.discount>0 && <b>−{game.discount}%</b>}Steam · {usd(game.price)}</span>
          {game.reason && <small>{game.reason}</small>}
        </button>)}
      </div></section>
    })}
    {choice && <Prices game={choice.game} close={close}/>}
  </div>
}
