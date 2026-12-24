import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Check, Mic, Monitor, Volume2 } from 'lucide-react'
import { focusControl } from './navigation'

async function testSpeakers() {
  const context = new AudioContext()
  try {
    await context.resume()
    for (const [index, pan] of [-1, 1].entries()) {
      const start = context.currentTime + .06 + index * .55
      const oscillator = context.createOscillator()
      const gain = context.createGain()
      const stereo = context.createStereoPanner()
      oscillator.frequency.value = index ? 660 : 440
      stereo.pan.value = pan
      gain.gain.setValueAtTime(0, start)
      gain.gain.linearRampToValueAtTime(.065, start + .03)
      gain.gain.linearRampToValueAtTime(0, start + .4)
      oscillator.connect(gain).connect(stereo).connect(context.destination)
      oscillator.start(start)
      oscillator.stop(start + .41)
    }
    await new Promise(resolve => setTimeout(resolve, 1150))
  } finally { await context.close() }
}

export function AudioPanel({ back }: { back: () => void }) {
  const [data, setData] = useState<AudioStatus>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const first = useRef<HTMLButtonElement>(null)
  async function change(action: AudioAction, value?: string | number) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      if (action === 'test') await testSpeakers()
      else setData(await window.launcher.audio(action, value))
    } catch { setError('Audio device unavailable. Refresh and try again.') }
    finally { setBusy(false) }
  }
  useEffect(() => { void change('read') }, [])
  useLayoutEffect(() => {
    if (document.activeElement === document.body) focusControl(first.current)
  }, [data])
  function controls(input: boolean) {
    const level = input ? data?.gain : data?.volume
    const muted = input ? data?.micMuted : data?.muted
    const devices = input ? data?.inputs : data?.outputs
    const label = input ? 'Microphone' : 'Output'
    return <>
      <h3>{input ? 'Microphone' : 'Audio output'}</h3>
      {level != null && <div className="volume-control">
        <button className="volume-row" data-level={input ? 'gain' : 'volume'} aria-pressed={muted}
          aria-label={label + ' mute'} onClick={() => change(input ? 'micMute' : 'mute')}>
          {input ? <Mic /> : <Volume2 />}<meter min="0" max="100" value={level} />
          <span>{muted ? 'Muted' : level + '%'}</span>
        </button>
        {[-5, 5].map(step => <button key={step} data-volume={step} aria-label={label + (step > 0 ? ' up' : ' down')}
          onClick={() => change(input ? 'gain' : 'volume', Math.max(0, Math.min(100, level + step)))}>
          {step > 0 ? '+' : '−'}</button>)}
      </div>}
      {devices?.map(device => <button key={device.id} aria-pressed={device.active}
        onClick={() => change(input ? 'input' : 'output', device.id)}>
        {device.label}{device.active && <Check />}</button>)}
      {data && !devices?.length && <p>No {input ? 'microphones' : 'outputs'} detected.</p>}
      {!input && !!devices?.length && <button onClick={() => change('test')} disabled={muted || !level}>
        Test speakers<span>Left · Right</span></button>}
    </>
  }
  return <div className="quick-shade" role="dialog" aria-modal="true" aria-label="Audio">
    <div className="quick-panel av-panel" aria-busy={busy}>
      <header><h2>Audio</h2><button ref={first} data-quick-back onClick={back}>Back</button></header>
      <p>← → Adjust level · ✕ Mute on level bar</p>
      {error && <p role="alert">{error}</p>}
      {controls(false)}{controls(true)}
      <button onClick={() => change('read')}>Refresh devices</button>
    </div>
  </div>
}

export function DisplayPanel({ back }: { back: () => void }) {
  const [data, setData] = useState<DisplayStatus>()
  const [seconds, setSeconds] = useState(15)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const first = useRef<HTMLButtonElement>(null)
  const active = data?.modes?.find(mode => mode.current)
  const pending = !!data?.pending
  const lock = useRef(false)
  const trial = useRef<string | undefined>(undefined)
  async function request(action: DisplayAction, id?: string) {
    if (lock.current) return
    lock.current = true
    setBusy(true)
    setError('')
    try {
      const result = await window.launcher.display(action, id)
      trial.current = result.pending ? id : undefined
      if (result.pending) setSeconds(15)
      setData(result)
    } catch {
      setData(undefined)
      setError('Display request expired or unavailable. Refresh to check the current mode.')
    } finally { lock.current = false; setBusy(false) }
  }
  useEffect(() => {
    void request('read')
    return () => {
      if (trial.current) void window.launcher.display('revert', trial.current).catch(() => {})
    }
  }, [])
  useLayoutEffect(() => { focusControl(first.current) }, [pending])
  useEffect(() => {
    if (!pending) return
    const start = Date.now()
    const timer = setInterval(() => {
      const left = Math.max(0, 15 - Math.floor((Date.now() - start) / 1000))
      setSeconds(left)
      if (!left) {
        clearInterval(timer)
        void request('read')
      }
    }, 250)
    return () => clearInterval(timer)
  }, [pending])
  return <div className="quick-shade" role="dialog" aria-modal="true" aria-label="Display">
    <div className="quick-panel av-panel" aria-busy={busy}>
      <header><h2>{pending ? 'Keep this display mode?' : 'Display'}</h2>
        <button ref={first} data-quick-back onClick={() => pending ? request('revert', active?.id) : back()}>
          {pending ? 'Revert' : 'Back'}</button></header>
      {active && <h3><Monitor size={18} /> {active.width} × {active.height} · {active.hz} Hz</h3>}
      {data?.name && <p>{data.scope} · {data.name}</p>}
      {(error || data?.error) && <p role="alert">{error || data?.error}</p>}
      {busy && <p role="status">Checking display…</p>}
      {pending ? <>
        <p>Reverting in {seconds} seconds. Keep applies for this session.</p>
        <button className="keep-display" onClick={() => request('keep', active?.id)}>Keep</button>
      </> : <>
        {data?.editable === false && <p>This compositor manages resolution. Available modes are read-only.</p>}
        {data?.editable && <p>Choose a resolution and refresh rate to try for 15 seconds. This affects the entire {data.scope}.</p>}
        <button onClick={() => request('read')}>Refresh display</button>
        {data?.modes?.map(mode => <button key={mode.id} data-mode={mode.id} aria-pressed={mode.current}
          aria-disabled={busy || mode.current || !data.editable}
          onClick={() => !busy && !mode.current && data.editable && request('preview', mode.id)}>
          {mode.width} × {mode.height}{mode.current && <Check />}<span>{mode.hz} Hz</span></button>)}
      </>}
    </div>
  </div>
}
