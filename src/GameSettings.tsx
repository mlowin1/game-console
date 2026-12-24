import { GameSaves } from './GameSaves'
import { GameRecovery } from './GameRecovery'
import { useEffect, useState } from 'react'
import './GameSettings.css'

const performanceLabels = { preset: 'Performance preset', cap: 'Frame cap', scale: 'Render scale', filter: 'Upscaling filter', monitor: 'Performance monitor' }
const labels = { runner: 'Compatibility tool', engine: 'Game engine', resolution: 'Resolution', display: 'Display mode', graphics: 'Launch option' }

export function GameSettings({ source, store, play, retry }: { source: GameSource; store: string; play?: () => void; retry?: () => void }) {
  const [state, setState] = useState<GameOptions>()
  const [message, setMessage] = useState('')
  const [saving, setSaving] = useState(false)
  const method = source.launch_method ?? source.store
  const id = source.source_id
  useEffect(() => {
    if (method === 'ea') return
    let live = true
    window.launcher.gameSettings(id).then(result => {
      if (live) setState(result)
    }).catch(() => { if (live) setMessage('Could not load settings. Reopen Manage game to retry.') })
    return () => { live = false }
  }, [id, method])

  async function save(change: GameChange) {
    if (saving) return
    setSaving(true)
    try {
      setState(await window.launcher.gameSettings(id, change))
      setMessage(change ? 'Settings saved' : 'Compatibility restored')
    } catch { setMessage('Could not save. Check that the game is idle and reopen Manage game.') }
    finally { setSaving(false) }
  }

  function valueFor(field: GameField, value: string) {
    if (field === 'engine' && value === 'Default' && state?.automatic) return 'Auto · ' + state.automatic
    if (field !== 'runner') return value.replace(/(\d)x(\d)/, '$1 × $2')
    if (!value) return 'Store default · ' + (state?.tools?.current ?? 'Unavailable')
    const tool = state?.tools?.available.find(item => item.id === value)
    return tool ? tool.name + ' · ' + tool.origin : 'Missing · using store default'
  }

  const perf = state?.performance
  const reset = () => save({ field: 'preset', value: 'Default' })
  return <section className="compat-report game-options" data-edition={id}>
    <header><strong>{store} · Compatibility settings</strong><span role="status">{message}</span></header>
    <GameSaves id={id} />
    <GameRecovery source={source} retry={retry} reset={async () => {
      setState(await window.launcher.gameSettings(id))
      setMessage('Overrides cleared')
    }} />
    {method === 'ea' ? <p>The EA app uses a shared runtime. Set launch options in the EA app under Library → Manage → View properties.</p>
      : state && <>
        <p>{state.displayInfo}</p>
        <div className="game-controls">
          {(Object.keys(state.choices) as GameField[]).map(field => {
            const options = state.choices[field]!
            const value = state.values[field]
            const next = options[(options.indexOf(value) + 1) % options.length]
            return <button key={field} data-game-option={field} aria-disabled={saving}
              onClick={() => save({ field, value: next })}>
              <small>{state.knytt && field === 'resolution' ? 'Window size' : labels[field]}</small><strong>{valueFor(field, value)} ›</strong>
            </button>
          })}
        </div>
        {!state.knytt && <><p>{state.args.length ? <code>{state.args.join(' ')}</code> : 'No extra launch arguments'}</p>
        <small>Select a control to cycle. Changing engine clears display and launch options. Games may ignore unsupported flags.
          {method === 'steam' && ' Choose Proton in Steam → Properties → Compatibility.'}
          {state.tools && ' Changing tools reuses the existing game prefix.'}</small></> }
      </>}
    <div className="compat-results">
      {state && <button className="game-reset" aria-disabled={saving} onClick={() => save(null)}>Reset compatibility</button>}
      {play && <button disabled={saving} onClick={play}>Play {store} edition</button>}
    </div>
    {perf && <div className="performance-options">
      <header><strong>Performance</strong><span>Only this edition</span></header>
      <div className="game-controls">
        {(Object.keys(perf.choices) as PerformanceField[]).map(field => {
          const options = perf.choices[field]!
          const value = perf.values[field]
          const next = options[(options.indexOf(value) + 1) % options.length]
          return <button key={field} data-performance={field} aria-disabled={saving}
            onClick={() => save({ field, value: next })}>
            <small>{performanceLabels[field]}</small>
            <strong>{value}{field === 'cap' && value !== 'Off' ? ' FPS' : ''} ›</strong>
          </button>
        })}
      </div>
      {perf.notes.map(note => <small key={note}>{note}</small>)}
      {perf.values.scale !== 'Off' && <small>Scaling takes priority over the resolution and display mode above.</small>}
      {method === 'steam' && (perf.steam ? <>
        <p>Manual step in Steam → Properties → Launch Options</p>
        <small>Update this line after changes. Keep any existing options.</small>
        <code>{perf.steam}</code>
      </> : <small>Remove any previous FinalForm performance line from Steam Launch Options.</small>)}
      <div className="compat-results">
        {perf.steam && <button onClick={async () => {
          try { await navigator.clipboard.writeText(perf.steam); setMessage('Steam options copied') }
          catch { setMessage('Clipboard unavailable') }
        }}>Copy Steam options</button>}
        <button className="performance-reset" onClick={reset}>Reset preset</button>
      </div>
    </div>}
  </section>
}
