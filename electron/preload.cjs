const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('launcher', {
  platform: process.platform,
  version: '0.1.0',

  getGames: async () => {
    const games = await ipcRenderer.invoke('games:getAll')
    ipcRenderer.send('console:ready')
    return games
  },

  getGameDetails: (gameId) =>
    ipcRenderer.invoke('games:getDetails', gameId),

  getGameInstallStatus: (gameId) =>
    ipcRenderer.invoke(
      'games:install-status',
      gameId
    ),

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

  launchGame: (gameId) =>
    ipcRenderer.invoke('games:launch', gameId),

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
