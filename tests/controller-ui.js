// Browser-only fixture. All user actions below go through the controller subscription.
let command
let refresh
let restores = 0
let covers = 0
let mutations = 0
const games = Array.from({ length: 16 }, (_, i) => ({
  id: i + 1, title: i === 0 ? 'Quest' : 'Example ' + i,
  installed: i % 2, stores: i % 2 ? 'steam' : 'epic',
}))
window.launcher = new Proxy({
  onControllerCommand(fn) { command = fn; return () => { command = null } },
  onControllerStatus: () => () => {},
  onLibraryChanged(fn) { refresh = fn; return () => {} },
  getControllerStatus: async () => 'connected',
  getGames: async () => games.map(game => ({ ...game })),
  getGameDetails: async id => {
    const game = games[id - 1]
    return { ...game, sources: [{ source_id: id, owned: 1, store: game.stores,
      install_state: game.installed ? 'installed' : 'not_installed' }] }
  },
  getGameRuntimeStatus: async () => ({ status: 'stopped', sessionId: null }),
  getDownloadTasks: async () => [{ source_id: 1, game_id: 1, store: 'epic', title: 'Quest', state: 'failed', error: 'Disk full' }],
  getProviderSyncStatus: async () => ({ epic: {}, ea: {}, steam: {}, gog: {} }),
  getArtworkOptions: async id => ({ artwork: id === 1 ? [] : Array.from({ length: 8 },
    (_, index) => ({ id: index, url: 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==' })) }),
  setCoverOverride: async () => { covers++ },
  clearCoverOverride: async () => { restores++ },
  installGame: async () => { mutations++; return { success: true } },
  uninstallGame: async () => { mutations++; return { success: true } },
}, { get: (target, name) => target[name] ?? (async () => ({})) })

const pause = (delay = 12) => new Promise(resolve => setTimeout(resolve, delay))
const send = async key => { command(key); await pause() }
const active = () => document.activeElement
const assert = (ok, label) => { if (!ok) throw new Error(label + ' at ' + active()?.outerHTML.slice(0, 100)) }
const gaps = new Set()
function auditControls() {
  const scope = document.querySelector('[role=dialog]') ?? document
  const controls = [...scope.querySelectorAll('button:enabled, input:enabled')].filter(el => el.getClientRects().length)
  const rects = controls.map(el => el.getBoundingClientRect())
  const queue = [controls.indexOf(active())]
  const visited = new Set()
  while (queue.length) {
    const index = queue.shift()
    if (visited.has(index)) continue
    visited.add(index)
    for (const dir of ['up', 'down', 'left', 'right']) queue.push(nextIndex(rects, index, dir))
  }
  controls.forEach((el, i) => {
    if (!visited.has(i)) gaps.add(el.className + '/' + el.textContent.trim().slice(0, 15))
  })
}

async function reach(selector, text) {
  auditControls()
  const matches = el => el.matches(selector) && (!text || el.textContent.trim() === text)
  for (let n = 0; n < 40; n++) {
    if (matches(active())) return
    const scope = document.querySelector('[role=dialog]') ?? document
    const controls = [...scope.querySelectorAll('button:enabled, input:enabled')].filter(el => el.getClientRects().length)
    const rects = controls.map(el => el.getBoundingClientRect())
    const queue = [[controls.indexOf(active()), '']]
    const visited = new Set()
    let step
    while (queue.length) {
      const [index, first] = queue.shift()
      if (visited.has(index)) continue
      visited.add(index)
      if (controls[index] && matches(controls[index])) { step = first; break }
      for (const dir of ['up', 'down', 'left', 'right']) {
        queue.push([nextIndex(rects, index, dir), first || dir])
      }
    }
    if (!step) break
    await send(step)
  }
  throw new Error('Cannot reach ' + selector + ' ' + (text ?? '') + ' from ' + active().className)
}
async function pick(selector, text) {
  await reach(selector, text)
  await send('select')
  await pause(35)
}
window.addEventListener('load', async () => {
  try {
    await pause(150)
    assert(command, 'Missing subscription')
    await reach('.hub-nav-item', 'Home')
    await send('down')
    assert(active().textContent.trim() === 'Library', 'Sidebar direction')
    await send('select')
    await pick('[data-entry=search]')
    assert(active().textContent === 'q', 'Keyboard starting key')
    await send('select')
    await send('right')
    await send('select')
    await pick('.pad-keys button', 'Delete')
    await pick('.pad-keys button', 'Search')
    assert(active().matches('.library-all-section .hub-game-card'), 'Search results')
    const origin = active().dataset.origin
    await refresh()
    await pause()
    assert(active().dataset.origin === origin, 'Refresh moved focus')
    await send('select')
    await pause(40)
    assert(active().textContent.includes('Retry'), 'Retry missing')
    await pick('.change-artwork-button')
    await pick('.artwork-footer button', 'Use Default')
    assert(restores === 1 && active().matches('.change-artwork-button'), 'Artwork reset')
    await send('back')
    assert(active().dataset.origin === origin, 'Lost original game')
    await send('back')
    await pick('[data-origin="grid-3"]')
    await pick('.play-button')
    assert(active().textContent.trim() === 'Cancel', 'Install default')
    await send('menu')
    assert(active().closest('[role=dialog]'), 'Menu escaped dialog')
    await send('right')
    assert(active().textContent.trim() === 'Install', 'Confirm direction')
    await send('back')
    await send('back')
    await pick('[data-origin="grid-2"]')
    await pick('.change-artwork-button')
    await pick('.artwork-card')
    assert(covers === 1 && active().matches('.change-artwork-button'), 'Artwork selection')
    await pick('.uninstall-button')
    assert(active().textContent.trim() === 'Cancel', 'Uninstall default')
    await send('select')
    assert(!mutations, 'Accidental mutation')
    await send('back')
    await send('menu')
    await pick('[data-entry=profile]')
    await pick('.pad-keys button', 'Clear')
    await pick('.pad-keys button', 'Shift')
    await pick('.pad-keys button', 'A')
    await pick('.pad-keys button', 'Save')
    assert(active().value === 'A', 'Profile save')
    await send('select')
    await send('select')
    await send('back')
    assert(active().value === 'A', 'Profile cancel')
    for (const tab of ['Connected services', 'Controller', 'Interface', 'Downloads', 'Game settings', 'System']) {
      await pick('.settings-tab', tab)
      assert(active().getAttribute('aria-selected') === 'true', tab)
    }
    for (const page of ['Media', 'Social', 'Account', 'Store', 'Downloads']) {
      await pick('.hub-nav-item', page)
      assert(active().getAttribute('aria-current') === 'page', page)
    }
    await reach('.download-action', 'Retry')
    await send('secondary')
    assert(active().textContent.trim() === 'Dismiss', 'Secondary cycle')
    await send('back')
    assert(document.querySelector('.hub-nav-item.active').textContent.trim() === 'Store', 'Back history')
    if (gaps.size) throw new Error([...gaps].join(' '))
    document.title = 'PASS controller audit'
  } catch (error) {
    document.title = 'FAIL ' + error.message
  }
})
