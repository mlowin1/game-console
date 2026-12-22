import { useLayoutEffect, useRef, useState } from 'react'
import { editText, focusControl } from './navigation'

type Props = {
  field: 'search' | 'profile'
  initial: string
  onClose: (value?: string) => void
}

export default function ControllerKeyboard({ field, initial, onClose }: Props) {
  const [draft, setDraft] = useState(initial)
  const [upper, setUpper] = useState(false)
  const first = useRef<HTMLButtonElement>(null)
  const search = field === 'search'
  const limit = search ? 128 : 32
  const submit = search ? 'Search' : 'Save'
  const keys = [..."1234567890qwertyuiopasdfghjkl'zxcvbnm.-_", 'Shift', 'Space', 'Delete', 'Clear', submit]

  useLayoutEffect(() => { focusControl(first.current) }, [])

  return (
    <div className="pad-overlay" role="dialog" aria-modal="true" aria-labelledby="pad-title">
      <div className="pad-panel">
        <div className="pad-heading">
          <h2 id="pad-title">{search ? 'Search your games' : 'Display name'}</h2>
          <button onClick={() => onClose()}>Cancel</button>
        </div>
        <div className="pad-entry">
          <output aria-live="polite">{draft || ' '}</output>
          <span>{draft.length} / {limit}</span>
        </div>
        <div className="pad-keys">
          {keys.map(key => {
            const label = upper && key.length === 1 ? key.toUpperCase() : key
            return <button key={key} ref={key === 'q' ? first : undefined}
              aria-pressed={key === 'Shift' ? upper : undefined}
              className={key === submit ? 'pad-accept' : undefined}
              onClick={() => {
                if (key === submit) onClose(draft)
                else if (key === 'Shift') setUpper(value => !value)
                else setDraft(value => editText(value, label, limit))
              }}>{label}</button>
          })}
        </div>
        <p>D-pad to move · Select to type · Back to cancel</p>
      </div>
    </div>
  )
}
