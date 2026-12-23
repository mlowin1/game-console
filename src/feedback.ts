import { useEffect, useLayoutEffect, useState } from 'react'

const tones = {
  move: [620], type: [830], select: [523, 784], back: [494, 330],
  tab: [392, 587], boot: [262, 392, 523, 659],
}
const levels = [0, 0.025, 0.055, 0.09]
export const levelLabels = ['Off', 'Low', 'Medium', 'High']
const saved = Number(localStorage.getItem('finalform.sound') ?? '1')
let level = Number.isInteger(saved) && saved >= 0 && saved < levels.length ? saved : 1
let audio: AudioContext | undefined
let last = -Infinity

// Short envelopes avoid clicks. Never replay a backlog after an audio device wakes.
export function cue(kind: keyof typeof tones) {
  if (!level || typeof AudioContext === 'undefined' || document.hidden) return
  const now = performance.now()
  if ((kind === 'move' || kind === 'type') && now - last < 45) return
  last = now
  try {
    audio ??= new AudioContext()
    if (audio.state === 'suspended') {
      void audio.resume().then(() => {
        if (audio?.state === 'running' && last === now && performance.now() - now < 350) {
          last = -Infinity
          cue(kind)
        }
      }).catch(() => {})
      return
    }
    const intro = kind === 'boot'
    const short = kind === 'move' || kind === 'type'
    const duration = intro ? .75 : short ? .065 : .16
    for (const [i, hz] of tones[kind].entries()) {
      const start = audio.currentTime + i * (intro ? .155 : .05)
      const note = audio.createOscillator()
      const envelope = audio.createGain()
      note.frequency.value = hz
      envelope.gain.setValueAtTime(0, start)
      envelope.gain.linearRampToValueAtTime(levels[level] * (short ? .55 : 1), start + (intro ? .04 : .005))
      envelope.gain.exponentialRampToValueAtTime(.0001, start + duration)
      note.connect(envelope).connect(audio.destination)
      note.start(start)
      note.stop(start + duration)
    }
  } catch { /* The console remains usable without an audio device. */ }
}

export function useFeedback() {
  const [sound, setSound] = useState(level)
  const [reduced, setReduced] = useState(() => localStorage.getItem('finalform.reduced') === 'true')
  useLayoutEffect(() => {
    document.body.classList.toggle('reduce-motion', reduced)
  }, [reduced])
  useEffect(() => {
    function clicked(event: MouseEvent) {
      const button = (event.target as Element)?.closest('button')
      if (!button || button.matches('[data-sound-level]')) return
      if (button.matches('.pad-heading button,[data-setup-back],[data-quick-back],.back-button')) cue('back')
      else if (button.matches('.hub-nav-item,.settings-tab')) cue('tab')
      else if (button.closest('.pad-panel') && !button.matches('.pad-accept')) cue('type')
      else cue('select')
    }
    document.addEventListener('click', clicked, true)
    return () => document.removeEventListener('click', clicked, true)
  }, [])
  function cycleSound() {
    level = (level + 1) % levels.length
    setSound(level)
    cue('select')
    localStorage.setItem('finalform.sound', String(level))
  }
  function toggleMotion() {
    setReduced(!reduced)
    localStorage.setItem('finalform.reduced', String(!reduced))
  }
  return { sound, cycleSound, reduced, toggleMotion }
}
