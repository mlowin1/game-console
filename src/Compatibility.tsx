import { EditionPlan } from './WindowsPlan'
import { useState } from 'react'
import { BadgeCheck, CircleHelp, CirclePlay, Monitor, SlidersHorizontal, TriangleAlert } from 'lucide-react'
import './Compatibility.css'

export const ratings = {
  verified: { label: 'Verified', icon: BadgeCheck },
  playable: { label: 'Playable', icon: CirclePlay },
  setup: { label: 'Requires configuration', icon: SlidersHorizontal },
  blocked: { label: 'Unsupported', icon: TriangleAlert },
  windows: { label: 'Windows required', icon: Monitor },
  unknown: { label: 'Unknown', icon: CircleHelp },
}
export type RatingFilter = 'all' | Compatibility
export function ratingFor(game: Game, store: string = 'all') {
  return game.compat_by_store?.[store] ?? game.compat_verdict ?? 'unknown'
}

export function RatingBadge({ rating, compact = false }: { rating: Compatibility; compact?: boolean }) {
  const { icon: Icon, label } = ratings[rating]
  return <span className={compact ? 'compat-icon' : 'compat-label'} data-rating={rating} title={label}>
    <Icon aria-hidden size={17} />{!compact && label}
  </span>
}

export function CompatibilityFilters({ value, games, store, choose }: {
  value: RatingFilter; games: Game[]; store: string; choose: (rating: RatingFilter) => void
}) {
  const counts = new Map<Compatibility, number>()
  for (const game of games) {
    const key = ratingFor(game, store)
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  const keys = ['all', ...Object.keys(ratings)] as RatingFilter[]
  return <div className="compat-filters" role="group" aria-label="Linux compatibility">
    <strong>Linux</strong>
    {keys.map((key, i) =>
      <button key={key} data-compat={key} aria-pressed={key === value} data-controller-focus
        data-pad-left={i ? '[data-compat="' + keys[i - 1] + '"]' : undefined}
        data-pad-right={i < keys.length - 1 ? '[data-compat="' + keys[i + 1] + '"]' : undefined}
        data-pad-down=".filter-tab.active" data-pad-up=".windows-toggle"
        onClick={() => choose(key)}>
        {key === 'all' ? 'All' : <RatingBadge rating={key} />}
        <span>{key === 'all' ? games.length : counts.get(key) ?? 0}</span>
      </button>)}
  </div>
}

function date(value: string) {
  return new Date(value.replace(' ', 'T') + 'Z').toLocaleDateString()
}

export function CompatibilityReport({ source, store }: { source: GameSource; store: string }) {
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(false)
  const report = source.verdict ?? 'unknown'
  const local = source.local_verdict
  async function save(value: LocalVerdict | null) {
    if (saving) return
    setSaving(true)
    setError(false)
    try { await window.launcher.setCompatibility(source.source_id, value) }
    catch { setError(true) }
    finally { setSaving(false) }
  }
  return <section className="compat-report" aria-label={store + ' Linux compatibility'}>
    <header><strong>{store} · Linux</strong><RatingBadge rating={local ?? report} />
      {local && <span>Saved on this console{source.tested_at && ' · ' + date(source.tested_at)}</span>}
    </header>
    <p>{source.report_source ?? 'Community'} · {ratings[report].label}
      {source.checked_at && ' · Checked ' + date(source.checked_at)}</p>
    <div>{source.reason ?? 'No report cached yet. You can still install and test this edition.'}</div>
    <div className="compat-results" role="group" aria-label={'Your result for ' + store}>
      <strong>Your result</strong>
      {(['verified', 'setup', 'blocked', 'windows'] as LocalVerdict[]).map(key =>
        <button key={key} data-controller-focus data-result={key} aria-pressed={local === key}
          aria-disabled={saving} onClick={() => save(local === key ? null : key)}>{ratings[key].label}</button>)}
    </div>
    <small role="status">{error ? 'Unable to save. Try again.' : saving ? 'Saving…' : local
      ? 'Select your result again to clear it and use the report.'
      : 'Choose Verified only after testing this edition. Results apply to all players on this console.'}</small>
    <EditionPlan source={source} />
  </section>
}
