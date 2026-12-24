require('dotenv').config()

const { app, BrowserWindow, ipcMain, safeStorage, shell } = require('electron')
const path = require('path')
const deployment = process.env.FINALFORM_RELEASE
if (deployment) {
  const profile = path.join(app.getPath('appData'), 'FinalForm-Test')
  require('node:fs').mkdirSync(profile, { recursive: true })
  app.setPath('userData', profile)
  const settings = {}
  require('dotenv').config({ path: path.join(profile, 'launcher.env'), processEnv: settings, quiet: true })
  for (const key of ['STEAM_WEB_API_KEY', 'STEAM_ID', 'STEAMGRIDDB_API_KEY', 'FINALFORM_EPIC_SOFTWARE_RENDER_IDS']) {
    if (settings[key]) process.env[key] ??= settings[key]
  }
  ipcMain.once('console:ready', (event) => {
    if (event.sender !== mainWindow?.webContents) return
    require('node:fs').writeFileSync(path.join(__dirname, '..', '.ready'), deployment)
    console.info(JSON.stringify({ event: 'launcher.ready', release: deployment, version: app.getVersion() }))
  })
}
const { initializeDatabase } = require('./database/db.cjs')
const { retireDemoSources } = require('./database/seed.cjs')
const {
  getGames,
  getGameDetails,
  setCoverOverride,
  clearCoverOverride,
} = require('./database/games.cjs')
const { launchGame } = require('./launcher.cjs')
const {
  syncSteam,
} = require('./services/steam-service.cjs')
const {
  getEpicConnectionStatus,
  syncEpic,
} = require('./services/epic-service.cjs')
const {
  refreshSteamMetadata,
} = require('./services/game-metadata-service.cjs')
const {
  getGameRuntimeStatus,
  closeStaleSessions,
} = require('./services/game-session-service.cjs')
const {
  startController,
} = require('./services/controller-service.cjs')
const CONSOLE_MODE =
  process.env.GAME_CONSOLE_MODE === '1'
const {
  getOwnedSteamGames,
} = require('./services/steam-owned-games-service.cjs')

const {
  importOwnedSteamGames,
} = require('./integrations/steam/owned-library-importer.cjs')
const {
  getProviderSyncStatus,
  recordProviderSync,
} = require('./services/provider-sync-service.cjs')
const {
  refreshCompatibility,
} = require('./services/compatibility-service.cjs')
const { AccountLinkService } = require('./services/account-link-service.cjs')
const {
  closeAllKiosks,
  closeActiveKiosk,
  getJellyfinPlayerStatus,
  getSpotifyStatus,
  installJellyfinDesktop,
  installSpotify,
  openJellyfin,
  raiseWindow,
} = require('./services/media-service.cjs')
const { createTailscaleService } = require('./services/tailscale-service.cjs')
const { getDiscordStatus, installDiscord, launchDiscord } = require('./services/discord-service.cjs')
const eaService = require('./services/ea-service.cjs')
const eaApp = require('./integrations/ea/ea-app.cjs')
const gogService = require('./services/gog-service.cjs')

// Shows GOG's own login page and resolves with the one-time code from its redirect.
function openGogLogin(url, extractCode) {
  return new Promise((resolve) => {
    const loginWindow = new BrowserWindow({
      show: false,
      width: 520,
      height: 720,
      parent: mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined,
      title: 'Sign in to GOG',
      autoHideMenuBar: true,
      webPreferences: {
        partition: 'persist:finalform-gog-login',
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: true,
      },
    })
    let settled = false

    const finish = (code) => {
      if (settled) return
      settled = true
      resolve(code)
      if (!loginWindow.isDestroyed()) loginWindow.close()
    }
    const inspect = (event, targetUrl) => {
      const code = extractCode(targetUrl)
      if (code) {
        event.preventDefault()
        finish(code)
      }
    }

    loginWindow.webContents.on('will-redirect', (event, targetUrl) => inspect(event, targetUrl))
    loginWindow.webContents.on('will-navigate', (event, targetUrl) => inspect(event, targetUrl))
    loginWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    loginWindow.on('closed', () => finish(null))
    void autoMouse.open(() => {
      loginWindow.show()
      return loginWindow.loadURL(url)
    }).catch(() => finish(null))
  })
}
const { createDiscordControllerBridge } = require('./services/discord-controller-bridge.cjs')

const {
  getSteamGridArtworkOptions,
  getSteamGridArtworkOptionsByName,
} = require('./services/steamgriddb-service.cjs')

const {
  installGame,
  uninstallGame,
  checkRemoval,
  getGameInstallStatus,
  getDownloadTasks,
  cancelGameInstall,
  dismissDownloadTask,
} = require(
  './services/game-install-service.cjs'
)

const mediaWindows = require('./services/media-windows.cjs').createMediaWindows(BrowserWindow)
const {createShop,epicLogin,showSteamStore} = require('./services/shop.cjs')
const shop = createShop(BrowserWindow,epicLogin,(win,url)=>
  require('./services/gog-store.cjs').openGogStore(win,url,gogService,
    require('./integrations/gog/gog.cjs'), parent=>require('electron').dialog.showMessageBox(parent,{
      type:'warning',message:'GOG is signed in to a different account.',
      detail:'Sign out on GOG’s website and reopen the store with your linked account.',
      buttons:['View GOG account']
    })))
let mainWindow = null
const { createExternalControls, createAutoMouse } = require('./services/external-controls.cjs')
const external = createExternalControls()
const autoMouse = createAutoMouse({
  focused: () => Boolean(mainWindow && !mainWindow.isDestroyed() && mainWindow.isFocused()),
  available: () => mainWindow && !mainWindow.isDestroyed() && !activeGames.size &&
    controller?.getStatus() === 'connected' && !external.active(),
  activate: () => {
    inputGeneration++
    controller.resetInput()
    external.command('external')
  },
})
const isHandoff = result => result?.success && result.handedOff
let discordBridge = null
let controller = null
let gameOverlay
let powerPolicy
let inputGeneration = 0

