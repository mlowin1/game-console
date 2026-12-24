import { useLayoutEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, Lock, Delete, Search, UserRound } from 'lucide-react'
import { editDraft, focusControl } from './navigation'
import { cue } from './feedback'

type Props = {
  field: 'search' | 'profile' | 'password'
  initial: string
  onClose: (value?: string) => void
}

const letters = ["1234567890", "qwertyuiop", "asdfghjkl'", "zxcvbnm.-_"]
const symbols = ["1234567890", "!@#$%^&*()", "[]{}<>:;?+", '=~|/.,-_"\\']

export default function ControllerKeyboard({ field, initial, onClose }: Props) {
  const [{ text, cursor }, setDraft] = useState({ text: initial, cursor: initial.length })
  const [upper, setUpper] = useState(false)
  const [special, setSpecial] = useState(false)
  const first = useRef<HTMLButtonElement>(null)
  const caret = useRef<HTMLElement>(null)
  const search = field === 'search'
  const secret = field === 'password'
  const display = secret ? '•'.repeat(text.length) : text
  const limit = search ? 128 : secret ? 64 : 32
  const submit = search ? 'Search' : secret ? 'Connect' : 'Save'
  const layout = (special ? symbols : letters).join('')
  const keys = [...layout, special ? 'ABC' : 'Symbols', 'Shift', 'Space', 'Delete', 'Clear', submit]
  const edit = (key: string) => setDraft(old => editDraft(old, key, limit))

  useLayoutEffect(() => { focusControl(first.current) }, [])
  useLayoutEffect(() => {
    caret.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [text, cursor])

  function press(key: string) {
    if (key === submit) onClose(text)
    else if (key === 'Symbols' || key === 'ABC') setSpecial(!special)
    else if (key === 'Shift') { setUpper(!upper); setSpecial(false) }
    else edit(key)
  }

  return (
    <div className="pad-overlay" role="dialog" aria-modal="true" aria-labelledby="pad-title"
      onKeyDown={event => {
        if (event.altKey || event.metaKey || event.ctrlKey || event.nativeEvent.isComposing) return
        const key = event.key
        if (key === 'Backspace' || key === 'Delete' || key.length === 1) {
          event.preventDefault()
          cue('type')
          edit(key === 'Backspace' ? 'Delete' : key === 'Delete' ? 'ForwardDelete' : key)
        }
      }}>
      <div className="pad-panel">
        <div className="pad-heading">
          <h2 id="pad-title">{search ? <Search /> : secret ? <Lock /> : <UserRound />}{search ? 'Search your games' : secret ? 'Wi-Fi password' : 'Display name'}</h2>
          <button onClick={() => onClose()}>Cancel</button>
        </div>
        <div className="pad-entry">
          <button data-edit="previousTab" aria-label="Move cursor left" onClick={() => edit('Previous')}><ArrowLeft /></button>
          <output aria-live="polite">{display.slice(0, cursor)}<i ref={caret} />{display.slice(cursor)}</output>
          <span>{text.length} / {limit}</span>
          <button data-edit="nextTab" aria-label="Move cursor right" onClick={() => edit('Next')}><ArrowRight /></button>
        </div>
        <div className="pad-keys">
          {keys.map((key, index) => {
            const label = upper && key.length === 1 ? key.toUpperCase() : key
            return <button key={index} ref={index === 10 ? first : undefined}
              data-edit={key === 'Delete' ? 'secondary' : key === 'Space' ? 'triangle' : undefined}
              data-pad-left={index < 40 && index % 10 === 0 ? '.pad-keys button:nth-child(' + (index + 10) + ')' : undefined}
              data-pad-right={index < 40 && index % 10 === 9 ? '.pad-keys button:nth-child(' + (index - 8) + ')' : undefined}
              aria-pressed={key === 'Shift' ? upper && !special : undefined}
              className={key === submit ? 'pad-accept' : undefined}
              onClick={() => press(label)}>{key === 'Delete' && <Delete size={17} />}{label}</button>
          })}
        </div>
        <p>L1 / R1  Move cursor　 ·　 △  Space　 ·　 □  Delete　 ·　 Options  {submit}　 ·　 ◯  Cancel</p>
      </div>
    </div>
  )
}
