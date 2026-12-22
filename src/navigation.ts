type Direction = 'up' | 'down' | 'left' | 'right'
type Rect = Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>

// Prefer the same row or column over a nearby diagonal. When no controls
// line up, fall back to the nearest control in the requested half-plane.
export function nextIndex(rects: Rect[], index: number, direction: Direction | 'secondary') {
  if (!rects.length) return -1
  if (!rects[index]) return 0
  if (direction === 'secondary') return (index + 1) % rects.length
  const horizontal = direction === 'left' || direction === 'right'
  const sign = direction === 'left' || direction === 'up' ? -1 : 1
  const origin = rects[index]
  let best = index
  let score = Infinity
  rects.forEach((rect, i) => {
    const x = rect.left - origin.left + (rect.width - origin.width) / 2
    const y = rect.top - origin.top + (rect.height - origin.height) / 2
    const forward = sign * (horizontal ? x : y)
    if (forward <= 2) return
    const sideways = Math.abs(horizontal ? y : x)
    const overlap = horizontal ? (origin.height + rect.height) / 2 : (origin.width + rect.width) / 2
    const distance = forward + sideways * 1.5 + Math.max(0, sideways - overlap) * 2
    if (distance < score) {
      best = i
      score = distance
    }
  })
  return best
}

export function controlsIn(scope: ParentNode) {
  return Array.from(scope.querySelectorAll<HTMLElement>('button:enabled, input:enabled'))
    .filter(el => el.getClientRects().length && getComputedStyle(el).visibility === 'visible' &&
      !el.closest('[inert], [aria-hidden="true"]'))
}

export function focusControl(target?: HTMLElement | null) {
  if (!target) return
  target.focus({ preventScroll: true })
  target.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' })
}

export function moveFocus(controls: HTMLElement[], direction: Direction | 'secondary') {
  const index = controls.findIndex(el => el === document.activeElement)
  const next = nextIndex(controls.map(el => el.getBoundingClientRect()), index, direction)
  focusControl(controls[next])
}

export function editText(text: string, key: string, maxLength: number) {
  if (key === 'Delete') return Array.from(text).slice(0, -1).join('')
  if (key === 'Clear') return ''
  const next = text + (key === 'Space' ? ' ' : key)
  return next.length <= maxLength ? next : text
}
