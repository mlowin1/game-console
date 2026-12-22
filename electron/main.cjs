require('dotenv').config()

const { app, BrowserWindow, ipcMain, safeStorage, shell } = require('electron')
const path = require('path')
const deployment = process.env.FINALFORM_RELEASE
if (deployment) {
  const profile = path.join(app.getPath('appData'), 'FinalForm-Test')
  require('node:fs').mkdirSync(profile, { recursive: true })
  app.setPath('userData', profile)
  ipcMain.once('console:ready', (event) => {
    if (event.sender !== mainWindow?.webContents) return
    require('node:fs').writeFileSync(path.join(__dirname, '..', '.ready'), deployment)
    console.info(JSON.stringify({ event: 'launcher.ready', release: deployment, version: app.getVersion() }))
  })
}
const { initializeDatabase } = require('./database/db.cjs')
const { seedDatabase } = require('./database/seed.cjs')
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
  openStreamingService,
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
    loginWindow.loadURL(url)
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

let mainWindow = null
let discordBridge = null
let controller = null
let inputGeneration = 0

function resetControllerInput() {
  inputGeneration++
  controller?.resetInput()
}
const activeGames = new Set()

function refreshCompatibilityInBackground() {
  refreshCompatibility()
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

    backgroundColor: '#111111',

    fullscreen: false,
    frame: !CONSOLE_MODE,
  
    autoHideMenuBar: true,

    webPreferences: {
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
  mainWindow.on('blur', resetControllerInput)
  mainWindow.on('focus', resetControllerInput)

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
    mainWindow = null
  })
}

app.whenReady().then(async () => {
  initializeDatabase()
  seedDatabase()
  closeStaleSessions()

  const accountLinkService = new AccountLinkService({
    safeStorage,
    tokenPath: path.join(app.getPath('userData'), 'account-credential.json'),
    accountUrl: process.env.FINALFORM_ACCOUNT_URL || 'http://localhost:3001',
    openExternal: (url) => shell.openExternal(url),
  })

  ipcMain.handle('account:get-status', () => accountLinkService.getStatus())
  ipcMain.handle('account:begin-link', () => accountLinkService.beginLink())
  ipcMain.handle('account:open-verification', () => accountLinkService.openVerificationPage())
  ipcMain.handle('account:cancel-link', () => accountLinkService.cancelLink())
  ipcMain.handle('account:unlink', () => accountLinkService.unlink())

  const tailscaleService = createTailscaleService({
    openExternal: (url) => shell.openExternal(url),
  })

  ipcMain.handle('media:open-streaming-service', (_event, id) =>
    openStreamingService(id)
  )
  ipcMain.handle('media:open-jellyfin', (_event, url) =>
    openJellyfin(url)
  )
  ipcMain.handle('media:jellyfin-player-status', () => getJellyfinPlayerStatus())
  ipcMain.handle('media:install-jellyfin-desktop', () => installJellyfinDesktop())
  ipcMain.handle('media:spotify-status', () => getSpotifyStatus())
  ipcMain.handle('media:install-spotify', () => installSpotify())
  ipcMain.handle('social:discord-status', () => getDiscordStatus())
  ipcMain.handle('social:discord-install', () => installDiscord())
  ipcMain.handle('social:discord-launch', () => launchDiscord())
  ipcMain.handle('vpn:tailscale-status', () => tailscaleService.getStatus())
  ipcMain.handle('vpn:tailscale-install', () => tailscaleService.install())
  ipcMain.handle('vpn:tailscale-connect', () => tailscaleService.connect())
  ipcMain.handle('vpn:tailscale-disconnect', () => tailscaleService.disconnect())

    discordBridge = createDiscordControllerBridge({
      isLauncherFocused: () =>
        Boolean(mainWindow && !mainWindow.isDestroyed() && mainWindow.isFocused()),
      onMenu: restoreLauncherWindow,
    })

    controller = startController({
      onCommand(command) {
        if (activeGames.size) return
        if (command === 'back' && closeActiveKiosk()) {
          restoreLauncherWindow()
          return
        }
        if (mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible() && mainWindow.isFocused()) {
          mainWindow.webContents.send('controller:command', command)
          return
        }
        const generation = inputGeneration
        void discordBridge.handleCommand(command, () => generation === inputGeneration).catch(error => {
          console.error('Discord controller input failed:', error)
        })
      },
      onStatus(status) {
        inputGeneration++
        console.info(JSON.stringify({ event: 'controller.status', status }))
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('controller:status', status)
        }
      },
    })
    ipcMain.handle('controller:get-status', () => controller.getStatus())

    ipcMain.handle('games:getAll', () => {
      return getGames()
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
          return getSteamGridArtworkOptions(
            steamSource.store_game_id,
            12
          )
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

    ipcMain.handle('games:launch', (_event, gameId) => {
      if (!Number.isInteger(gameId)) {
        throw new Error('Invalid game ID')
      }

      return launchGame(gameId, {
        onStarted: () => {
          activeGames.add(gameId)
          resetControllerInput()
          console.log('Game started — hiding launcher')

          if (
            mainWindow &&
            !mainWindow.isDestroyed()
          ) {
            mainWindow.hide()
          }
        },

        onExited: () => {
          activeGames.delete(gameId)
          if (activeGames.size) return
          resetControllerInput()
          console.log('Game exited — restoring launcher')
          restoreLauncherWindow()
        },

        onFailed: () => {
          activeGames.delete(gameId)
          if (activeGames.size) return
          resetControllerInput()
          console.log('Game launch failed — restoring launcher')
          restoreLauncherWindow()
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

        return installGame(gameId, sourceId)
      }
    )

    ipcMain.handle('games:uninstall', (_event, gameId, sourceId) => {
      if (!Number.isInteger(gameId) || (sourceId !== undefined && !Number.isInteger(sourceId))) {
        throw new Error('Invalid game or source')
      }
      return uninstallGame(gameId, sourceId)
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

    ipcMain.handle('games:download-tasks', async () =>
      getDownloadTasks()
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
    ipcMain.handle('ea:open-app', () => eaApp.openEaApp())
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

    ipcMain.handle('gog:disconnect', () => gogService.disconnectGog())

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
  void syncStartupLibraryInBackground()

function restoreLauncherWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) {
    return
  }

  mainWindow.show()

  if (mainWindow.isMinimized()) {
    mainWindow.restore()
  }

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