function resetControllerInput() {
  autoMouse.cancel()
  external.stop()
  inputGeneration++
  controller?.resetInput()
}
let lastControllerInput = Date.now()
const activeGames = new Set()

function refreshCompatibilityInBackground() {
  refreshCompatibility({ onProgress: () => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('library:changed')
  } })
    .then((result) => {
      if (result.checked === 0) return

      console.log(
        `Compatibility check: ${result.checked} checked, ${result.blocked} flagged, ${result.failed} failed`
      )

      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('library:changed')
      }
    })
    .catch((error) => {
      console.warn('Compatibility check failed:', error.message)
    })
}

async function syncStartupLibraryInBackground() {
  try {
    if (eaService.getEaConnectionStatus().connected) {
      const result = eaService.syncEa()
      recordProviderSync('ea', { success: true, gameCount: result.found })
    }
  } catch {
    recordProviderSync('ea', { success: false, error: 'EA local library unavailable' })
  }
  try {
    const ownedGames = await getOwnedSteamGames()
    const ownedResult = importOwnedSteamGames(ownedGames)
    recordProviderSync('steam', {
      success: true,
      gameCount: ownedResult.total,
    })
    console.log(
      `Steam owned library sync: ${ownedResult.total} total, ${ownedResult.added} added, ${ownedResult.updated} updated`
    )
  } catch (error) {
    recordProviderSync('steam', {
      success: false,
      error: error.message,
    })
    console.error('Steam owned library sync failed:', error)
  }

  try {
    const steamResult = syncSteam()
    if (steamResult.found) {
      console.log(`Startup Steam sync: ${steamResult.games.length} game(s)`)
    }
  } catch (error) {
    console.error('Steam startup sync failed:', error)
  }

  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('library:changed')
  }

  try {
    const metadataResult = await refreshSteamMetadata()
    console.log(
      `Startup metadata refresh: ${metadataResult.updated} updated, ${metadataResult.failed} failed`
    )
  } catch (error) {
    console.error('Startup metadata refresh failed:', error)
  }

  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('library:changed')
  }
  refreshCompatibilityInBackground()
}

function createWindow() {
  mainWindow = new BrowserWindow({
    title: 'FinalForm',
    width: 1280,
    height: 720,
    icon: path.join(__dirname, '../public/finalform-icon-256.png'),
    show: true,

    backgroundColor: '#010516',

    fullscreen: false,
    frame: !CONSOLE_MODE,
  
    autoHideMenuBar: true,

    webPreferences: {
      // Controller events arrive through IPC rather than browser input events.
      autoplayPolicy: 'no-user-gesture-required',
      preload: path.join(
        __dirname,
        'preload.cjs'
      ),

      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })

  /*
   * Remove Electron's application menu.
   *
   * We don't want File/Edit/View/etc.
   * appearing in the console UI.
   */
  mainWindow.setMenuBarVisibility(false)
  mainWindow.on('blur', () => {
    inputGeneration++
    controller?.resetInput()
    autoMouse.blur()
  })
  mainWindow.on('focus', () => { powerPolicy?.reset(); resetControllerInput() })
  mainWindow.on('blur', () => powerPolicy?.reset())

  mainWindow.once('ready-to-show', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return
    mainWindow.show()
    mainWindow.focus()
  })

  if (CONSOLE_MODE) {
    mainWindow.maximize()
  } 
 
  if (deployment) {
    mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'))
  } else {
    mainWindow.loadURL('http://localhost:5173')
  }

  mainWindow.on('enter-full-screen', () => {
    console.log('ENTERED FULLSCREEN')
  })

  mainWindow.on('leave-full-screen', () => {
    console.log('LEFT FULLSCREEN')
  })

  mainWindow.on('maximize', () => {
    console.log('WINDOW MAXIMIZED')
  })

  mainWindow.on('unmaximize', () => {
    console.log('WINDOW UNMAXIMIZED')
  })

  /*
   * Development escape hatch.
   *
   * F11 toggles fullscreen even when we're
   * testing console mode.
   */
    mainWindow.webContents.on(
      'before-input-event',
      (_event, input) => {
        if (
          input.type === 'keyDown' &&
          input.key === 'F11'
        ) {
          console.log(
            'F11 pressed. Current fullscreen:',
            mainWindow.isFullScreen()
          )

          mainWindow.setFullScreen(
            !mainWindow.isFullScreen()
          )
        }
      }
    )

  mainWindow.on('closed', () => {
    gameOverlay?.stop()
    shop.close()
    mediaWindows.closeAll()
    mainWindow = null
  })
}

