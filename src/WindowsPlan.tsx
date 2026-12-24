import { useState } from 'react'
import { Bookmark, BookmarkCheck, Monitor } from 'lucide-react'
import './WindowsPlan.css'

const filters = {
  candidates: 'Candidates', required: 'Windows required', restricted: 'Linux blocked',
  review: 'Review', builds: 'Windows-only builds', saved: 'Saved',
}
const hints = {
  candidates: 'Games marked Windows required, flagged for Linux issues or saved by you. Play still uses Linux.',
  required: 'You marked these editions Windows required on this console.',
  restricted: 'Anti-cheat reports indicate a Linux block. Check which game modes are affected.',
  review: 'Linux issues were reported. Check the edition before deciding whether it needs Windows.',
  builds: 'Steam lists only Windows for these releases. Proton may still run them on Linux.',
  saved: 'Your shortlist for a future Windows installation. Removing a game here leaves its Linux settings unchanged.',
}
export type PlanFilter = keyof typeof filters

export function planMatch(game: Game, store: string, filter: PlanFilter) {
  return game.windows?.find(plan => {
    if (['steam','epic','gog','ea'].includes(store) && plan.target.store !== store) return false
    if (store === 'installed' && !plan.installed) return false
    if (filter === 'saved') return plan.saved
    if (filter === 'builds') return plan.platforms === 'windows'
    if (filter === 'candidates') return plan.saved || plan.category
    return plan.category === filter
  })
}

export function PlanFilters({ value, games, store, choose }: {
  value: PlanFilter; games: Game[]; store: string; choose: (value: PlanFilter) => void
}) {
  const keys = Object.keys(filters) as PlanFilter[]
  return <div className="windows-filters">
    <div className="compat-filters" role="group" aria-label="Windows plan filters">
      {keys.map((key,i) => <button key={key} data-plan={key} data-controller-focus
        data-pad-left={i ? '[data-plan="' + keys[i-1] + '"]' : undefined}
        data-pad-right={i+1 < keys.length ? '[data-plan="' + keys[i+1] + '"]' : undefined}
        data-pad-up=".windows-toggle" data-pad-down=".filter-tab.active"
        aria-pressed={key === value} onClick={() => choose(key)}>
        {filters[key]}<span>{games.filter(game => planMatch(game, store, key)).length}</span>
      </button>)}
    </div>
    <p>{hints[value]}</p>
  </div>
}

export function PlanLabel({ plan, filter }: { plan: WindowsEdition; filter: PlanFilter }) {
  return <span className="plan-label">
    {plan.saved && <BookmarkCheck size={15} />}
    {filter === 'builds' ? 'Windows build' : plan.category ? filters[plan.category] : 'Saved'}
  </span>
}

export function EditionPlan({ source }: { source: GameSource }) {
  const [working, setWorking] = useState(false)
  const [error, setError] = useState(false)
  const plan = source.windows
  if (!plan) return null
  const { saved, target, category, platforms } = plan
  const Icon = saved ? BookmarkCheck : Bookmark
  const reason = category === 'required' ? 'You marked this edition Windows required.'
    : category === 'restricted' ? 'A Linux anti-cheat block is reported. Check the affected modes before switching.'
    : category === 'review' ? 'Linux issues are reported. Windows may be an option, but the requirement is unconfirmed.'
    : platforms === 'windows' ? 'Steam lists a Windows-only build. It may run through Proton.'
    : platforms?.includes('linux') ? 'Steam lists a Linux build for this edition.'
    : 'No confirmed Windows requirement for this edition.'
  return <div className="edition-plan">
    <div className="compat-results">
      <Monitor size={18} /><strong>Windows plan</strong>
      <button data-windows-source={source.source_id} data-controller-focus aria-pressed={saved} aria-disabled={working}
        onClick={async () => {
          if (working) return
          setWorking(true)
          setError(false)
          try { await window.launcher.saveWindowsPlan(source.source_id, !saved) }
          catch { setError(true) }
          finally { setWorking(false) }
        }}><Icon size={16} />{saved ? 'Remove from plan' : 'Add to plan'}</button>
    </div>
    <div>{reason}</div>
    {platforms && <small>Steam platforms · {platforms.split(',').map(key => key === 'mac' ? 'macOS' :
      key === 'linux' ? 'Linux' : 'Windows').join(' / ')}{plan.checked && ' · ' + plan.checked.slice(0,10)}</small>}
    {(saved || category) && <small>Future setup · Check {target.client} support, install the Windows edition and confirm save transfer.
      Windows launching is unavailable. Play stays on Linux.</small>}
    <small role="status">{error ? 'Could not update the plan. Try again.' : working ? 'Saving…' : ''}</small>
  </div>
}
