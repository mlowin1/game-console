import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { AudioLines, Clock3, Gamepad2, Mic, MicOff, Play, Volume2, VolumeX, Wifi, WifiOff } from 'lucide-react'
import './GameOverlay.css'

type Snapshot = { game?: { title: string; started: number }; audio: AudioStatus }
type Action = 'read' | 'volume' | 'mute' | 'micMute' | 'output' | 'close'
declare global {
  interface Window {
    gamePanel: {
      action: (action: Action, value?: number | string) => Promise<Snapshot>
      listen: (callback: (command: string) => void) => () => void
    }
  }
}

export default function GameOverlay() {
  const [data, setData] = useState<Snapshot>()
  const [now, setNow] = useState(Date.now)
  const [error, setError] = useState(false)
  const root = useRef<HTMLElement>(null)
  const pending = useRef(false)
  const audio = data?.audio
  const outputs = audio?.outputs ?? []
  const index = outputs.findIndex(out => out.active)
  const volume = audio?.volume
  const elapsed = Math.max(0, Math.floor((now - (data?.game?.started ?? now)) / 60000))
  const close = () => void window.gamePanel.action('close')

  async function change(action: Action, value?: number | string) {
    if (pending.current) return
    pending.current = true
    try {
      setData(await window.gamePanel.action(action, value))
      setError(false)
    } catch { setError(true) }
    finally { pending.current = false }
  }

  function adjust(step: number) {
    if (volume != null) void change('volume', Math.max(0, Math.min(100, volume + step)))
  }

  function output(step: number) {
    if (outputs.length) void change('output', outputs[(index + step + outputs.length) % outputs.length].id)
  }

  const handle = useEffectEvent((command: string) => {
    const buttons = Array.from(root.current!.querySelectorAll<HTMLButtonElement>('button:enabled'))
    const i = buttons.findIndex(button => button === document.activeElement)
    const current = buttons[i] ?? buttons[0]
    if (command === 'back') close()
    if (command === 'select') current.click()
    if (command === 'up' || command === 'down')
      buttons[(Math.max(i, 0) + (command === 'down' ? 1 : -1) + buttons.length) % buttons.length].focus()
    if (command === 'left' || command === 'right') {
      const step = command === 'right' ? 1 : -1
      if (current.dataset.control === 'volume') adjust(step * 5)
      if (current.dataset.control === 'output') output(step)
    }
  })

  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.ctrlKey && event.shiftKey && event.key === 'F10') {
        close()
        return
      }
      const map: Record<string, string> = { Escape: 'back', ArrowUp: 'up', ArrowDown: 'down',
        ArrowLeft: 'left', ArrowRight: 'right', Enter: 'select' }
      if (!map[event.key]) return
      event.preventDefault()
      if (!event.repeat || event.key !== 'Enter') handle(map[event.key])
    }
    const unsubscribe = window.gamePanel.listen(command => handle(command))
    window.addEventListener('keydown', key)
    void change('read')
    const timer = setInterval(() => { setNow(Date.now()); void change('read') }, 5000)
    return () => { unsubscribe(); clearInterval(timer); window.removeEventListener('keydown', key) }
  }, [])

  return <main className="game-panel" ref={root} aria-label="In-game controls">
    <header><Gamepad2 size={20} /> FINALFORM <span />
      {audio && (audio.network.length ? <Wifi size={17} /> : <WifiOff size={17} />)}
      {audio?.battery != null && <small>Pad {audio.battery}%</small>}
      <time>{new Date(now).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</time>
    </header>
    <section>
      <h1>{data?.game?.title ?? (data ? 'Overlay preview' : 'Game controls')}</h1>
      <p><Clock3 size={15} />{data?.game ? (elapsed >= 60 ? Math.floor(elapsed / 60) + ' h ' : '') +
        elapsed % 60 + ' min played' : 'Preview uses your system audio settings'}</p>
    </section>
    <button autoFocus onClick={close}><Play size={19} />{data?.game ? 'Return to game' : 'Close preview'}</button>
    <button data-control="volume" disabled={volume == null} onClick={() => change('mute')}>
      {audio?.muted ? <VolumeX /> : <Volume2 />} Volume
      <meter min="0" max="100" value={volume ?? 0} />
      <b>{volume == null ? '—' : audio?.muted ? 'Muted' : volume + '%'}</b>
    </button>
    <button disabled={audio?.gain == null} onClick={() => change('micMute')}>
      {audio?.micMuted ? <MicOff /> : <Mic />} Microphone
      <b>{audio?.gain == null ? 'Unavailable' : audio.micMuted ? 'Muted' : 'On'}</b>
    </button>
    <button data-control="output" disabled={!outputs.length} onClick={() => output(1)}>
      <AudioLines /> Output <b>{outputs[index]?.label ?? 'System default'}</b>
    </button>
    <footer role="status">{error ? 'Couldn’t read or change audio. Retrying…' :
      '← → Adjust   ·   ✕ Select / mute   ·   ○ or Esc Close'}</footer>
  </main>
}
