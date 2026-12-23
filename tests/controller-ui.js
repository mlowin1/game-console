// Browser-only fixture. All user actions below go through the controller subscription.
// Render the actual launcher sounds offline so tests never play through the host speakers.
const soundBuffer = new OfflineAudioContext(1, 48000, 48000)
let notes = 0
const makeOscillator = soundBuffer.createOscillator.bind(soundBuffer)
soundBuffer.createOscillator = () => { notes++; return makeOscillator() }
window.AudioContext = class {
  constructor() {
    return {
      state: 'running', destination: soundBuffer.destination, currentTime: 0,
      createOscillator: () => soundBuffer.createOscillator(),
      createGain: () => soundBuffer.createGain()
    }
  }
}
const storesOpened = []
let quickVolume = 40
let offline = false
let notifyController
let quickWrites = 0
const quickStatus = () => ({ volume: quickVolume, muted: false, outputs: [{ id: '54', label: 'Speakers', active: true }],
  mode: 'balanced', modes: ['balanced', 'power-saver'], network: ['ethernet'], battery: 75 })
let command
let refresh
let restores = 0
let covers = 0
let mutations = 0
let policy = { label: 'Any time', allowed: true, reduced: false }
let autoGames = false
let installQueue = { running: false, items: [] }
let requested = ''
let verificationRequested
let sourceRequested
const games = Array.from({ length: 16 }, (_, i) => ({
  id: i + 1, title: i === 0 ? 'Quest' : 'Example ' + i,
  installed: i % 2, stores: i % 2 ? 'steam' : 'epic',
}))
window.launcher = new Proxy({
  quickStatus: async () => offline ? { ...quickStatus(), network: [] } : quickStatus(),
  changeQuick: async (action, value) => {
    quickWrites++
    if (action === 'volume') quickVolume = value
    return quickStatus()
  },
  onControllerCommand(fn) { command = fn; return () => { command = null } },
  onControllerStatus: fn => { notifyController = fn; return () => {} },
  onLibraryChanged(fn) { refresh = fn; return () => {} },
  getControllerStatus: async () => 'connected',
  setDefaultLibrary: async id => ({ defaultId: id }),
  verifySteamFiles: async id => { verificationRequested = id; return {success:true} },
  moveGame: async () => { mutations++; return { success: true } },
  setStoreLibrary: async (store, id) => ({ [store + 'Default']: id }),
  getStorage: async () => ({ steamDefault: 'auto', steamLocations: [{ id: 'steam:test', label: 'Steam test' }], eaDefault: 'home', defaultId: 'home', locations: [{ id: 'home', label: 'Home' }, { id: 'local', label: 'Local' }], primary: '/', drives: [{ mount: '/', total: 8e9, used: 5e9, available: 2e9 }],
    games: [{ id: 2, sourceId: 2, store: 'steam', title: 'Repair fixture', bytes: 2000, needsVerification: true }, { id: 2, sourceId: 202, libraryId: 'home', title: 'Example 1', store: 'gog', mount: '/', bytes: 1e9 }] }),
  browseStore: async id => storesOpened.push(id),
  openEaApp: async () => {
    storesOpened.push('native-ea')
    return { success: storesOpened.filter(id => id === 'native-ea').length === 1 }
  },
  getGames: async () => games.map(game => ({ ...game })),
  getScreenshots: async () => [],
  getGameDetails: async id => {
    const game = games[id - 1]
    return { ...game, sources: [{ source_id: id, owned: 1, store: game.stores,
      install_state: game.installed ? 'installed' : 'not_installed' }, ...(id === 2 ? [{ source_id: 202, store: 'gog', owned: 1, install_state: 'installed' }] : [])] }
  },
  getGameRuntimeStatus: async () => ({ status: 'stopped', sessionId: null }),
  getUpdateSettings: async () => policy,
  cycleUpdateSetting: async key => {
    policy = key === 'window' ? { ...policy, label: '22:00 – 06:00' } : { ...policy, reduced: !policy.reduced }
    return policy
  },
  setAutomaticUpdates: async enabled => (autoGames = enabled),
  updateStoreGame: async id => { sourceRequested = id; return { success: true } },
  updateSteamGame: async id => { requested = id; return { success: true } },
  getStoreUpdates: async () => [
    { store: 'epic', checked: 1, total: 1, updates: [{ sourceId: 3, id: 3, title: 'Example 2', store: 'epic', state: 'Update available' }] },
    { store: 'gog', checked: 0, total: 1, updates: [] }, { store: 'ea', checked: 0, total: 0, updates: [] },
  ],
  getSteamUpdates: async () => ({ automatic: autoGames, unavailable: false, updates: [
    { id: 2, title: 'Example 1', appId: '42', state: requested ? 'Requested' : 'Paused', paused: true, downloadedBytes: 0, totalBytes: 4096 },
  ] }),
  getInstallQueue: async () => installQueue,
  changeInstallQueue: async (action, id) => {
    if (action === 'add') installQueue = { running: false, items: [{ sourceId: id, gameId: id, title: 'Example 2', store: 'epic' }, { sourceId: 5, gameId: 5, title: 'Example 4', store: 'gog' }] }
    if (action === 'first') installQueue = { ...installQueue, items: [...installQueue.items].reverse() }
    if (action === 'remove') installQueue = { running: false, items: installQueue.items.filter(i => i.sourceId !== id) }
    if (action === 'start' || action === 'pause') installQueue = { ...installQueue, running: action === 'start' }
    return installQueue
  },
  getDownloadTasks: async () => [{ source_id: 15, game_id: 15, store: 'gog', title: 'Example 14', state: 'downloading',
    phase: 'Downloading', progress: 25, downloadedBytes: 1048576, totalBytes: 4194304, bytesPerSecond: 2097152, etaSeconds: 65 },
    { source_id: 1, game_id: 1, store: 'epic', title: 'Quest', state: 'failed', error: 'Disk full' }],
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
    for (const dir of ['up', 'down', 'left', 'right']) queue.push(controlIndex(controls, rects, index, dir))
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
        queue.push([controlIndex(controls, rects, index, dir), first || dir])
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
    assert(active().matches('.boot-sky button'), 'Branded boot screen')
    const returning = localStorage.getItem('finalform.setup.v1') === 'done'
    await pause(2450)
    assert(notes === 4, 'Startup chime scheduled ' + notes)
    let audible = false
    void soundBuffer.startRendering().then(buffer => {
      audible = buffer.getChannelData(0).some(sample => Math.abs(sample) > 0.001)
    })
    if (!returning) {
      assert(active().matches('.setup-1 .startup-next'), 'First run')
      await send('menu')
      assert(active().matches('.setup-1 .startup-next'), 'Setup retains focus')
      await send('select')
      assert(document.querySelector('.setup-status').textContent.includes('Ethernet'), 'Network check')
      await send('select')
      await pick('.setup-name')
      await send('back')
      await pick('.setup-portraits button[aria-label=Pilot]')
      await pick('.startup-next')
      assert(document.querySelectorAll('.setup-stores .service-card').length === 4, 'All stores offered')
      await send('back')
      assert(document.querySelector('.setup-portraits button[aria-label=Pilot]').getAttribute('aria-pressed') === 'true', 'Setup draft preserved')
      await pick('.startup-next')
      await pick('.startup-next')
      await pick('.startup-next')
      assert(localStorage.getItem('finalform.setup.v1') === 'done', 'Setup remembered')
    }
    assert(active().matches('.player-choice'), 'Profile selection on startup')
    await send('select')
    await send('menu')
    assert(active().matches('.volume-row'), 'Quick settings initial focus')
    await send('right')
    assert(quickVolume === 45, 'Change volume')
    await pick('[data-row=output]')
    await reach('.quick-panel button', 'Speakers')
    await send('back')
    assert(active().dataset.row === 'output', 'Back to audio output')
    await pick('[data-row=reboot]')
    assert(active().textContent === 'Cancel', 'Power confirmation default')
    await send('select')
    assert(quickWrites === 1, 'Cancel restart without executing')
    await send('back')
    await pause(40)
    assert(active().matches('.hub-nav-item.active'), 'Quick settings returns focus')
    await reach('.hub-nav-item', 'Home')
    assert(document.querySelectorAll('.hub-nav-item').length === 7, 'Seven tabs')
    await send('nextTab')
    assert(document.querySelector('.library-all-section'), 'R1 opens Library')
    await send('previousTab')
    const normalWidth = document.querySelector('.game-rail button').offsetWidth
    await reach('.hub-nav-item', 'Home')
    await send('down')
    assert(active().dataset.origin === 'hero-action', 'Home banner')
    await send('down')
    await send('right')
    assert(active().dataset.preview === 'true', 'Preview follows selection')
    await send('up')
    await send('right')
    assert(active().matches('.orbit-info'), 'Game details')
    await send('select')
    await pause(35)
    const favorite = document.querySelector('.favorite-game').getAttribute('aria-pressed')
    await pick('.favorite-game')
    assert(active().getAttribute('aria-pressed') !== favorite, 'Toggle favorite')
    assert(JSON.parse(localStorage.getItem('finalform.players.v1'))[0].favorites.includes(4) === (favorite === 'false'), 'Persist favorite')
    await send('back')
    assert(active().matches('.orbit-info'), 'Return to banner')
    await reach('.hub-nav-item', 'Home')
    await send('right')
    assert(active().textContent.trim() === 'Library', 'Horizontal tabs')
    await send('select')
    await pick('[data-entry=search]')
    assert(active().textContent === 'q', 'Keyboard starting key')
    await pick('.pad-keys button', 'Symbols')
    await pick('.pad-keys button', '@')
    assert(document.querySelector('.pad-entry output').textContent === '@', 'Symbol entry')
    await pick('.pad-keys button', 'Clear')
    await pick('.pad-keys button', 'ABC')
    await reach('.pad-keys button', 'q')
    await send('select')
    await send('right')
    await send('select')
    await send('previousTab')
    await send('triangle')
    assert(document.querySelector('.pad-entry output').textContent === 'q w', 'Insert at cursor')
    await send('secondary')
    await send('nextTab')
    assert(document.querySelector('.pad-entry output').textContent === 'qw', 'Delete at cursor')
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
    await pick('.manage-game')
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
    await pick('.queue-add')
    assert(installQueue.items[0].sourceId === 3 && !mutations, 'Queue without starting install')
    await send('back')
    await pick('[data-origin="grid-2"]')
    await pick('.manage-game')
    await pick('.change-artwork-button')
    await pick('.artwork-card')
    assert(covers === 1 && active().matches('.change-artwork-button'), 'Artwork selection')
    await pick('.uninstall-button')
    assert(active().textContent.trim() === 'Cancel', 'Uninstall default')
    await send('select')
    assert(!mutations, 'Accidental mutation')
    await send('back')
    await send('menu')
    await pick('.all-settings')
    await pick('.edit-player')
    await pick('[data-entry=profile]')
    await pick('.pad-keys button', 'Clear')
    await pick('.pad-keys button', 'Shift')
    await pick('.pad-keys button', 'A')
    await send('menu')
    assert(active().value === 'A', 'Profile save')
    await send('select')
    await send('select')
    await send('back')
    assert(active().value === 'A', 'Profile cancel')
    for (const tab of ['Connected services', 'Controller', 'Interface', 'Downloads', 'Storage', 'Game settings', 'System']) {
      await pick('.settings-tab', tab)
      assert(active().getAttribute('aria-selected') === 'true', tab)
      if (tab === 'System') {
        await pick('.replay-setup')
        await send('select')
        assert(document.querySelector('.setup-1'), 'Replay boot and setup')
        notifyController('searching')
        offline = true
        await pause()
        assert(active().textContent.includes('Use a keyboard'), 'Controller optional')
        active().click()
        await pause(40)
        assert(document.querySelector('.setup-status').textContent.includes('No active network'), 'Offline setup')
        window.dispatchEvent(new KeyboardEvent('keydown', {key:'ArrowUp'}))
        assert(active().textContent.includes('Check again'), 'Keyboard navigation')
        window.dispatchEvent(new KeyboardEvent('keydown', {key:'Escape'}))
        await pause()
        notifyController('connected')
        offline = false
        await pause()
        assert(active().textContent === 'Continue', 'Controller hotplug')
        await send('back')
        assert(active().matches('.replay-setup'), 'Replay exits to System')
        assert(localStorage.getItem('finalform.setup.v1') === 'done', 'Replay preserves completion')
      }
      if (tab === 'Downloads') {
        await send('right')
        assert(active().getAttribute('aria-label') === 'Automatic game updates', 'Automatic updates switch')
        await send('select')
        assert(autoGames, 'Enable automatic Steam updates')
        await send('select')
        assert(!autoGames, 'Disable automatic game updates')
        await pick('[data-update=window]')
        assert(active().textContent.includes('22:00'), 'Schedule control')
        await pick('[data-update=reduced]')
        assert(active().getAttribute('aria-checked') === 'true', 'Reduced parallelism')
        await send('up')
        await send('up')
        await send('up')
      }
      if (tab === 'Storage') {
        await send('right')
        assert(active().matches('.storage-refresh'), 'Storage refresh focus')
        await send('select')
        await pick('.library-default')
        assert(active().textContent.includes('Local'), 'Default location')
        await pick('[data-store-library=steam]')
        await pick('.storage-confirm button', 'Save location')
        await pick('[data-store-library=ea]')
        await pick('.storage-confirm button', 'Cancel')
        await pick('.storage-verify')
        assert(verificationRequested === 2, 'Steam repair uses the selected source')
        await pick('.storage-move')
        await pick('.storage-confirm button', 'Cancel')
        assert(!mutations, 'Cancelled move')
        await pick('[data-origin="storage-202"]')
        await pick('.manage-game')
        await pick('.uninstall-button')
        assert(active().textContent.trim() === 'Cancel' && document.body.textContent.includes('Uninstall Example 1 (GOG)'), 'Storage selection')
        await send('select')
        await send('back')
        assert(!mutations && active().matches('.storage-game'), 'Return to storage safely')
        await send('up')
        await send('up')
      }
      if (tab === 'Interface') {
        await send('right')
        assert(active().matches('.toggle-switch'), 'Compact library focus')
        if (active().getAttribute('aria-checked') === 'true') await send('select')
        await send('select')
        assert(JSON.parse(localStorage.getItem('finalform.players.v1'))[0].compact, 'Compact saved')
        await send('up')
        assert(active().matches('.settings-tab.active'), 'Return to Interface')
        await pick('[data-sound-level]')
        assert(active().textContent === 'Medium', 'Sound level')
        await send('select')
        await send('select')
        assert(localStorage.getItem('finalform.sound') === '0', 'Mute saved')
        const mutedAt = notes
        await pick('[aria-label="Reduce motion"]')
        assert(document.body.classList.contains('reduce-motion'), 'Reduced motion enabled')
        assert(getComputedStyle(document.querySelector('.settings-content')).animationName === 'none', 'Transitions suppressed')
        await send('select')
        assert(notes === mutedAt, 'Muted actions do not generate tones')
        await pick('[data-sound-level]')
        assert(notes > mutedAt, 'Unmute preview')
        assert(localStorage.getItem('finalform.sound') === '1', 'Restore low volume')
        await pick('.hub-nav-item', 'Home')
        assert(document.querySelector('.game-rail button').offsetWidth < normalWidth, 'Compact cards')
        await send('menu')
        await pick('.all-settings')
        await pick('.settings-tab', 'Interface')
        await send('right')
        await send('select')
        await send('up')
      }
    }
    for (const page of ['Media', 'Social', 'Account', 'Store', 'Downloads']) {
      if (page === 'Account') await pick('.profile-button')
      else await pick('.hub-nav-item', page)
      assert(active().getAttribute('aria-current') === 'page', page)
      if (page === 'Media') {
        await reach('.jellyfin-actions button')
        await reach('.media-service-card.spotify')
      }
      if (page === 'Social') {
        await reach('.discord-actions button')
        await reach('.social-profile button')
      }
      if (page === 'Store') {
        for (const id of ['steam', 'epic', 'gog', 'ea']) await pick('.destination-tile.' + id)
        assert(storesOpened.join() === 'steam,epic,gog,native-ea', 'Store handoff')
        await pick('.destination-tile.ea')
        assert(storesOpened.slice(-2).join() === 'native-ea,ea', 'EA website fallback')
      }
    }
    assert(document.querySelector('.download-task .install-progress small')?.textContent.includes('2.0 MB/s · About 2m left'), 'Live speed and time')
    await pick('.queue-entry .quiet-action', 'Move to front')
    assert(installQueue.items[0].sourceId === 5, 'Reorder queue')
    await pick('.queue-entry .quiet-action', 'Remove')
    await pick('.queue-toggle', 'Start queue')
    await pick('.queue-toggle', 'Pause queue')
    await pick('.queue-entry .quiet-action', 'Remove')
    assert(!installQueue.items.length && !mutations, 'Remove from queue')
    const rows = [...document.querySelectorAll('.game-updates .patch-row strong')]
    assert(rows.map(el => el.textContent).join('|') === 'Example 1|Example 2', 'Unified game update list')
    assert(document.querySelector('.game-updates h2').textContent === 'Game updates (2)', 'Combined update count')
    await reach('[data-origin="patch-42"]')
    assert(active().textContent.includes('Paused'), 'Steam update status')
    await pick('.patch-action[data-store="epic"]')
    assert(sourceRequested === 3 && !requested, 'Queue only selected Epic update')
    await pick('.patch-action[data-store="steam"]')
    assert(requested === '42' && document.querySelector('.patch-action[data-store="steam"]').disabled, 'Queue only selected Steam update')
    await pick('[data-origin="store-patch-3"]')
    assert(document.querySelector('.platform-pill') && document.body.textContent.includes('Update available'), 'Provider update details')
    await send('back')
    await pick('.quiet-action', 'Check again')
    await reach('.download-action', 'Retry')
    await send('secondary')
    assert(active().textContent.trim() === 'Dismiss', 'Secondary cycle')
    await send('back')
    assert(document.querySelector('.hub-nav-item.active').textContent.trim() === 'Store', 'Back history')
    await send('menu')
    await pick('.quick-player')
    await pick('.player-add')
    await pick('.pad-keys button', 'q')
    await pick('.pad-keys button', 'Save')
    const people = JSON.parse(localStorage.getItem('finalform.players.v1'))
    assert(people.at(-1).name === 'q' && !people.at(-1).favorites.length, 'New player defaults')
    await pick('.profile-button')
    await pick('.edit-player')
    await pick('.edit-identity button[aria-label=Fox]')
    await pick('.edit-player')
    assert(document.querySelector('.profile-button .face-3'), 'Portrait updated')
    await pick('.switch-player')
    assert(active().textContent.trim() === 'q', 'Current profile focused')
    await pick('.guest-play')
    assert(document.querySelector('.profile-button .face--1'), 'Guest selected')
    await send('menu')
    await pick('.quick-player')
    await pick('.player-choice', 'A')
    assert(localStorage.getItem('finalform.active') === 'original', 'Switch back')
    if (gaps.size) throw new Error([...gaps].join(' '))
    assert(audible, 'Synthesized startup audio output')
    document.title = 'PASS controller audit'
  } catch (error) {
    document.title = 'FAIL ' + error.message
  }
})
