const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('launcher', {
  platform: process.platform,
  version: '0.1.0',

  setStoreLibrary: (store, id) => ipcRenderer.invoke('games:store-library', store, id),
  setDefaultLibrary: id => ipcRenderer.invoke('games:default-library', id),
  verifySteamFiles: sourceId => ipcRenderer.invoke('steam:verify-files', sourceId),
  moveGame: (sourceId, id) => ipcRenderer.invoke('games:move', sourceId, id),
  runners: (action, store, id) => ipcRenderer.invoke('system:runners', action, store, id),
  previewGameOverlay: () => ipcRenderer.invoke('overlay:preview'),
  softwareUpdate: (action, value) => ipcRenderer.invoke('system:software-update', action, value),
  startup: enabled => ipcRenderer.invoke('system:startup', enabled),
  audio: (action, value) => ipcRenderer.invoke('system:audio', action, value),
  display: (action, id) => ipcRenderer.invoke('system:display', action, id),
  wireless: request => ipcRenderer.invoke('system:wireless', request),
  powerConfig: minutes => ipcRenderer.invoke('power:config', minutes),
  powerPoll: () => ipcRenderer.invoke('power:poll'),
  powerActivity: () => ipcRenderer.send('power:activity'),
  onPower: callback => {
    const listener = (_, event) => callback(event)
    ipcRenderer.on('power:event', listener)
    return () => ipcRenderer.removeListener('power:event', listener)
  },
  quickStatus: () => ipcRenderer.invoke('quick:read'),
  changeQuick: (action, value) => ipcRenderer.invoke('quick:apply', action, value),
  browseStore: (store,key) => ipcRenderer.invoke('store:browse',store,key),
  discover: force => ipcRenderer.invoke('store:discover',force),
  comparePrices: id => ipcRenderer.invoke('store:compare',id),
  gameLanguage: value => ipcRenderer.invoke('games:language',value),
  gameInfo: id => ipcRenderer.invoke('games:info',id),
  openSteamSettings: () => ipcRenderer.invoke('steam:settings'),
  getStorage: () => ipcRenderer.invoke('games:storage'),
  getGames: async () => {
    const games = await ipcRenderer.invoke('games:getAll')
    ipcRenderer.send('console:ready')
    return games
  },

  getScreenshots: gameId => ipcRenderer.invoke('games:screenshots', gameId),
  saveWindowsPlan: (id, saved) => ipcRenderer.invoke('games:windows-plan', id, saved),
  setCompatibility: (sourceId, verdict) => ipcRenderer.invoke('games:compatibility', sourceId, verdict),
  getGameDetails: (gameId) =>
    ipcRenderer.invoke('games:getDetails', gameId),

  getGameInstallStatus: (gameId) =>
    ipcRenderer.invoke(
      'games:install-status',
      gameId
    ),

  updateSteamGame: id => ipcRenderer.invoke('steam:update-game', id),
  getUpdateSettings: () => ipcRenderer.invoke('updates:settings'),
  cycleUpdateSetting: key => ipcRenderer.invoke('updates:cycle', key),
  setAutomaticUpdates: enabled => ipcRenderer.invoke('updates:set-auto', enabled),
  updateStoreGame: sourceId => ipcRenderer.invoke('stores:update-game', sourceId),
  getStoreUpdates: force => ipcRenderer.invoke('stores:updates', force),
  getSteamUpdates: () => ipcRenderer.invoke('steam:updates'),
  openSteamDownloads: () => ipcRenderer.invoke('steam:open-downloads'),
  getInstallQueue: () => ipcRenderer.invoke('installs:queue'),
  changeInstallQueue: (action, id) => ipcRenderer.invoke('installs:change', action, id),
  getDownloadTasks: () =>
    ipcRenderer.invoke('games:download-tasks'),

  cancelGameInstall: (gameId, sourceId) =>
    ipcRenderer.invoke('games:cancel-install', gameId, sourceId),

  dismissDownloadTask: (gameId, sourceId) =>
    ipcRenderer.invoke('games:dismiss-download', gameId, sourceId),

  getArtworkOptions: (gameId) =>
    ipcRenderer.invoke(
      'games:getArtworkOptions',
      gameId
    ),

  setCoverOverride: (
    gameId,
    coverUrl
  ) =>
    ipcRenderer.invoke(
      'games:setCoverOverride',
      gameId,
      coverUrl
    ),

  clearCoverOverride: (gameId) =>
    ipcRenderer.invoke(
      'games:clearCoverOverride',
      gameId
    ),

  installGame: (gameId, sourceId) =>
    ipcRenderer.invoke(
      'games:install',
      gameId, sourceId
    ),

  uninstallGame: (gameId, sourceId) => ipcRenderer.invoke('games:uninstall', gameId, sourceId),
  checkRemoval: (gameId, sourceId) => ipcRenderer.invoke('games:check-removal', gameId, sourceId),

  gameSettings: (id, change) => ipcRenderer.invoke('games:settings', id, change),
  gameSaves: (id, action, backup) => ipcRenderer.invoke('games:saves', id, action, backup),
  recoverGame: (id, action) => ipcRenderer.invoke('games:recovery', id, action),
  launchGame: (gameId, sourceId, defaultsOnce) =>
    ipcRenderer.invoke('games:launch', gameId, sourceId, defaultsOnce),

  hideWindow: () =>
    ipcRenderer.invoke('launcher:hide'),

  showWindow: () =>
    ipcRenderer.invoke('launcher:show'),

  syncSteam: () =>
    ipcRenderer.invoke('steam:sync'),

  syncEpic: () =>
    ipcRenderer.invoke('epic:sync'),

  syncGog: () =>
    ipcRenderer.invoke('gog:sync'),

  connectGog: () =>
    ipcRenderer.invoke('gog:connect'),

  disconnectGog: () =>
    ipcRenderer.invoke('gog:disconnect'),

  getEpicConnectionStatus: () =>
    ipcRenderer.invoke('epic:status'),

  syncEa: () =>
    ipcRenderer.invoke('ea:sync'),

  installEaApp: () =>
    ipcRenderer.invoke('ea:install-app'),

  openEaApp: () =>
    ipcRenderer.invoke('ea:open-app'),

  setEaPlayMember: (enabled) =>
    ipcRenderer.invoke('ea:set-play-member', enabled),

  getProviderSyncStatus: () =>
    ipcRenderer.invoke('providers:status'),

  getAccountLinkStatus: () =>
    ipcRenderer.invoke('account:get-status'),

  beginAccountLink: () =>
    ipcRenderer.invoke('account:begin-link'),

  openAccountVerification: () =>
    ipcRenderer.invoke('account:open-verification'),

  cancelAccountLink: () =>
    ipcRenderer.invoke('account:cancel-link'),

  unlinkAccount: () =>
    ipcRenderer.invoke('account:unlink'),

  openStreamingService: (serviceId) =>
    ipcRenderer.invoke('media:open-streaming-service', serviceId),

  openJellyfin: (serverUrl) =>
    ipcRenderer.invoke('media:open-jellyfin', serverUrl),

  getJellyfinPlayerStatus: () =>
    ipcRenderer.invoke('media:jellyfin-player-status'),

  installJellyfinDesktop: () =>
    ipcRenderer.invoke('media:install-jellyfin-desktop'),

  getSpotifyStatus: () =>
    ipcRenderer.invoke('media:spotify-status'),

  installSpotify: () =>
    ipcRenderer.invoke('media:install-spotify'),

  getDiscordStatus: () =>
    ipcRenderer.invoke('social:discord-status'),

  installDiscord: () =>
    ipcRenderer.invoke('social:discord-install'),

  launchDiscord: () =>
    ipcRenderer.invoke('social:discord-launch'),

  getTailscaleStatus: () =>
    ipcRenderer.invoke('vpn:tailscale-status'),

  installTailscale: () =>
    ipcRenderer.invoke('vpn:tailscale-install'),

  connectTailscale: () =>
    ipcRenderer.invoke('vpn:tailscale-connect'),

  disconnectTailscale: () =>
    ipcRenderer.invoke('vpn:tailscale-disconnect'),


  onLibraryChanged: (callback) => {
    const listener = () => callback()

    ipcRenderer.on('library:changed', listener)

    return () => {
      ipcRenderer.removeListener('library:changed', listener)
    }
  },

  getGameRuntimeStatus: (gameId) =>
    ipcRenderer.invoke(
      'games:runtime-status',
      gameId
    ),

    getControllerStatus: () => ipcRenderer.invoke('controller:get-status'),
    onControllerStatus: (callback) => {
      const listener = (_event, status) => callback(status)
      ipcRenderer.on('controller:status', listener)
      return () => ipcRenderer.removeListener('controller:status', listener)
    },

    onControllerCommand: (callback) => {
      const listener = (_event, command) => {
        callback(command)
      }

      ipcRenderer.on(
        'controller:command',
        listener
      )

      return () => {
        ipcRenderer.removeListener(
          'controller:command',
          listener
        )
      }
    },
})
