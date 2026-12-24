import { useRef, useState } from 'react'
import { Archive, Cloud, RotateCcw } from 'lucide-react'

const size = (bytes: number) => bytes < 1024 ? bytes + ' B' :
  bytes < 1048576 ? (bytes / 1024).toFixed(1) + ' KiB' : (bytes / 1048576).toFixed(1) + ' MiB'
const time = (date: number) => new Date(date).toLocaleString()

export function GameSaves({ id }: { id: number }) {
  const [open, setOpen] = useState(false)
  const [state, setState] = useState<SaveStatus>()
  const [working, setWorking] = useState<SaveAction>()
  const [error, setError] = useState('')
  const [selected, setSelected] = useState(0)
  const [confirm, setConfirm] = useState<SaveBackup>()
  const toggle = useRef<HTMLButtonElement>(null)
  const items = state?.backups ?? []
  const item = items[selected]

  async function request(action: SaveAction, backup?: string) {
    if (working) return
    setWorking(action)
    setError('')
    try {
      const result = await window.launcher.gameSaves(id, action, backup)
      setState(result)
      setSelected(0)
    } catch (err) {
      const message = String(err)
      setError(/busy/i.test(message) ? 'Finish games, downloads and other file operations first.'
        : /ENOSPC/.test(message) ? 'Free up disk space and try again.'
        : /integrity|Backup changed|Unknown backup/.test(message) ? 'Backup unavailable or damaged. Choose another backup.'
        : /Unsafe|ELOOP/.test(message) ? 'Cannot safely access this folder. Check for links or unsupported files.'
        : /size limit/.test(message) ? 'Save folders larger than 2 GiB are unsupported.'
        : 'Save operation failed. Refresh and check the game drive and permissions.')
    } finally { setWorking(undefined) }
  }
  function dismiss() {
    setConfirm(undefined)
    toggle.current?.focus()
  }
  return <div className="compat-results save-manager">
    <button ref={toggle} className="save-toggle" aria-expanded={open} onClick={() => {
      if (working) return
      setOpen(!open)
      setConfirm(undefined)
      if (!open) void request('read')
    }}><Archive size={16} /> Manage saves</button>
    {open && <div className="save-body">
      {state && <>
        <header><strong>{state.label ?? 'Local saves'}</strong>
          {state.label && <span>{state.count} files · {size(state.bytes ?? 0)}</span>}</header>
        {state.latest ? <small>Last changed {time(state.latest)}</small> : state.label && <small>No local files yet. Play and save first.</small>}
        <p><Cloud size={17} />{state.cloud}</p>
      </>}
      {confirm ? <div className="save-warning">
        <strong>Restore the backup from {time(confirm.created)}?</strong>
        <p>Matching files will be replaced. Other slots stay in place. FinalForm backs up existing saves first.
          Close the game and finish cloud sync before restoring. Your store may sync the restored files.</p>
        <div className="compat-results">
          <button autoFocus key="cancel" className="save-cancel" onClick={dismiss}>Cancel</button>
          <button key="accept" className="save-accept" onClick={() => {
            dismiss()
            void request('restore', confirm.id)
          }}>Confirm restore</button>
        </div>
      </div> : <>
        <div className="compat-results">
          {Boolean(state?.count) && <button className="save-backup" aria-disabled={!!working}
            onClick={() => request('backup')}>Back up now</button>}
          <button aria-disabled={!!working} onClick={() => request('read')}>Refresh saves</button>
        </div>
        {item && <div className="save-history">
          <strong>{item.safety ? 'Safety backup' : 'Local backup'} · {selected+1} of {items.length}</strong>
          <small>{time(item.created)} · {item.count} files · {size(item.bytes)}</small>
          <div className="compat-results">
            {items.length > 1 && <button className="save-next" onClick={() => {
              if (!working) setSelected((selected+1) % items.length)
            }}>Next backup</button>}
            <button className="save-restore" aria-disabled={!!working} onClick={() => {
              if (!working) setConfirm(item)
            }}><RotateCcw size={15} /> Restore</button>
          </div>
        </div>}
        {state?.label && <small>Backups stay on this device in FinalForm’s save-backups folder.</small>}
      </>}
      <p role="status">{working === 'read' ? 'Checking local saves…' : working === 'backup' ? 'Copying and verifying…'
        : working === 'restore' ? 'Restoring files…' : error || state?.message}</p>
    </div>}
  </div>
}
