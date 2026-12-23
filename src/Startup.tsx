import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { CheckCircle2, Keyboard, Network, Pencil, RefreshCw } from 'lucide-react'
import { Brand } from './ConsoleChrome'
import ControllerKeyboard from './ControllerKeyboard'
import { Portrait, type usePlayers } from './Players'
import { focusControl } from './navigation'
import './Startup.css'
import { cue } from './feedback'

const completedKey = 'finalform.setup.v1'
export function setupComplete() {
  return localStorage.getItem(completedKey) === 'done'
}

export function Startup({ replay, controller, connected, profiles, stores, message, finish }: {
  replay: boolean
  controller: string
  connected: boolean
  profiles: ReturnType<typeof usePlayers>
  stores: ReactNode
  message?: string | null
  finish: () => void
}) {
  const [step, setStep] = useState(0)
  const [editing, setEditing] = useState(false)
  const [warning, setWarning] = useState(false)
  const [network, setNetwork] = useState<string | null>(null)
  const [check, setCheck] = useState(0)
  const [draft, setDraft] = useState(() => {
    const { name, avatar, compact } = profiles.player
    return { name, avatar, compact }
  })
  const dialog = useRef<HTMLDivElement>(null)
  const afterBoot = useRef(() => {
    if (!replay && setupComplete()) finish()
    else setStep(1)
  })

  useEffect(() => {
    if (step !== 0) return
    const chime = window.setTimeout(() => cue('boot'), 120)
    const reduced = document.body.classList.contains('reduce-motion') || window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const timer = window.setTimeout(afterBoot.current, reduced ? 450 : 2300)
    return () => { window.clearTimeout(timer); window.clearTimeout(chime) }
  }, [step])

  useEffect(() => {
    if (step !== 2) return
    let live = true
    setNetwork(null)
    window.launcher.quickStatus().then(status => {
      if (!live) return
      const links = status.network.map(type => type === 'ethernet' ? 'Ethernet' : type === 'wifi' ? 'Wi-Fi' : type)
      setNetwork(links.length ? links.join(' · ') : 'No active network detected')
    }).catch(() => { if (live) setNetwork('Network status unavailable') })
    return () => { live = false }
  }, [step, check])

  useLayoutEffect(() => {
    if (!editing) focusControl(dialog.current?.querySelector<HTMLElement>('.startup-next'))
  }, [step, editing])

  function next() {
    if (!step) return afterBoot.current()
    if (step < 5) return setStep(step + 1)
    profiles.change(draft)
    try { localStorage.setItem(completedKey, 'done') }
    catch {
      if (!warning) { setWarning(true); return }
    }
    finish()
  }

  if (editing) return <ControllerKeyboard field="profile" initial={draft.name} onClose={name => {
    if (name?.trim()) setDraft(old => ({ ...old, name: name.trim() }))
    setEditing(false)
  }} />

  if (!step) return <div className="boot-sky" role="dialog" aria-label="Starting FinalForm" aria-modal="true" ref={dialog}>
    <button className="startup-next" aria-label="Skip animation" onClick={next}>
      <Brand />
      <svg className="boot-horizon" viewBox="0 0 1000 200" aria-hidden="true">
        <defs>
          <linearGradient id="rise"><stop stopColor="#49ebff" stopOpacity="0" />
            <stop offset=".25" stopColor="#43eeff" /><stop offset=".5" stopColor="white" />
            <stop offset=".75" stopColor="#ae60ff" /><stop offset="1" stopColor="#8028ff" stopOpacity="0" />
          </linearGradient>
        </defs>
        <path pathLength="1" d="M0 172 Q500 -122 1000 172" fill="none" stroke="url(#rise)" strokeWidth="3" />
      </svg>
      <span className="boot-dots"><i /><i /><i /></span>
    </button>
  </div>

  const ready = step === 5
  return <div role="dialog" className={'setup-screen setup-' + step} aria-modal="true"
    aria-labelledby="setup-title" ref={dialog}>
    <header><Brand /><div className="setup-progress">
      {[1,2,3,4,5].map(i => <i key={i} className={i <= step ? 'lit' : ''} />)}
      <strong>{step} of 5</strong>
    </div></header>
    <section key={step}>
      {step === 1 && <>
        <h1 id="setup-title">Welcome to<br />FinalForm</h1>
        <h2>{connected ? 'Your controller is ready' : 'Connect your controller'}</h2>
        <p>{connected ? 'Use the D-pad to move, ✕ to select and ◯ to go back.'
          : 'Plug in your DualSense with a USB cable, or use the arrow keys and Enter.'}</p>
        <div className="setup-status" role="status">{connected ? <CheckCircle2 /> : <i />}{controller}</div>
      </>}
      {step === 2 && <>
        <h1 id="setup-title">Network</h1>
        <p>Connect this device to the internet to sync games and download updates. You can also continue offline.</p>
        <div className="setup-status" role="status"><Network />{network ?? 'Checking connections…'}</div>
        <button onClick={() => setCheck(n => n + 1)}><RefreshCw />Check again</button>
      </>}
      {step === 3 && <>
        <h1 id="setup-title">Your profile</h1>
        <p>Choose a name and portrait. Games, play history and linked accounts are shared on this console.</p>
        <button className="setup-name" onClick={() => setEditing(true)}><Pencil />{draft.name || 'Player'}</button>
        <div className="setup-portraits">
          {['Explorer', 'Pilot', 'Astronaut', 'Fox'].map((label, avatar) =>
            <button key={label} aria-label={label} aria-pressed={avatar === draft.avatar}
              onClick={() => setDraft({ ...draft, avatar })}><Portrait avatar={avatar} /></button>)}
        </div>
      </>}
      {step === 4 && <>
        <h1 id="setup-title">Connect your stores</h1>
        <p>Sync your games now or return to Connected services in Settings later.</p>
        <div className="setup-stores">{stores}</div>
        {message && <div className="setup-notice" role="status">{message}</div>}
      </>}
      {ready && <>
        <h1 id="setup-title">Ready to play</h1>
        <div className="setup-summary"><Portrait avatar={draft.avatar} /><strong>{draft.name || 'Player'}</strong></div>
        <p>Press Options or F2 for quick settings. Switch profiles from the account menu.</p>
        <button role="switch" aria-checked={draft.compact} onClick={() => setDraft({ ...draft, compact: !draft.compact })}>
          Compact library <strong>{draft.compact ? 'On' : 'Off'}</strong>
        </button>
        {warning && <p role="alert">Couldn’t save setup. Continue for this session.</p>}
      </>}
      <div className="setup-actions">
        <button className="startup-next" onClick={next}>{ready ? 'Finish setup' : step === 1 && !connected
          ? <><Keyboard />Use a keyboard</> : 'Continue'}</button>
        <button data-setup-back onClick={() => step > 1 ? setStep(step - 1) : finish()}>
          {step > 1 ? 'Back' : replay ? 'Exit setup' : 'Set up later'}
        </button>
      </div>
    </section>
  </div>
}
