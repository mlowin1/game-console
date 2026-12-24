import { useEffect, useRef, useState } from 'react'

type Props = { source: GameSource; retry?: () => void; reset: () => Promise<void> }

export function GameRecovery({ source, retry, reset }: Props) {
  const [open, setOpen] = useState(false)
  const [report, setReport] = useState<RecoveryReport | null>(null)
  const [confirmation, setConfirmation] = useState<RecoveryAction>()
  const [busy, setBusy] = useState(false)
  const version = useRef(0)
  const toggle = useRef<HTMLButtonElement>(null)
  const id = source.source_id
  const method = source.launch_method ?? source.store
  const steam = method === 'steam'
  const ea = method === 'ea'
  const check = steam || ea || method === 'epic' || (method === 'gog' && source.launch_target === 'linux')

  useEffect(() => {
    if (!open) return
    let live = true
    let timer: ReturnType<typeof setTimeout>
    async function poll() {
      const current = version.current
      try {
        const value = await window.launcher.recoverGame(id, 'status')
        if (!live || current !== version.current) return
        if (value && (value.working || version.current === 0)) setReport(value)
        else if (value && !busy) setReport(old => old?.working ? value : old)
        if (value?.working || busy) timer = setTimeout(poll, 700)
      } catch { /* The action itself reports failures. */ }
    }
    void poll()
    return () => { live = false; clearTimeout(timer) }
  }, [open, id, busy])

  const working = busy || report?.working
  async function run(action: RecoveryAction) {
    if (working) return
    version.current++
    setBusy(true)
    setConfirmation(undefined)
    try {
      const result = await window.launcher.recoverGame(id, action)
      if (action === 'reset') await reset()
      setReport(result)
    } catch {
      setReport({ message: 'Could not start. Check that games and transfers are idle and this edition is still installed.' })
    } finally {
      version.current++
      setBusy(false)
    }
  }

  function confirm(action: RecoveryAction) {
    if (working) return
    setConfirmation(action)
  }
  function dismiss() {
    setConfirmation(undefined)
    toggle.current?.focus()
  }

  return <div className="compat-results game-recovery">
    <button ref={toggle} className="repair-toggle" aria-expanded={open}
      onClick={() => { setOpen(!open); setConfirmation(undefined) }}>Repair &amp; recovery</button>
    {open && <div className="recovery-body">
      {confirmation ? <>
        <p>{confirmation === 'reset'
          ? 'Clear this edition’s FinalForm compatibility, performance and monitoring overrides? Saves and store settings stay unchanged.'
          : 'Verification or repair may download files and replace mods. Back up modified files first.'}</p>
        <div className="compat-results">
          <button key="cancel" autoFocus className="recovery-cancel" onClick={dismiss}>Cancel</button>
          <button key="accept" className="recovery-confirm" onClick={() => { toggle.current?.focus(); void run(confirmation) }}>
            {confirmation === 'reset' ? 'Clear overrides' : steam ? 'Continue in Steam' : 'Repair Epic files'}</button>
        </div>
      </> : <>
        <small>{ea ? 'Open the EA library, then choose Manage → Repair.' :
          'Try one launch without FinalForm overrides. Saved choices stay intact.'}
          {steam && ' Steam Launch Options still apply.'}
          {!check && ' Full file verification is unavailable for this edition.'}</small>
        <div className="compat-results">
          <button className="diagnose-game" aria-disabled={working} onClick={() => run('diagnose')}>Diagnose launch</button>
          {check && <button className="verify-game" aria-disabled={working}
            onClick={() => steam ? confirm('verify') : run('verify')}>{ea ? 'Open EA app' : 'Verify files'}</button>}
          {report?.repairable && <button onClick={() => confirm('repair')}>Repair Epic files</button>}
          {!ea && retry && <button aria-disabled={working} onClick={() => !working && retry()}>Play with defaults once</button>}
          {!ea && <button className="reset-edition" aria-disabled={working} onClick={() => confirm('reset')}>Reset all overrides</button>}
        </div>
        <p role="status">{working && !report?.working ? 'Working…' : report?.message}</p>
      </>}
    </div>}
  </div>
}
