import { useEffect, useRef, useState } from 'react'
import { RefreshCw } from 'lucide-react'

export default function SoftwareUpdates() {
  const [state, setState] = useState<SoftwareStatus | null>(null)
  const [message, setMessage] = useState('')
  const [confirm, setConfirm] = useState('')
  const [working, setWorking] = useState(false)
  const ticket = useRef(0)

  async function request(action: 'read' | 'automatic' | 'install', value?: boolean | string) {
    const id = ++ticket.current
    if (action !== 'read') setWorking(true)
    try {
      const next = await window.launcher.softwareUpdate(action, value)
      if (ticket.current !== id) return
      setState(next)
      setMessage('')
    } catch {
      if (ticket.current === id) setMessage('Update unavailable. Check again in a moment.')
    } finally {
      if (ticket.current === id) setWorking(false)
    }
  }

  useEffect(() => {
    if (working) return
    void request('read')
    const timer = setInterval(() => void request('read'), 10000)
    return () => clearInterval(timer)
  }, [working])

  if (!state && !message) return null
  const ready = state?.pending && !state.busy && !state.session
  const confirming = ready && confirm === state.pending
  const detail = message || (state?.pending
    ? state.busy ? 'Finish games and transfers before installing.'
      : confirming ? 'Save your progress. FinalForm will restart now.'
      : state.automatic ? 'Update ready for the next launch.'
      : state.session ? 'Enable automatic updates and sign in again to install.' : 'Update ready to install.'
    : state?.failed ? 'Update failed. Previous build retained.' : 'No update waiting.')
  return <div className="setting-row">
    <span className="setting-icon"><RefreshCw size={18} /></span>
    <div><strong>Automatic FinalForm updates</strong>
      <p role="status">{detail}</p>
      {state && <p>Build {state.current} · {state.automatic ? 'Install at next launch' : 'Manual updates'}</p>}
    </div>
    {state && <button role="switch" aria-label="Automatic FinalForm updates"
      className={state.automatic ? 'toggle-switch on' : 'toggle-switch'} data-controller-focus
      aria-checked={state.automatic} aria-disabled={working}
      onClick={() => !working && request('automatic', !state.automatic)}><span /></button>}
    {ready && <button className="quiet-action" data-controller-focus aria-disabled={working}
      onBlur={() => setConfirm('')} onClick={() => {
        if (working) return
        if (!confirming) setConfirm(state.pending)
        else void request('install', state.pending)
      }}>{confirming ? 'Confirm restart' : 'Install & restart'}</button>}
  </div>
}
