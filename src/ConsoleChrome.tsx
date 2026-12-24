import { useEffect, useState } from 'react'

export function ConsoleClock() {
  const [time, setTime] = useState(() => new Date())
  useEffect(() => {
    const timer = setInterval(() => setTime(new Date()), 15000)
    return () => clearInterval(timer)
  }, [])
  return <time>{time.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</time>
}

export function Brand() {
  return <span className="orbit-brand">
    <svg viewBox="0 0 54 44" aria-hidden="true">
      <path fill="currentColor" d="M2 3h50l-7 8H10v6h13l-7 8h-6v9l-8 8zM26 15h18l-7 8H29v4h6l-7 8h-2l-8 8V25z"/>
    </svg>FinalForm
  </span>
}

export function Backdrop({ game }: { game: Pick<Game, 'hero_image' | 'cover_image' | 'id'> }) {
  const [broken, setBroken] = useState<string[]>([])
  const src = game.hero_image && !broken.includes(game.hero_image) ? game.hero_image : game.cover_image
  return <div className="orbit-backdrop" aria-hidden="true">
    {src && !broken.includes(src) && <img key={src} src={src} alt="" onError={() => setBroken(old => [...old, src])} />}
  </div>
}

export function Cover({ game }: { game: Game }) {
  const [failed, setFailed] = useState('')
  return game.cover_image && game.cover_image !== failed
    ? <img src={game.cover_image} loading="lazy" alt="" onLoad={event => {
        const image = event.currentTarget
        image.classList.toggle('fit-cover', Math.abs(image.naturalWidth / image.naturalHeight - 2/3) > .1)
      }} onError={() => setFailed(game.cover_image!)} />
    : <span className="art-placeholder" style={{ background: `linear-gradient(145deg,hsl(${(game.id * 37) % 360} 55% 36%), #071229)` }}>{game.title}</span>
}

function revealShot(element: HTMLImageElement | null) {
  element?.scrollIntoView({ block: "nearest" })
}

export function Gallery({ gameId }: { gameId: number }) {
  const [shots, setShots] = useState<string[]>([])
  const [expanded, setExpanded] = useState<number | null>(null)
  useEffect(() => {
    let live = true
    window.launcher.getScreenshots(gameId).then(images => {
      if (live && Array.isArray(images)) setShots(images)
    }).catch(() => {})
    return () => { live = false }
  }, [gameId])
  if (!shots.length) return null
  return <section className="orbit-gallery">
    <h2>Screenshots</h2>
    <div>{shots.map((url,i) => <button key={url} data-controller-focus
      aria-label={`Screenshot ${i+1}`} aria-expanded={expanded === i}
      onClick={() => setExpanded(expanded === i ? null : i)}>
      <img src={url} alt="" onError={() => setShots(old => old.filter(item => item !== url))} />
    </button>)}</div>
    {expanded !== null && shots[expanded] && <img className="expanded-shot" src={shots[expanded]} alt="Selected screenshot"
      ref={revealShot} />}
  </section>
}
