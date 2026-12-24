import { useEffect, useRef, useState } from 'react'
import { Power } from 'lucide-react'

export function useIdlePower() {
  const [minutes, setMinutes] = useState<number | null>(null)
  const [vmware, setVMware] = useState(false)
  const [failed, setFailed] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [seconds, setSeconds] = useState(0)
  const warned = useRef(false)
  const generation = useRef(0)
  const last = useRef(0)

  useEffect(() => {
    window.launcher.powerConfig().then(state => {
      setVMware(state.vmware)
      setMinutes(state.minutes)
      setFailed(state.failed)
    }).catch(() => setError('Sleep settings unavailable.'))
  }, [])

  function activity() {
    const cancel = warned.current
    if (!minutes || failed) return false
    generation.current++
    if (cancel || Date.now() - last.current >= 500) {
      last.current = Date.now()
      window.launcher.powerActivity()
    }
    warned.current = false
    setSeconds(0)
    return cancel
  }

  useEffect(() => {
    if (!minutes || failed) return
    let checking = false
    const poll = async () => {
      if (!document.hasFocus() || document.querySelector('[role=dialog], input:focus, textarea:focus')) {
        activity()
        return
      }
      if (checking) return
      checking = true
      const ticket = generation.current
      try {
        const remaining = await window.launcher.powerPoll()
        if (generation.current !== ticket) return
        warned.current = remaining > 0
        setSeconds(Math.max(remaining, 0))
        if (remaining < 0) setFailed(true)
      } catch { activity() }
      finally { checking = false }
    }
    function interact(event: Event) {
      if (activity() && event.type === 'keydown') {
        event.preventDefault()
        event.stopImmediatePropagation()
      }
    }
    const events = ['keydown', 'pointerdown', 'pointermove', 'wheel', 'blur', 'focus']
    events.forEach(name => window.addEventListener(name, interact, true))
    const timer = setInterval(poll, 1000)
    return () => {
      generation.current++
      clearInterval(timer)
      events.forEach(name => window.removeEventListener(name, interact, true))
    }
  }, [minutes, failed])

  async function save(value: number) {
    if (saving) return
    setSaving(true)
    setError('')
    try {
      const config = await window.launcher.powerConfig(value)
      setMinutes(config.minutes)
      setFailed(config.failed)
    } catch { setError('Couldn’t set the timer. Check Linux sleep permissions.') }
    finally { setSaving(false) }
  }

  const settings = <div className="setting-row sleep-row">
    <span className="setting-icon"><Power size={18} /></span>
    <div><strong>Automatic sleep</strong>
      <p>{vmware ? 'Off in VMware to prevent the virtual machine from freezing.' : error || (failed ? 'Sleep failed. Choose a timer to try again.' :
        'After inactivity in FinalForm. Games, transfers and open dialogs pause the timer.')}</p>
    </div>
    {!vmware && <div className="segmented-control" aria-label="Automatic sleep">
      {[0, 15, 30, 60, 120].map(value => <button key={value} data-controller-focus
        className={minutes === value ? 'selected' : ''} aria-pressed={minutes === value}
        aria-disabled={saving} onClick={() => save(value)}>
        {value === 0 ? 'Off' : value < 60 ? value + ' min' : value / 60 + ' h'}</button>)}
    </div>}
  </div>
  const warning = seconds > 0 && <div className="sleep-warning" role="status">
    <Power size={24} /><div><strong>Sleeping in {seconds} seconds</strong>
    <p>Press a button or move the pointer to stay awake.</p></div></div>
  return { settings, warning, activity }
}
