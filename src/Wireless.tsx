import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Bluetooth, Wifi, RefreshCw, Lock, ChevronRight } from 'lucide-react'
import ControllerKeyboard from './ControllerKeyboard'
import { focusControl } from './navigation'

type Choice = { action: WirelessAction; label: string; name: string; id?: string; password?: boolean }
export default function Wireless({ kind, back, network }: {
  kind: 'wifi' | 'bluetooth'; back: () => void; network?: string
}) {
  const wifi = kind === 'wifi'
  const title = wifi ? 'Wi-Fi' : 'Bluetooth'
  const [data, setData] = useState<WirelessStatus>({})
  const [busy, setBusy] = useState('')
  const [message, setMessage] = useState('')
  const [choice, setChoice] = useState<Choice>()
  const [typing, setTyping] = useState(false)
  const panel = useRef<HTMLDivElement>(null)
  const origin = useRef('')
  const ticket = useRef(0)

  async function run(action: WirelessAction, id?: string, password?: string) {
    const current = ++ticket.current
    setBusy(action === 'scan' ? 'Scanning…' : action === 'pair' ? 'Pairing…' : action === 'read' ? 'Refreshing…' : 'Applying…')
    setMessage('')
    try {
      const result = await window.launcher.wireless({ kind, action, id, password })
      if (current !== ticket.current) return
      if (result.error) {
        setMessage(result.error)
        if (action === 'read') setData({})
      } else {
        setData(result)
        if (action !== 'read') setMessage(action === 'scan' ? 'Scan complete.' : 'Settings updated.')
      }
    } catch {
      if (current === ticket.current) setMessage('Couldn’t reach wireless settings. Try refreshing.')
    } finally {
      if (current === ticket.current) setBusy('')
    }
  }
  useEffect(() => {
    void run('read')
    return () => { ticket.current++ }
  }, [kind])
  useLayoutEffect(() => {
    if (typing) return
    const root = panel.current
    if (!root || root.contains(document.activeElement)) return
    const previous = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-device]'))
      .find(button => button.dataset.device === origin.current)
    focusControl((!choice && previous) || root.querySelector('button'))
  }, [choice, typing, data, busy])

  function select(item: Choice) {
    if (busy) return
    origin.current = item.id || 'radio'
    setMessage('')
    setChoice(item)
  }
  function submit(password?: string) {
    if (!choice) return
    setTyping(false)
    setChoice(undefined)
    void run(choice.action, choice.id, password)
  }
  if (typing) return <ControllerKeyboard field="password" initial="" onClose={value => {
    if (value === undefined) setTyping(false)
    else if (!value) { setTyping(false); setMessage('Enter a Wi-Fi password.') }
    else submit(value)
  }} />
  return <div className="quick-shade" role="dialog" aria-modal="true" aria-label={title}>
    <div ref={panel} className="quick-panel wireless-panel">
      <header><h2>{title}</h2><button key={choice ? 'cancel' : 'back'} data-quick-back
        onClick={() => { if (choice) { setMessage(''); setChoice(undefined) } else back() }}>{choice ? 'Cancel' : 'Back'}</button></header>
      {choice ? <>
        <h3>{choice.label} {choice.name}?</h3>
        {choice.action === 'forget' && <p>You’ll need to set it up again to reconnect.</p>}
        {!wifi && ['disconnect', 'off', 'forget'].includes(choice.action) && <p>This may disconnect your controller. Have a USB cable or another input ready.</p>}
        {wifi && ['disconnect', 'off', 'connect', 'forget'].includes(choice.action) && <p>This may interrupt network access or downloads.</p>}
        {choice.action === 'pair' && <p>Only pair a device you recognize. Devices requiring a PIN may need Linux settings.</p>}
        <button className="wireless-confirm" onClick={() => choice.password ? setTyping(true) : submit()}>
          {choice.password ? 'Enter password' : choice.label}</button>
      </> : <>
        {wifi && network && <p>{network}</p>}
        <button data-wireless-refresh aria-disabled={!!busy} onClick={() => !busy && run('read')}><RefreshCw />Refresh</button>
        {data.enabled !== undefined && <button role="switch" data-device="radio" aria-checked={data.enabled}
          aria-disabled={!!busy} onClick={() => !busy && (data.enabled
            ? select({ action: 'off', label: 'Turn off', name: title }) : run('on'))}>
          {wifi ? <Wifi /> : <Bluetooth />}{title}<span>{data.enabled ? 'On' : 'Off'}</span></button>}
        {data.enabled && <button data-scan aria-disabled={!!busy} onClick={() => !busy && run('scan')}>
          {wifi ? 'Scan for networks' : 'Scan for devices'}<ChevronRight /></button>}
      </>}
      {(busy || message) && <p role="status">{busy || message}</p>}
      {!choice && data.enabled && <>
        <h3>{wifi ? 'Available networks' : 'Devices'}</h3>
        {!data.items?.length && <p>{wifi ? 'No networks found. Try scanning again.' : 'Put your accessory in pairing mode, then scan.'}</p>}
        {data.items?.map(item => {
          const action = item.connected ? 'disconnect' : wifi || item.paired ? 'connect' : 'pair'
          const label = action === 'disconnect' ? 'Disconnect' : action === 'pair' ? 'Pair' : 'Connect'
          return <button key={item.id} data-device={item.id} aria-disabled={!!busy}
            onClick={() => select({ action, label, name: item.name,
              id: wifi && item.connected ? data.device : item.id,
              password: wifi && !item.connected && !item.saved && ['WPA', 'WPA3'].includes(item.security || '') })}>
            {wifi && item.security !== 'Open' && <Lock />}
            <strong>{item.name}<small>{wifi ? item.signal + '% · ' + item.security + (item.saved ? ' · Saved' : '') : item.address}</small></strong>
            <span>{item.connected ? 'Connected' : label}</span></button>
        })}
      </>}
      {!choice && !!(wifi ? data.profiles?.length : data.items?.some(i => i.paired)) && <>
        <h3>{wifi ? 'Saved networks' : 'Paired devices'}</h3>
        {(wifi ? data.profiles : data.items?.filter(i => i.paired))?.map(item =>
          <button key={item.id} data-device={'forget-' + item.id} aria-disabled={!!busy}
            onClick={() => select({ action: 'forget', label: 'Forget', name: item.name, id: item.id })}>
            <strong>{item.name}</strong><span>Forget</span></button>)}
      </>}
    </div>
  </div>
}
