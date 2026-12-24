type Direction = 'up' | 'down' | 'left' | 'right'
type Rect = Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>

// Move one row at a time, even when a short row sits far to one side.
// Compare edges so a tall card cannot hide a shorter neighbor.
export function nextIndex(rects: Rect[], index: number, direction: Direction | 'secondary') {
  if (!rects.length) return -1
  if (!rects[index]) return 0
  if (direction === 'secondary') return (index + 1) % rects.length
  const horizontal = direction === 'left' || direction === 'right'
  const sign = direction === 'left' || direction === 'up' ? -1 : 1
  const origin = rects[index]
  if (!horizontal) {
    const edge = sign > 0 ? origin.top + origin.height : -origin.top
    const candidates = rects.map((rect, i) => ({
      i, gap: (sign > 0 ? rect.top : -rect.top - rect.height) - edge,
      offset: Math.abs(rect.left + rect.width / 2 - origin.left - origin.width / 2),
      width: rect.width,
    })).filter(item => item.i !== index && item.gap >= -3)
    const nearest = Math.min(...candidates.map(item => item.gap))
    const row = candidates.filter(item => item.gap <= nearest + 10)
    const rank = (item: typeof row[number]) => Math.max(0, item.offset - item.width / 2) + item.offset * 0.01
    if (row.length) return row.sort((a,b) => rank(a) - rank(b))[0].i
    return index
  }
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
  const provider=current?.closest('[data-provider]')
  if (provider && (direction==='up' || direction==='down')) {
    const step=direction==='up'?-1:1
    for(let i=index+step; controls[i]; i+=step) {
      if(provider.contains(controls[i])) continue
      if(controls[i].closest('[data-provider]')) return i
      break
    }
  }
  const shelf = current?.closest('.shop-shelf')
  if (shelf && (direction==='up' || direction==='down')) {
    const shelves = Array.from(document.querySelectorAll('.shop-shelf'))
    const other = shelves[shelves.indexOf(shelf)+(direction==='up'?-1:1)]
    if (!other) return controls.findIndex(el=>el.matches(direction==='up'?'.shop-spot':'.destination-tile'))
    const column = Array.prototype.indexOf.call(shelf.children,current)
    return controls.indexOf((other.children[column] || other.lastElementChild) as HTMLElement)
  }
  const line = current?.closest('.hub-topbar, .patch-entry, .details-actions, .service-card, .shop-shelf')
  if (line && (direction === 'left' || direction === 'right')) {
    const adjacent = index + (direction === 'right' ? 1 : -1)
    if (controls[adjacent] && line.contains(controls[adjacent])) return adjacent
  }
  const selector = controls[index]?.getAttribute('data-pad-' + direction)
  if (selector) {
    const target = controls.findIndex(el => el.matches(selector))
    if (target >= 0) return target
  }
  if (direction === 'up' || direction === 'down') {
    const pane = current?.closest('.settings-panel,.settings-tabs')
    if (pane) {
      const lane = controls.map((_,i) => i).filter(i => pane.contains(controls[i]))
      const to = lane[nextIndex(lane.map(i => rects[i]), lane.indexOf(index), direction)]
      if (to !== index) return to
      if (direction === 'down') return index
      const back = controls.findIndex(el => el.matches(pane.matches('.settings-panel') ? '.settings-tab.active' : '.hub-nav-item.active'))
      if (back >= 0) return back
    }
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

// Free scrolling reaches text below the final focusable control. A modal
// owns scrolling until dismissed, even when its contents fit on screen.
export function scrollPage(down: boolean) {
  const dialog = document.querySelector<HTMLElement>('[role="dialog"]')
  const root = dialog ?? document.querySelector<HTMLElement>('.hub-details, .hub-page')
  if (!root) return
  const focused = document.activeElement
  const targets: HTMLElement[] = []
  if (focused && root.contains(focused)) {
    let node = focused.parentElement
    while (node && node !== root && root.contains(node)) {
      targets.push(node)
      node = node.parentElement
    }
  }
  targets.push(root)
  for (const node of targets) {
    if (!/auto|scroll/.test(getComputedStyle(node).overflowY)) continue
    if (down ? node.scrollHeight <= node.clientHeight + node.scrollTop + 1 : node.scrollTop < 1) continue
    node.scrollBy({top:(down ? 1 : -1)*Math.max(45,node.clientHeight*.14),behavior:'instant'})
    break
  }
}
