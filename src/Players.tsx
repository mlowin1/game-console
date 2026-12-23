import { useEffect, useState } from 'react'
import { Plus, UserRound } from 'lucide-react'
import { Brand, ConsoleClock } from './ConsoleChrome'

type Player = { id: string; name: string; avatar: number; compact: boolean; favorites: number[] }
const key = 'finalform.players.v1'
const guest: Player = { id: 'guest', name: 'Guest', avatar: -1, compact: false, favorites: [] }

function loadPlayers(): Player[] {
  try {
    const saved = JSON.parse(localStorage.getItem(key) || 'null')
    if (Array.isArray(saved) && saved.length && saved.every(p => typeof p?.name === 'string'
      && typeof p.id === 'string' && Array.isArray(p.favorites))) return saved
  } catch { /* Recover the original local profile below. */ }
  let favorites: number[] = []
  try {
    const ids = JSON.parse(localStorage.getItem('finalform.favorites') || '[]')
    if (Array.isArray(ids)) favorites = ids.filter(Number.isSafeInteger)
  } catch { /* No previous favorites. */ }
  return [{ id: 'original', name: localStorage.getItem('game-console-profile') || 'Player',
    avatar: 0, compact: localStorage.getItem('game-console-compact') === 'true', favorites }]
}

export function usePlayers() {
  const [players, setPlayers] = useState(loadPlayers)
  const [visitor, setVisitor] = useState(guest)
  const [id, setId] = useState(() => localStorage.getItem('finalform.active'))
  const [error, setError] = useState(false)
  const player = id === guest.id ? visitor : players.find(p => p.id === id) ?? players[0]
  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(players))
      if (player.id !== 'guest') localStorage.setItem('finalform.active', player.id)
      setError(false)
    } catch { setError(true) }
  }, [players, player.id])

  function change(fields: Partial<Omit<Player, 'id'>>) {
    if (player.id === 'guest') setVisitor(old => ({ ...old, ...fields }))
    else setPlayers(old => old.map(p => p.id === player.id ? { ...p, ...fields } : p))
  }
  function choose(next: string) {
    if (next !== player.id) setVisitor(guest)
    setId(next)
  }
  function add(name: string) {
    const id = crypto.randomUUID()
    setPlayers(old => [...old, { ...guest, id, name, avatar: old.length % 4 }])
    choose(id)
  }
  return { players, player, change, choose, add, error }
}

export function Portrait({ avatar }: { avatar: number }) {
  return <span className={'portrait face-' + avatar} aria-hidden="true">{avatar < 0 && <UserRound />}</span>
}

export function PlayerPicker({ model, select, add, cancel }: {
  model: ReturnType<typeof usePlayers>
  select: (id: string) => void
  add: () => void
  cancel: () => void
}) {
  return <div className="player-picker" role="dialog" aria-modal="true" aria-label="Who’s playing?">
    <header><Brand /><ConsoleClock /></header>
    <h1>Who’s playing?</h1>
    <div className="player-list">
      {model.players.map(p => <button key={p.id} className="player-choice" aria-pressed={model.player.id === p.id}
        onClick={() => select(p.id)}><Portrait avatar={p.avatar} /><strong>{p.name || 'Player'}</strong></button>)}
      <button className="player-add" onClick={add}><span className="portrait"><Plus /></span>Add profile</button>
    </div>
    <button className="guest-play" onClick={() => select('guest')}>Play as guest</button>
    <p>Everyone shares games, play history and linked accounts. Guest preferences last until you switch.</p>
    <footer>✕ Select <button onClick={cancel}>◯ Back</button></footer>
  </div>
}
