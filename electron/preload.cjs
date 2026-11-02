const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('launcher', {
  platform: process.platform,
  version: '0.1.0',

  getGames: () => ipcRenderer.invoke('games:getAll'),

  getGameDetails: (gameId) =>
    ipcRenderer.invoke('games:getDetails', gameId),

  getGameInstallStatus: (gameId) =>
    ipcRenderer.invoke(
      'games:install-status',
      gameId
    ),

  getDownloadTasks: () =>
    ipcRenderer.invoke('games:download-tasks'),

  cancelGameInstall: (gameId) =>
    ipcRenderer.invoke('games:cancel-install', gameId),

  dismissDownloadTask: (gameId) =>
    ipcRenderer.invoke('games:dismiss-download', gameId),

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

  installGame: (gameId) =>
    ipcRenderer.invoke(
      'games:install',
      gameId
    ),

  uninstallGame: (gameId) =>
    ipcRenderer.invoke(
      'games:uninstall',
      gameId
    ),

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
