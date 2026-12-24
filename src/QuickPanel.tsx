import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { AudioPanel, DisplayPanel } from './AudioDisplay'
import Wireless from './Wireless'
import { AudioLines, Bluetooth, ChevronRight, Gamepad2, Gauge, LogOut, Monitor, Moon, Power, RotateCw, Settings, Volume2, VolumeX, Wifi, X } from 'lucide-react'
import { ConsoleClock } from './ConsoleChrome'
import { Portrait } from './Players'
import { focusControl } from './navigation'

const standardPowers = [
  { id: 'suspend', name: 'Sleep', icon: Moon },
  { id: 'reboot', name: 'Restart', icon: RotateCw },
  { id: 'poweroff', name: 'Shut down', icon: Power },
]
const modeNames: Record<string, string> = { balanced: 'Balanced', performance: 'Performance', 'power-saver': 'Power Saver' }

export function QuickPanel({ name, avatar, controller, close, switchPlayer, settings }: {
  name: string; avatar: number; controller: string; close: () => void; switchPlayer: () => void
  settings: (tab: 'account' | 'controller') => void
}) {
  const [status, setStatus] = useState<QuickStatus>()
  const [page, setPage] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const previous = useRef('')
  const sequence = useRef(0)
  const panel = useRef<HTMLDivElement>(null)
  const powers = status?.session
    ? [...standardPowers, { id: 'logout', name: 'Exit session', icon: LogOut }]
    : standardPowers
  const power = powers.find(p => p.id === page)
  const sleepProtected = power?.id === 'suspend' && status?.vmware
  const unavailable = power && (sleepProtected
    ? 'Sleep is disabled in VMware to prevent the virtual machine from freezing.'
    : !status && power.id === 'suspend' ? 'Checking sleep availability…'
    : status?.powerBusy
    ? 'Finish games and transfers or pause the install queue first.'
    : status?.power?.[power.id] === false ? 'Linux cannot perform this action without extra permissions.' : '')
  useEffect(() => {
    if (busy) return
    const refresh = async () => {
      const ticket = ++sequence.current
      try {
        const result = await window.launcher.quickStatus()
        if (ticket === sequence.current) setStatus(result)
      } catch { if (ticket === sequence.current) setError('Couldn’t read system settings.') }
    }
    void refresh()
    const timer = setInterval(refresh, 10000)
    return () => { sequence.current++; clearInterval(timer) }
  }, [busy])

  useLayoutEffect(() => {
    const target = page ? 'button' : previous.current ? '[data-row="' + previous.current + '"]' : '.volume-row'
    focusControl(panel.current?.querySelector<HTMLElement>(target))
    previous.current = page
  }, [page])

  async function change(action: string, value?: string | number) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      setStatus(await window.launcher.changeQuick(action, value))
      if (action !== 'volume' && action !== 'mute') setPage('')
    } catch (e) {
      setError(String(e).includes('Finish games') ? 'Finish games and transfers first.'
        : value === 'logout' ? 'Couldn’t end the console session.'
        : value === 'reboot' ? 'Linux could not restart the console. Check restart permissions and open apps.'
        : action === 'power' ? 'Linux declined the request. Check permissions and open apps.'
        : 'Couldn’t change this setting. Check system permissions.')
    } finally { setBusy(false) }
  }
  const volume = status?.volume
  const audio = status?.outputs.find(item => item.active)
  const networks = status?.network.map(n => n === 'wifi' ? 'Wi-Fi' : n === 'ethernet' ? 'Ethernet' : n)
  const go = (next: string) => { setError(''); setPage(next) }
  if (page === 'output') return <AudioPanel back={() => { go(''); void window.launcher.quickStatus().then(setStatus).catch(() => {}) }} />
  if (page === 'display') return <DisplayPanel back={() => go('')} />
  if (page === 'network' || page === 'bluetooth') return <Wireless
    kind={page === 'network' ? 'wifi' : 'bluetooth'} back={() => go('')}
    network={networks?.length ? 'Connected via ' + networks.join(', ') : 'No active network detected.'} />
  return <div className="quick-shade"  role="dialog" aria-modal="true" aria-label="Quick settings"
    onClick={e => { if (e.target === e.currentTarget) close() }}>
    <div className="quick-panel" ref={panel}>
      {!page ? <>
        <header><h2>Quick settings</h2><ConsoleClock />
          <button className="quick-player" data-pad-left="[data-volume]" data-pad-down=".volume-row" aria-label="Switch profile" onClick={switchPlayer}><Portrait avatar={avatar} />{name}</button>
        </header>
        <div className="volume-control">
        <button className="volume-row" data-pad-up=".quick-player" data-pad-down="[data-row=output]" data-pad-left=".volume-row" data-pad-right=".volume-row" aria-label="Volume" aria-pressed={status?.muted}
          onClick={() => volume != null && change('mute')}>
          {status?.muted ? <VolumeX /> : <Volume2 />}Volume
          <meter min="0" max="100" value={volume ?? 0} />
          <span>{volume == null ? '—' : (status?.muted ? 'Muted' : volume + '%')}</span>
        </button>

          {[-5, 5].map(step => <button key={step} aria-label={step > 0 ? 'Volume up' : 'Volume down'} data-volume={step} onClick={() => {
            if (volume != null) void change('volume', Math.max(0, Math.min(100, volume + step)))
          }}>{step > 0 ? '+' : '−'}</button>)}
        </div>
        <button data-row="output" data-pad-up=".volume-row" data-pad-down="[data-row=display]" onClick={() => go('output')}><AudioLines />Audio<span>{audio?.label ?? 'Default'}</span><ChevronRight /></button>
        <button data-row="display" onClick={() => go('display')}><Monitor />Display<span>Resolution · Hz</span><ChevronRight /></button>
        <button data-row="network" onClick={() => go('network')}><Wifi />Wi-Fi<span>{networks?.join(', ') || 'Unavailable'}</span><ChevronRight /></button>
        <button data-row="bluetooth" onClick={() => go('bluetooth')}><Bluetooth />Bluetooth<span>Manage devices</span><ChevronRight /></button>
        <button onClick={() => settings('controller')}><Gamepad2 />Controller<span>{status?.battery != null ? status.battery + '%' : controller}</span><ChevronRight /></button>
        <button data-row="mode" onClick={() => go('mode')}><Gauge />Performance<span>{modeNames[status?.mode ?? ''] ?? 'Unavailable'}</span><ChevronRight /></button>
        <button className="all-settings" data-pad-down="[data-row=reboot]" onClick={() => settings('account')}><Settings />All settings<ChevronRight /></button>
        <div className="power-row">{powers.map(({ id, icon: Icon, name }) =>
          <button key={id} data-row={id} data-pad-up=".all-settings" data-pad-down="[data-quick-back]" onClick={() => go(id)}><Icon />{id === 'suspend' && status?.vmware ? 'Sleep (off)' : name}</button>)}</div>
        <footer>← → Volume · ✕ Mute on volume row <button data-quick-back onClick={close}><X /> Close</button></footer>
      </> : <>
        <h2>{sleepProtected ? 'Sleep unavailable' : power ? power.name + '?' : 'Performance'}</h2>
        <button data-quick-back onClick={() => go('')}>{power ? 'Cancel' : 'Back'}</button>
        {power && <>
          {unavailable ? <p role="status">{unavailable}</p> : power.id === 'logout'
            ? <p>Close FinalForm and return to Linux sign-in. Save your progress first.</p>
            : <p>{power.id === 'suspend' ? 'Pause the console. Use the power button or a supported wake device to resume.' : 'This affects the whole console. Save your progress first.'}</p>}
          {!sleepProtected && <button className="confirm-power" disabled={!!unavailable} aria-disabled={busy} onClick={() => change('power', power.id)}>{busy ? 'Requesting…' : power.name}</button>}
        </>}
        {page === 'mode' && (status?.modes.length ? status.modes.map(mode =>
          <button key={mode} aria-pressed={mode === status.mode} onClick={() => change('mode', mode)}>{modeNames[mode]}</button>) : <p>No performance profiles detected.</p>)}
      </>}
      {error && <p role="alert">{error}</p>}
    </div>
  </div>
}