app.whenReady().then(async () => {
  initializeDatabase()
  retireDemoSources()
  closeStaleSessions()

  const accountLinkService = new AccountLinkService({
    safeStorage,
    tokenPath: path.join(app.getPath('userData'), 'account-credential.json'),
    accountUrl: process.env.FINALFORM_ACCOUNT_URL || 'http://localhost:3001',
    openExternal: (url) => autoMouse.open(() => shell.openExternal(url)),
  })

  ipcMain.handle('account:get-status', () => accountLinkService.getStatus())
  ipcMain.handle('account:begin-link', () => accountLinkService.beginLink())
  ipcMain.handle('account:open-verification', () => accountLinkService.openVerificationPage())
  ipcMain.handle('account:cancel-link', () => accountLinkService.cancelLink())
  ipcMain.handle('account:unlink', () => accountLinkService.unlink())

  const tailscaleService = createTailscaleService({
    openExternal: (url) => autoMouse.open(() => shell.openExternal(url)),
  })

  ipcMain.handle('media:open-streaming-service', (_event, id) =>
    autoMouse.open(() => mediaWindows.open(id, mainWindow.getBounds()))
      .then(async ({ loading, ...result }) => { await loading; return result })
  )
  ipcMain.handle('media:open-jellyfin', (_event, url) =>
    autoMouse.open(async () => !url && await raiseWindow('jellyfin') ? { player: 'desktop' } : openJellyfin(url))
  )
  ipcMain.handle('media:jellyfin-player-status', () => getJellyfinPlayerStatus())
  ipcMain.handle('media:install-jellyfin-desktop', () => installJellyfinDesktop())
  ipcMain.handle('media:spotify-status', () => getSpotifyStatus())
  ipcMain.handle('media:install-spotify', () => installSpotify())
  ipcMain.handle('social:discord-status', () => getDiscordStatus())
  ipcMain.handle('social:discord-install', () => installDiscord())
  ipcMain.handle('social:discord-launch', () => autoMouse.open(async () => await raiseWindow('discord') ? { launched: true } : launchDiscord()))
  ipcMain.handle('vpn:tailscale-status', () => tailscaleService.getStatus())
  ipcMain.handle('vpn:tailscale-install', () => tailscaleService.install())
  ipcMain.handle('vpn:tailscale-connect', () => tailscaleService.connect())
  ipcMain.handle('vpn:tailscale-disconnect', () => tailscaleService.disconnect())

    discordBridge = createDiscordControllerBridge({
      isLauncherFocused: () =>
        Boolean(mainWindow && !mainWindow.isDestroyed() && mainWindow.isFocused()),
      onMenu() {
        restoreLauncherWindow()
        setTimeout(() => {
          if (mainWindow && !mainWindow.isDestroyed()) {
            console.info(JSON.stringify({ event: 'discord.return', focused: mainWindow.isFocused() }))
          }
        }, 400)
      },
    })

    controller = startController({
      onAxis: (axis, value) => external.axis(axis, value),
      onCommand(command, button, chord) {
        powerPolicy?.reset()
        if (command === 'scrollUp' || command === 'scrollDown') {
          if (!activeGames.size && mainWindow && !mainWindow.isDestroyed() && mainWindow.isFocused())
            mainWindow.webContents.send('controller:command',command)
          return
        }
        if (gameOverlay?.command(command, chord)) return
        if (activeGames.size) return
        const focused = mainWindow && !mainWindow.isDestroyed() && mainWindow.isFocused()
        const media = mediaWindows.focused()
        if (media && (button === 9 || (command === 'back' && !external.keyboardOpen()))) {
          if (button === 9) media.hide()
          else media.destroy()
          resetControllerInput()
          restoreLauncherWindow()
          return
        }
        if (shop.focused() && (button === 9 || (command === 'back' && !external.keyboardOpen()))) {
          shop.close()
          resetControllerInput()
          restoreLauncherWindow()
          return
        }
        if (!focused && button === 9) {
          resetControllerInput()
          restoreLauncherWindow()
          return
        }
        if (!focused && command === 'back' && !external.keyboardOpen() && closeActiveKiosk()) {
          resetControllerInput()
          restoreLauncherWindow()
          return
        }
        if (!focused && (command === 'external' || external.active())) {
          if (command === 'external') {
            autoMouse.cancel()
            inputGeneration++
            controller?.resetInput()
          }
          external.command(command)
          return
        }
        if (focused && (button === 4 || button === 5)) {
          lastControllerInput = Date.now()
          mainWindow.webContents.send('controller:command', button === 4 ? 'previousTab' : 'nextTab')
          return
        }
        if (command === 'external' || command === 'enter') return
        if (mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible() && mainWindow.isFocused()) {
          lastControllerInput = Date.now()
          mainWindow.webContents.send('controller:command', button === 2 ? 'triangle' : command)
          return
        }
        const generation = inputGeneration
        void discordBridge.handleCommand(command, () => generation === inputGeneration).catch(error => {
          console.error('Discord controller input failed:', error)
        })
      },
      onStatus(status) {
        autoMouse.cancel()
        external.stop()
        inputGeneration++
        console.info(JSON.stringify({ event: 'controller.status', status }))
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('controller:status', status)
        }
      },
    })
    ipcMain.handle('controller:get-status', () => controller.getStatus())

    const readStorage = require('./services/storage.cjs').createStorageReader(require('./database/db.cjs').getDatabase())
    const libraryDb = require('./database/db.cjs').getDatabase()
    const inUse = libraryDb.prepare(`SELECT 1 FROM game_sessions WHERE status IN ('running','launching')
      UNION ALL SELECT 1 FROM installations WHERE install_state IN ('installing','downloading') LIMIT 1`)
    let recovery
    let saves
    const checking = () => Boolean(recovery?.busy() || saves?.busy())
    const libraries = require('./services/libraries.cjs').createLibraries(libraryDb,
      require('./integrations/epic/legendary.cjs'), require('./integrations/gog/gog.cjs'),
      () => Boolean(checking() || activeGames.size || queue.busy() || inUse.get()))
    const steamStorage = require('./services/native-storage.cjs')
    steamStorage.reconcile(libraryDb)
    ipcMain.handle('games:storage', async () => {
      const repairs = steamStorage.reconcile(libraryDb)
      const report = await readStorage()
      return { ...report, ...libraries.describe(), games: report.games.map(game =>
        ({ ...game, needsVerification: repairs.has(game.sourceId) })) }
    })
    ipcMain.handle('steam:verify-files', (_event, sourceId) => {
      if (!Number.isSafeInteger(sourceId) || checking() || libraries.moving() || activeGames.size || queue.busy() || inUse.get()) {
        return { success: false, error: 'Wait for running games and downloads to finish.' }
      }
      return autoMouse.open(() => steamStorage.verify(libraryDb, sourceId))
    })
    ipcMain.handle('games:store-library', (_event, store, id) => libraries.selectStore(store, id))
    ipcMain.handle('games:default-library', (_event, id) => libraries.select(id))
    ipcMain.handle('games:move', async (_event, sourceId, id) => {
      if (!Number.isSafeInteger(sourceId) || typeof id !== 'string') throw Error('Invalid move')
      const result = await libraries.move(sourceId, id)
      if (result.success && mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('library:changed')
      return result
    })
    const powerBusy = () => {
      if (checking() || activeGames.size || libraries.moving() || queue.busy() || installs.busy() || inUse.get()) return true
      const steam = updates.snapshot()
      return [...steam.updates, steam.steamworks].some(item => ['Updating', 'Requested'].includes(item?.state))
    }
    const { detectVMware, createPowerPolicy } = require('./services/power-policy.cjs')
    const vmware = process.platform === 'linux' && await detectVMware()
    let gameSettings
    if (vmware) console.info('VMware detected. FinalForm manual and automatic sleep disabled.')
    if (process.platform === 'linux') {
      // External store handoffs can remain pending until the user finishes in
      // that client. They must only lock the corresponding runtime settings.
      const usingRunner = libraryDb.prepare(`SELECT 1 FROM game_sessions WHERE status IN ('running','launching')
        UNION ALL SELECT 1 FROM installations i JOIN game_sources s ON s.id=i.game_source_id
        WHERE s.store=? AND i.install_state IN ('installing','downloading') LIMIT 1`)
      const runners = require('./services/runners.cjs').createRunners({
        db: libraryDb,
        busy: store => checking() || activeGames.size || libraries.moving() || installs.busy() || queue.busy() || usingRunner.get(store),
        eaBusy: () => eaApp.getEaAppStatus().installing || require('./services/update-queue.cjs').eaRunning(),
      })
      require('./integrations/windows-runtime.cjs').useRunners(runners)
      gameSettings = require('./services/game-settings.cjs').createGameSettings({
        db: libraryDb, runners,
        device: require('./services/performance.cjs').detectPerformance(require('electron').screen),
        busy: id => checking() || activeGames.has(id) || libraries.moving() || queue.updatingGame(id) ||
          libraryDb.prepare("SELECT 1 FROM game_sessions WHERE game_id=? AND status IN ('launching','running')").get(id),
        gogWindows: id => require('./integrations/gog/gog.cjs').scanInstalledGames()
          .some(game => game.id === String(id) && game.platform === 'windows'),
      })
      recovery = require('./services/game-recovery.cjs').createRecovery({
        db: libraryDb, busy: powerBusy, settings: gameSettings,
        steam: id => autoMouse.open(() => require('./installers/steam.cjs').verifySteamGame(id)),
        ea: () => autoMouse.open(() => eaApp.openEaApp('origin2://library/open')),
        gogGame: row => require('./integrations/gog/gog.cjs').scanInstalledGames()
          .find(game => game.id === row.store_game_id && game.installPath === row.install_path),
      })
      saves = require('./services/game-saves.cjs').createSaves({
        db: libraryDb, archive: path.join(app.getPath('userData'), 'save-backups'), busy: powerBusy,
      })
      ipcMain.handle('games:saves', (event, id, action, backup) => {
        if (event.senderFrame !== mainWindow?.webContents.mainFrame ||
            (action !== 'read' && !focused())) throw Error('Launcher focus required')
        return saves.request(id, action, backup)
      })
      ipcMain.handle('games:recovery', (event, id, action) => {
        if (event.senderFrame !== mainWindow?.webContents.mainFrame ||
            (action !== 'status' && !focused())) throw Error('Launcher focus required')
        return recovery.request(id, action)
      })
      ipcMain.handle('games:settings', (event, id, change) => {
        if (event.senderFrame !== mainWindow?.webContents.mainFrame ||
            (change !== undefined && !focused())) throw Error('Launcher focus required')
        return gameSettings.request(id, change)
      })
      ipcMain.handle('system:runners', (event, action, store, id) => {
        if (event.senderFrame !== mainWindow?.webContents.mainFrame ||
            (action !== 'read' && !focused())) throw Error('Launcher focus required')
        return runners.request(action, store, id)
      })
    }
    const quick = require('./services/quick-settings.cjs').createQuickSettings({ busy: powerBusy, vmware })
    gameOverlay = require('./services/game-overlay.cjs').createGameOverlay({
      BrowserWindow, ipcMain, screen: require('electron').screen, globalShortcut: require('electron').globalShortcut,
      quick, reset: resetControllerInput, deployment, launcher: () => mainWindow,
    })
    const session = deployment && ['gamescope', 'weston'].includes(process.env.FINALFORM_SESSION)
      ? process.env.FINALFORM_SESSION : null
    const softwareUpdate = require('./services/software-update.cjs').softwareUpdates({
      home: app.getPath('home'), dir: path.resolve(__dirname, '..'), session, busy: powerBusy,
    })
    ipcMain.handle('system:software-update', (event, action, value) => {
      if (event.senderFrame !== mainWindow?.webContents.mainFrame ||
          (action !== 'read' && !focused())) throw Error('Launcher focus required')
      if (!deployment || process.platform !== 'linux') return null
      return softwareUpdate(action, value)
    })
    ipcMain.handle('system:startup', (event, enabled) => {
      if (event.senderFrame !== mainWindow?.webContents.mainFrame ||
          (enabled !== undefined && !mainWindow.isFocused())) throw Error('Launcher focus required')
      if (!deployment || process.platform !== 'linux') return null
      return require('./services/startup.cjs').startup(app.getPath('home'), app.getPath('appData'), enabled)
    })
    const display = require('./services/display.cjs').createDisplay()
    ipcMain.handle('system:display', (event, action, id) => {
      if (event.senderFrame !== mainWindow?.webContents.mainFrame ||
          (action !== 'revert' && !mainWindow.isFocused())) throw Error('Launcher focus required')
      if (action === 'preview' && activeGames.size) throw Error('Finish games before changing displays.')
      return display.request(action, id)
    })
    ipcMain.handle('system:audio', (event, action, value) => {
      if (event.senderFrame !== mainWindow?.webContents.mainFrame || !mainWindow.isFocused()) {
        throw Error('Launcher focus required')
      }
      return quick.audio(action, value)
    })
    ipcMain.handle('system:wireless', (event, request) => {
      if (event.senderFrame !== mainWindow?.webContents.mainFrame || !mainWindow.isFocused()) {
        throw Error('Focus FinalForm to manage wireless devices.')
      }
      return require('./services/wireless.cjs').wireless(request)
    })
    ipcMain.handle('quick:read', async () => ({
      ...await quick.snapshot(), session, vmware, power: await quick.capabilities(), powerBusy: powerBusy(),
    }))
    ipcMain.handle('quick:apply', (event, action, value) => {
      if (event.senderFrame !== mainWindow?.webContents.mainFrame || !mainWindow.isFocused()) {
        throw new Error('Focus FinalForm to change settings.')
      }
      if (action === 'power' && value === 'logout' && session) {
        if (powerBusy()) throw Error('Finish games and transfers first.')
        app.quit()
        return
      }
      return quick.apply(action, value, () => mainWindow?.isFocused()).then(async status => ({
        ...status, session, vmware, power: await quick.capabilities(), powerBusy: powerBusy(),
      }))
    })
    const discovery = require('./services/discovery.cjs').createDiscovery(libraryDb)
    const info = require('./services/game-info.cjs')
    function launcher(event) {
      if (!mainWindow || event.senderFrame !== mainWindow.webContents.mainFrame) throw Error('Launcher required')
    }
    ipcMain.handle('games:language',(event,value)=>{
      launcher(event)
      if (value !== undefined) info.setLocale(libraryDb,value)
      return info.locale(libraryDb)
    })
    ipcMain.handle('games:info',(event,id)=>{
      launcher(event)
      if (!Number.isSafeInteger(id)) throw Error('Invalid edition')
      return info.gameInfo(libraryDb,id)
    })
    ipcMain.handle('store:discover',(event,force)=>{launcher(event);return discovery.catalog(force===true)})
    ipcMain.handle('store:compare',(event,id)=>{launcher(event);return discovery.compare(id)})
    ipcMain.handle('store:browse', async (event,store,key) => {
      launcher(event)
      const offer = key ? discovery.resolve(key) : undefined
      if (offer && offer.store !== store) throw Error('Offer changed')
      if (store === 'steam' && (!offer || offer.via==='Steam')) {
        const generation = inputGeneration
        const shown = await showSteamStore({
          launch: () => autoMouse.open(() => require('./installers/steam.cjs').openStore(offer?.id)),
          raise: raiseWindow,
          waiting: () => generation === inputGeneration && focused() && !activeGames.size,
        })
        if (shown || generation !== inputGeneration || !focused()) return
      }
      return autoMouse.open(() => shop.open(store, mainWindow.getBounds(), offer)).then(({loading})=>loading)
    })
    ipcMain.handle('steam:settings', () => autoMouse.open(() => require('./installers/steam.cjs').openSteamSettings()))

    ipcMain.handle('games:getAll', () => {
      return getGames()
    })

    const galleries = new Map()
    ipcMain.handle('games:screenshots', async (_event, id) => {
      if (!Number.isSafeInteger(id)) return []
      const source = libraryDb.prepare("SELECT store_game_id AS app FROM game_sources WHERE game_id=? AND owned=1 AND store='steam'").get(id)
      if (!source || !/^[1-9]\d*$/.test(source.app)) return []
      if (galleries.has(source.app)) return galleries.get(source.app)
      try {
        const response = await fetch('https://store.steampowered.com/api/appdetails?filters=screenshots&appids=' + source.app,
          { signal: AbortSignal.timeout(7000) })
        if (!response.ok) return []
        const payload = await response.json()
        const urls = (payload[source.app]?.data?.screenshots ?? []).map(shot => shot.path_full)
          .filter(url => /^https:\/\/[a-z0-9.-]+\.(steamstatic\.com|akamaihd\.net)\//i.test(url)).slice(0, 4)
        galleries.set(source.app, urls)
        return urls
      } catch { return [] }
    })

    ipcMain.handle('games:windows-plan', (event, sourceId, saved) => {
      if (event.senderFrame !== mainWindow?.webContents.mainFrame || !focused()) throw Error('Launcher focus required')
      require('./services/windows-plan.cjs').setSaved(libraryDb, sourceId, saved)
      mainWindow.webContents.send('library:changed')
    })

    ipcMain.handle('games:compatibility', (event, sourceId, verdict) => {
      if (event.senderFrame !== mainWindow?.webContents.mainFrame || !focused()) throw Error('Launcher focus required')
      require('./services/compatibility-service.cjs').setLocalCompatibility(sourceId, verdict)
      mainWindow.webContents.send('library:changed')
    })

    ipcMain.handle('games:getDetails', (_event, gameId) => {
      if (!Number.isInteger(gameId)) {
        throw new Error('Invalid game ID')
      }

      return getGameDetails(gameId)
    })

    ipcMain.handle(
      'games:getArtworkOptions',
      async (_event, gameId) => {
        if (!Number.isInteger(gameId)) {
          throw new Error('Invalid game ID')
        }

        const game =
          getGameDetails(gameId)

        if (!game) {
          throw new Error('Game not found')
        }

        const steamSource = game.sources.find(
          (source) => source.store === 'steam'
        )

        if (steamSource) {
          try {
            const options = await getSteamGridArtworkOptions(steamSource.store_game_id, 12)
            if (options.artwork.length) return options
          } catch (error) {
            if (error.message !== 'SteamGridDB HTTP 404') throw error
          }
        }

        return getSteamGridArtworkOptionsByName(
          game.title,
          12
        )
      }
    )

    ipcMain.handle(
      'games:setCoverOverride',
      (_event, gameId, coverUrl) => {
        if (!Number.isInteger(gameId)) {
          throw new Error('Invalid game ID')
        }

        if (
          typeof coverUrl !== 'string' ||
          !coverUrl.startsWith('https://')
        ) {
          throw new Error(
            'Invalid cover URL'
          )
        }

        return setCoverOverride(
          gameId,
          coverUrl
        )
      }
    )

    ipcMain.handle(
      'games:clearCoverOverride',
      (_event, gameId) => {
        if (!Number.isInteger(gameId)) {
          throw new Error('Invalid game ID')
        }

        return clearCoverOverride(gameId)
      }
    )

    ipcMain.handle('games:launch', (_event, gameId, sourceId, defaultsOnce) => {
      if (!Number.isInteger(gameId)) {
        throw new Error('Invalid game ID')
      }

      if (checking()) return { success: false, error: saves?.busy() ? 'Save operation in progress' : 'File check in progress' }
      if (libraries.moving()) return { success: false, error: 'Game move in progress' }
      if (queue.updatingGame(gameId)) return { success: false, error: 'Game update in progress' }
      return launchGame(gameId, {
        sourceId, settings: defaultsOnce === true ? undefined : gameSettings?.launch,
        onStarted: (title, control) => {
          activeGames.add(gameId)
          gameOverlay.start(gameId, title, control)
          resetControllerInput()
          // Weston kiosk stacks clients itself. Withdrawing the launcher while
          // Wine replaces its splash window can leave the output without focus.
          if (session === 'weston') return
          console.log('Game started — hiding launcher')

          if (
            mainWindow &&
            !mainWindow.isDestroyed()
          ) {
            mainWindow.hide()
          }
        },

        onExited: (method) => {
          gameOverlay.end(gameId)
          activeGames.delete(gameId)
          if (activeGames.size) return
          resetControllerInput()
          console.log('Game exited — restoring launcher')
          restoreLauncherWindow(method === 'steam' && session === 'weston')
        },

        onFailed: (method) => {
          gameOverlay.end(gameId)
          activeGames.delete(gameId)
          if (activeGames.size) return
          resetControllerInput()
          console.log('Game launch failed — restoring launcher')
          restoreLauncherWindow(method === 'steam' && session === 'weston')
        },
      })
    })

    ipcMain.handle(
      'games:install',
      (_event, gameId, sourceId) => {
        if (!Number.isInteger(gameId) || (sourceId !== undefined && !Number.isInteger(sourceId))) {
          throw new Error(
            'Invalid game ID'
          )
        }

        if (checking()) return { success: false, error: saves?.busy() ? 'Save operation in progress' : 'File check in progress' }
        if (libraries.moving()) return { success: false, error: 'Game move in progress' }
        return autoMouse.open(() => installGame(gameId, sourceId), isHandoff)
      }
    )

    ipcMain.handle('games:uninstall', (_event, gameId, sourceId) => {
      if (!Number.isInteger(gameId) || (sourceId !== undefined && !Number.isInteger(sourceId))) {
        throw new Error('Invalid game or source')
      }
      if (checking()) return { success: false, error: saves?.busy() ? 'Save operation in progress' : 'File check in progress' }
      if (libraries.moving()) return { success: false, error: 'Game move in progress' }
      if (queue.updatingGame(gameId)) return { success: false, error: 'Game update in progress' }
      return autoMouse.open(() => uninstallGame(gameId, sourceId), isHandoff)
    })

    ipcMain.handle('games:check-removal', (_event, gameId, sourceId) => {
      if (!Number.isInteger(gameId) || !Number.isInteger(sourceId)) {
        throw new Error('Invalid game or source')
      }
      return checkRemoval(gameId, sourceId)
    })

    ipcMain.handle(
      'games:install-status',
      async (_event, gameId) => {
        if (!Number.isInteger(gameId)) {
          throw new Error(
            'Invalid game ID'
          )
        }

        return await getGameInstallStatus(
          gameId
        )
      }
    )

    const updates = require('./services/steam-updates.cjs').createSteamUpdates()
    const queue = require('./services/update-queue.cjs').createUpdateQueue({
      moving: () => checking() || libraries.moving(), steam: updates,
      check: require('./services/store-updates.cjs').createStoreChecks(),
      openEa: () => autoMouse.open(() => eaApp.openEaApp('origin2://library/open')),
      idle: () => Boolean(!checking() && !inUse.get() && !libraries.moving() && mainWindow?.isFocused() && !activeGames.size),
      canOpenEa: () => Date.now() - lastControllerInput >= 30000 &&
        require('electron').powerMonitor.getSystemIdleTime() >= 30,
      notify: () => {
        if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('library:changed')
      },
    })
    const installs = require('./services/install-queue.cjs').createInstallQueue({
      db: libraryDb,
      start: (gameId, sourceId) => autoMouse.open(() => installGame(gameId, sourceId), isHandoff),
      blocked: () => checking() || libraries.moving() || queue.busy() || activeGames.size > 0 || !mainWindow?.isFocused() ||
        updates.snapshot().updates.some(item => ['Updating', 'Requested'].includes(item.state)),
    })
    const { powerMonitor, powerSaveBlocker } = require('electron')
    const focused = () => Boolean(mainWindow && !mainWindow.isDestroyed() && mainWindow.isFocused())
    const notifyPower = event => {
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('power:event', event)
    }
    powerPolicy = createPowerPolicy({
      vmware,
      db: libraryDb, busy: powerBusy, focused, blocker: powerSaveBlocker,
      suspend: valid => quick.apply('power', 'suspend', valid),
    })
    ipcMain.handle('power:config', async (event, minutes) => {
      if (event.senderFrame !== mainWindow?.webContents.mainFrame ||
          (minutes !== undefined && !focused())) throw Error('Launcher focus required')
      if (minutes && !(await quick.capabilities()).suspend) throw Error('Sleep unavailable')
      return powerPolicy.configure(minutes)
    })
    ipcMain.handle('power:poll', event => {
      if (event.senderFrame !== mainWindow?.webContents.mainFrame) return 0
      return powerPolicy.poll()
    })
    ipcMain.on('power:activity', event => {
      if (event.senderFrame === mainWindow?.webContents.mainFrame) powerPolicy.reset()
    })
    let restoreOnWake = false
    const sleeping = () => {
      restoreOnWake = focused() && !activeGames.size
      gameOverlay.close()
      powerPolicy.pause()
      resetControllerInput()
      notifyPower('suspend')
    }
    const waking = () => {
      powerPolicy.resume()
      lastControllerInput = Date.now()
      resetControllerInput()
      controller?.reconnect()
      if (restoreOnWake && !activeGames.size) restoreLauncherWindow()
      restoreOnWake = false
      notifyPower('resume')
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('library:changed')
    }
    powerMonitor.on('suspend', sleeping)
    powerMonitor.on('resume', waking)
    const protection = setInterval(() => {
      try { powerPolicy.protect() } catch { console.warn('Power protection unavailable') }
    }, 10000)
    app.once('before-quit', () => {
      clearInterval(protection)
      powerMonitor.off('suspend', sleeping)
      powerMonitor.off('resume', waking)
      powerPolicy.release()
    })
    ipcMain.handle('installs:queue', () => installs.snapshot())
    ipcMain.handle('installs:change', (_event, action, id) => installs.change(action, id))
    const installTimer = setInterval(() => {
      installs.tick().catch(() => console.warn('Could not start queued installation'))
    }, 3000)
    app.once('before-quit', () => clearInterval(installTimer))
    const checkUpdates = () => queue.tick().catch(() => console.warn('Update check unavailable'))
    const updateTimer = setInterval(checkUpdates, 30000)
    app.once('before-quit', () => clearInterval(updateTimer))
    ipcMain.handle('stores:updates', (_event, force) => queue.snapshot(force === true))
    ipcMain.handle('stores:update-game', (_event, id) => libraries.moving() ? { success: false, reason: 'busy' } : queue.request(id))
    ipcMain.handle('updates:settings', () => queue.settings())
    ipcMain.handle('updates:cycle', (_event, key) => queue.cycleSetting(key))
    const { createSampler } = require('./services/transfer-stats.cjs')
    const installRates = createSampler()
    const patchRates = createSampler()
    ipcMain.handle('steam:updates', () => {
      const snapshot = updates.snapshot()
      return { ...snapshot, updates: patchRates(snapshot.updates) }
    })
    ipcMain.handle('steam:update-game', (_event, id) => (checking() || libraries.moving() || queue.busy()) ? { success: false, reason: 'busy' } : updates.request(id))
    ipcMain.handle('updates:set-auto', (_event, value) => {
      const enabled = updates.setEnabled(value)
      if (enabled) void checkUpdates()
      return enabled
    })
    ipcMain.handle('steam:open-downloads', () =>
      autoMouse.open(async () => {
        const result = await require('./installers/steam.cjs').openSteamDownloads()
        if (result.success) {
          await new Promise(resolve => setTimeout(resolve, 800))
          await raiseWindow('steam')
        }
        return result
      }))

    ipcMain.handle('games:download-tasks', async () =>
      installRates(await getDownloadTasks())
    )

    ipcMain.handle('games:cancel-install', (_event, gameId, sourceId) => {
      if (!Number.isInteger(gameId) || (sourceId !== undefined && !Number.isInteger(sourceId))) {
        throw new Error('Invalid game ID')
      }

      return cancelGameInstall(gameId, sourceId)
    })

    ipcMain.handle('games:dismiss-download', (_event, gameId, sourceId) => {
      if (!Number.isInteger(gameId) || (sourceId !== undefined && !Number.isInteger(sourceId))) {
        throw new Error('Invalid game ID')
      }

      return dismissDownloadTask(gameId, sourceId)
    })

    ipcMain.handle('steam:sync', async () => {
      try {
        const ownedGames = await getOwnedSteamGames()
        const ownedResult = importOwnedSteamGames(ownedGames)
        const steamResult = syncSteam()
        recordProviderSync('steam', {
          success: true,
          gameCount: ownedResult.total,
        })

        refreshCompatibilityInBackground()

        return {
          success: true,
          ...steamResult,
          account: ownedResult,
        }
      } catch (error) {
        recordProviderSync('steam', {
          success: false,
          error: error.message,
        })
        console.error('Manual Steam sync failed:', error)

        return {
          success: false,
          found: false,
          games: [],
          error: error.message,
        }
      }
    })

    ipcMain.handle('epic:sync', async () => {
      try {
        const epicResult = await syncEpic()
        recordProviderSync('epic', {
          success: true,
          gameCount: epicResult.found,
        })
        let metadataResult = null

        try {
          metadataResult = await refreshSteamMetadata({
            force: true,
            store: 'epic',
          })
        } catch (error) {
          console.warn('Epic metadata refresh failed:', error.message)
        }

        refreshCompatibilityInBackground()

        return {
          success: true,
          ...epicResult,
          metadata: metadataResult,
        }
      } catch (error) {
        recordProviderSync('epic', {
          success: false,
          error: error.message,
        })
        console.error('Manual Epic sync failed:', error)

        return {
          success: false,
          found: false,
          games: [],
          error: error.message,
        }
      }
    })

    ipcMain.handle('ea:sync', async () => {
      try {
        const result = eaService.syncEa()
        recordProviderSync('ea', { success: true, gameCount: result.found })
        try {
          await refreshSteamMetadata({ store: 'ea' })
        } catch (error) {
          console.warn('EA metadata refresh failed:', error.message)
        }
        refreshCompatibilityInBackground()
        return { success: true, ...result, games: [] }
      } catch (error) {
        recordProviderSync('ea', { success: false, error: error.message })
        console.error('EA sync failed:', error)
        return { success: false, found: 0, games: [], error: error.message }
      }
    })

    ipcMain.handle('ea:status', () => eaService.getEaConnectionStatus())
    ipcMain.handle('ea:install-app', async () => {
      try {
        await eaApp.installEaApp()
        return { success: true }
      } catch (error) {
        return { success: false, error: error.message }
      }
    })
    ipcMain.handle('ea:open-app', () => autoMouse.open(async () => await raiseWindow('ea') ? { success: true } : eaApp.openEaApp()))
    ipcMain.handle('ea:set-play-member', (_event, enabled) =>
      eaService.setEaPlayEnabled(enabled === true)
    )

    ipcMain.handle('gog:sync', async () => {
      try {
        const result = await gogService.syncGog()
        recordProviderSync('gog', { success: true, gameCount: result.found })
        try {
          await refreshSteamMetadata({ store: 'gog' })
        } catch (error) {
          console.warn('GOG metadata refresh failed:', error.message)
        }
        refreshCompatibilityInBackground()
        return { success: true, ...result }
      } catch (error) {
        recordProviderSync('gog', { success: false, error: error.message })
        console.error('GOG sync failed:', error.message)
        return { success: false, found: 0, error: error.message }
      }
    })

    ipcMain.handle('gog:connect', async () => {
      try {
        await gogService.connectGog(openGogLogin)
        return { success: true }
      } catch (error) {
        return { success: false, error: error.message }
      }
    })

    ipcMain.handle('gog:disconnect', async () => {
      const result=gogService.disconnectGog()
      await require('electron').session.fromPartition('persist:finalform-gog-login').clearStorageData()
      return result
    })

    ipcMain.handle('epic:status', async () => {
      return await getEpicConnectionStatus()
    })

    ipcMain.handle('providers:status', async () => {
      const syncStatus = getProviderSyncStatus()
      const epicConnection = await getEpicConnectionStatus()
      const eaConnection = eaService.getEaConnectionStatus()
      const gogConnection = gogService.getGogConnectionStatus()

      return {
        steam: {
          ...syncStatus.steam,
          configured: Boolean(
            process.env.STEAM_WEB_API_KEY && process.env.STEAM_ID
          ),
          connected: Boolean(syncStatus.steam.lastSuccessAt),
        },
        epic: {
          ...syncStatus.epic,
          configured: epicConnection.available,
          connected: epicConnection.connected,
          error: epicConnection.error ?? syncStatus.epic.error,
        },
        ea: {
          ...syncStatus.ea,
          configured: eaConnection.available,
          connected: eaConnection.connected,
          error: eaConnection.error ?? syncStatus.ea.error,
          installing: eaConnection.installing,
          installMessage: eaConnection.installMessage,
          eaPlay: eaConnection.eaPlay,
        },
        gog: {
          ...syncStatus.gog,
          configured: gogConnection.available,
          connected: gogConnection.connected,
          error: gogConnection.error ?? syncStatus.gog.error,
          username: gogConnection.username,
        },
      }
    })

    ipcMain.handle('launcher:show', () => {
      restoreLauncherWindow()
      return { success: true }
    })

    ipcMain.handle('launcher:hide', () => {
      if (
        mainWindow &&
        !mainWindow.isDestroyed()
      ) {
        mainWindow.hide()
      }

      return { success: true }
    })

    ipcMain.handle(
      'games:runtime-status',
      async (_event, gameId) => {
        return getGameRuntimeStatus(gameId)
      }
    )

  createWindow()
  const notifyLibrary = () => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('library:changed')
  }
  let starting = true
  const refresh = require('./services/library-refresh.cjs').createRefresh({
    busy:()=>starting || checking() || activeGames.size || queue.busy() || installs.busy() || libraries.moving() || inUse.get(),
    providers:{
      steam:async()=>process.env.STEAM_WEB_API_KEY && process.env.STEAM_ID &&
        importOwnedSteamGames(await getOwnedSteamGames(),{additionsOnly:true}),
      epic:async()=>(await getEpicConnectionStatus()).connected && syncEpic({additionsOnly:true}),
      gog:()=>gogService.getGogConnectionStatus().connected && gogService.syncGog({additionsOnly:true}),
      ea:()=>eaService.getEaConnectionStatus().connected && eaService.syncEa(),
    },
    record:recordProviderSync,
    count:store=>libraryDb.prepare('SELECT count(*) AS n FROM game_sources WHERE store=? AND owned=1').get(store).n,
    changed(store) {
      notifyLibrary()
      void refreshSteamMetadata({store}).then(()=>{
        notifyLibrary()
        return info.fixArtwork(libraryDb,notifyLibrary,store)
      }).catch(()=>{})
      refreshCompatibilityInBackground()
    }
  })
  let timer
  let followup
  const schedule = () => {
    clearTimeout(timer)
    timer=setTimeout(()=>void refresh(),2000)
    clearTimeout(followup)
    followup=setTimeout(()=>void refresh(),45000)
  }
  app.on('browser-window-focus', (_event,win)=>{if(win===mainWindow) schedule()})
  const interval=setInterval(()=>void refresh(),5*60*1000)
  app.once('before-quit',()=>{clearInterval(interval); clearTimeout(timer); clearTimeout(followup)})
  void syncStartupLibraryInBackground().finally(()=>{
    starting=false
    void info.fixArtwork(libraryDb,notifyLibrary).catch(()=>{})
    schedule()
  })

function restoreLauncherWindow(remap = false) {
  if (!mainWindow || mainWindow.isDestroyed()) {
    return
  }

  // Weston kiosk presents the last mapped client. A focus request alone
  // can leave the Steam library above an already visible Electron window.
  if (remap && mainWindow.isVisible()) mainWindow.hide()
  if (mainWindow.isMinimized()) mainWindow.restore()
  mainWindow.show()
  mainWindow.moveTop()
  mainWindow.focus()
}

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow()
    }
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

app.on('before-quit', () => {
  inputGeneration++
  external.stop()
  autoMouse.cancel()
  gameOverlay?.stop()
  controller?.stop()
  discordBridge?.stop()
  closeAllKiosks()
})

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => {
    closeAllKiosks()
    app.quit()
  })
}
