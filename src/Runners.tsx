import { useEffect, useRef, useState } from 'react'
import { Boxes, Check, RefreshCw } from 'lucide-react'
import './Runners.css'

const stores = {
  gog: ['GOG', 'Windows games only. Native Linux games run directly.'],
  ea: ['EA app', 'Only versions that keep the current EA prefix are available.'],
  epic: ['Epic Games', 'Legendary uses Wine for Windows games.'],
}

export default function Runners() {
  const [state, setState] = useState<RunnerStatus>()
  const [message, setMessage] = useState('')
  const [pending, setPending] = useState<{ store: RunnerStore; id: string }>()
  const [working, setWorking] = useState(false)
  const generation = useRef(0)

  async function request(store?: RunnerStore, id?: string) {
    const ticket = ++generation.current
    setWorking(true)
    setPending(undefined)
    try {
      const next = await window.launcher.runners(store ? 'set' : 'read', store, id)
      if (ticket !== generation.current) return
      setState(next)
      setMessage(store ? stores[store][0] + ' preference saved for the next launch.' : '')
    } catch {
      if (ticket === generation.current) setMessage(store
        ? 'Couldn’t change version. Finish games and transfers, close the EA app and refresh.'
        : 'Couldn’t scan installed tools. Try Refresh.')
    } finally {
      if (ticket === generation.current) setWorking(false)
    }
  }
  useEffect(() => { void request() }, [])
  const tool = (id?: string) => state?.tools.find(item => item.id === id)
  const label = (id: string) => id === 'auto' ? 'Automatic' : tool(id)?.name ?? 'Unavailable'
  return <section className="runners" aria-label="Proton and Wine">
    <header>
      <Boxes size={21} /><h3>Proton &amp; Wine</h3>
      <button className="quiet-action" data-controller-focus aria-disabled={working}
        onClick={() => !working && request()}><RefreshCw size={14} />Refresh</button>
    </header>
    {state && <>
      <div className="runner-list">
        {state.tools.map(item => <div key={item.id} title={item.file}>
          <span>{item.origin} · {item.kind === 'proton' ? 'Proton' : 'Wine'}</span>
          <strong>{item.name}</strong>
          <small>{item.build || item.file}</small>
        </div>)}
        {!state.tools.length && <p>No compatible versions found. Install Proton in Steam or Wine in Linux, then refresh.</p>}
      </div>
      <div className="runner-row"><div><strong>Steam</strong>
        <p>Manage Proton in Steam → Settings → Compatibility. Refresh after installing a version.</p></div>
        <button className="quiet-action" data-controller-focus onClick={async () => {
          try {
            if (!(await window.launcher.openSteamSettings()).success) throw Error()
          } catch { setMessage('Couldn’t open Steam settings.') }
        }}>Open Steam</button>
      </div>
      {state.choices.map(row => {
        const active = tool(row.active)
        const missing = row.saved !== 'auto' && !row.available.includes(row.saved)
        return <div className="runner-row" key={row.store}>
          <div><strong>{stores[row.store][0]}</strong>
            <span className="runner-active">{active?.name ?? 'No compatible tool'}</span>
            <p>{stores[row.store][1]}</p>
            {missing && <p className="runner-warning">Saved version missing. {active ? 'Using Automatic.' : 'Refresh after installation.'}</p>}
            {row.busy && <p>Finish games and transfers{row.store === 'ea' && ' and close EA'}, then refresh.</p>}
          </div>
          <div className="runner-picker" role="group" aria-label={stores[row.store][0] + ' runtime'}>
            {['auto', ...row.available].map(id => {
              const confirm = pending?.store === row.store && pending.id === id
              return <button key={id} data-runner={row.store} data-controller-focus
                aria-pressed={row.saved === id} aria-disabled={working || row.busy}
                title={tool(id)?.file} onBlur={() => setPending(undefined)}
                onClick={() => {
                  if (working || row.busy || row.saved === id) return
                  if (confirm) void request(row.store, id)
                  else setPending({ store: row.store, id })
                }}>
                {row.saved === id && <Check size={14} />}{confirm ? 'Confirm ' : ''}{label(id)}
                {row.recommended === id && <small>Recommended</small>}
              </button>
            })}
          </div>
        </div>
      })}
    </>}
    <p role="status">{working ? 'Checking installed tools…' : pending
      ? 'Changing versions can update game files in the Windows prefix. Select again to confirm or move away to cancel.'
      : message || 'Automatic follows the recommended version. Changes apply to future launches.'}</p>
  </section>
}
