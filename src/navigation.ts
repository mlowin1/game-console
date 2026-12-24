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

// Some rows span the entire screen. Prefer their explicit neighbors when
// visible and enabled in this scope, otherwise use spatial navigation.
export function controlIndex(controls: HTMLElement[], rects: Rect[], index: number, direction: Direction | 'secondary') {
  const current = controls[index]
  const grid = current?.closest?.('.library-all-section .hub-game-grid')
  if (grid && (direction === 'up' || direction === 'down')) {
    const columns = getComputedStyle(grid).gridTemplateColumns.split(' ').length
    const at = Array.prototype.indexOf.call(grid.children, current)
    const row = at + (direction === 'up' ? -columns : columns)
    if (row < 0) return controls.findIndex(el => el.matches('.filter-tab.active'))
    if (row < grid.children.length) return controls.indexOf(grid.children[row] as HTMLElement)
    if (Math.floor(at / columns) < Math.floor((grid.children.length - 1) / columns))
      return controls.indexOf(grid.lastElementChild as HTMLElement)
    return index
  }
  const selector = controls[index]?.getAttribute('data-pad-' + direction)
  if (selector) {
    const target = controls.findIndex(el => el.matches(selector))
    if (target >= 0) return target
  }
  return nextIndex(rects, index, direction)
}

export function moveFocus(controls: HTMLElement[], direction: Direction | 'secondary') {
  const index = controls.findIndex(el => el === document.activeElement)
  const next = controlIndex(controls, controls.map(el => el.getBoundingClientRect()), index, direction)
  const current = controls[index]
  const page = current?.closest<HTMLElement>('.hub-page, .hub-details')
  const target = controls[next]
  if (direction === 'up' && page && (target === current || target?.closest('.hub-topbar') ||
      target?.closest('.library-toolbar') || target === controlsIn(page)[0])) {
    page.scrollTo({ top: 0, behavior: 'instant' })
  }
  focusControl(target)
}

type Draft = { text: string; cursor: number }
const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' })

// Keep the cursor on a visible character boundary, including joined emoji.
export function editDraft({ text, cursor }: Draft, key: string, maxLength: number): Draft {
  const boundaries = Array.from(graphemes.segment(text), part => part.index)
  const previous = boundaries.filter(i => i < cursor).at(-1) ?? 0
  const next = boundaries.find(i => i > cursor) ?? text.length
  if (key === 'Previous') return { text, cursor: previous }
  if (key === 'Next') return { text, cursor: next }
  if (key === 'Clear') return { text: '', cursor: 0 }
  if (key === 'Delete') return { text: text.slice(0, previous) + text.slice(cursor), cursor: previous }
  if (key === 'ForwardDelete') return { text: text.slice(0, cursor) + text.slice(next), cursor }
  const insert = key === 'Space' ? ' ' : key
  const value = text.slice(0, cursor) + insert + text.slice(cursor)
  if (value.length > maxLength) return { text, cursor }
  const end = cursor + insert.length
  const boundary = Array.from(graphemes.segment(value), part => part.index).find(i => i >= end)
  return { text: value, cursor: boundary ?? value.length }
}

export function editText(text: string, key: string, maxLength: number) {
  return editDraft({ text, cursor: text.length }, key, maxLength).text
}
