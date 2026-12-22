export {}

declare global {
  type ControllerStatus = 'searching' | 'connected' | 'disconnected' | 'unsupported' | 'denied'

  type ControllerCommand =
    | 'up'
    | 'down'
    | 'left'
    | 'right'
    | 'select'
    | 'back'
    | 'menu'
    | 'secondary'

  type InstallState =
    | 'not_installed'
    | 'downloading'
    | 'installing'
    | 'uninstalling'
    | 'installed'
    | 'unknown'
    | 'failed'
    | 'cancelled'

  interface Game {
    id: number
    title: string
    description: string | null
    cover_image: string | null
    hero_image: string | null
    stores: string
    last_played_at: string | null
    compat_verdict: 'ok' | 'blocked' | 'unknown' | null
    compat_reason: string | null
    installed: number
  }

  interface GameSource {
    source_id: number
    store: string
    store_game_id: string
    owned: number
    install_state: string | null
    install_path: string | null
    launch_method: string | null
    launch_target: string | null
  }

  interface GameDetails {
    id: number
    title: string
    description: string | null
    cover_image: string | null
    hero_image: string | null
    sources: GameSource[]
    session_count: number
    last_played_at: string | null
    total_play_seconds: number
    compatibility: {
      verdict: 'ok' | 'blocked' | 'unknown'
      reason: string | null
      source: string | null
      reference_url: string | null
    } | null
  }

  interface GameInstallStatus {
    store?: string

    state: InstallState

    appId?: string
    name?: string

    stateFlags?: number

    progress: number

    downloadedBytes: number
    totalBytes: number

    stagingProgress?: number
    stagedBytes?: number
    totalStageBytes?: number

    sizeOnDisk?: number

    libraryPath?: string
    manifestPath?: string
    error?: string
  }

  interface DownloadTask {
    game_id: number
    title: string
    cover_image: string | null
    store: string
    store_game_id: string
    state: InstallState
    source_id: number
    phase?: string
    external?: boolean
    unavailable?: boolean
    progress: number | null
    downloadedBytes: number
    totalBytes: number
    error?: string | null
  }

  interface ArtworkOption {
    id: number
    url: string
    width: number
    height: number
    score: number
  }

  interface ArtworkOptionsResult {
    game: {
      id: number
      name: string | null
    } | null

    artwork: ArtworkOption[]
  }

  interface LauncherActionResult {
    sessionId?: number
    success: boolean
    error?: string
  }

  interface SteamSyncResult {
    success: boolean
    found: boolean
    games: unknown[]
    error?: string
  }

  interface EpicConnectionStatus {
    available: boolean
    connected: boolean
    foundGames: number
    error: string | null
  }

  interface ProviderSyncStatus {
    store: 'steam' | 'epic' | 'ea' | 'gog'
    syncState: 'never' | 'connected' | 'error'
    lastAttemptAt: string | null
    lastSuccessAt: string | null
    gameCount: number
    error: string | null
    configured: boolean
    connected: boolean
    installing?: boolean
    installMessage?: string | null
    eaPlay?: boolean
    username?: string | null
  }

  interface AccountLinkStatus {
    status: 'loading' | 'unlinked' | 'pending' | 'linked' | 'error'
    userCode?: string
    verificationUrl?: string
    expiresAt?: number
    user?: {
      id: string
      email: string
      display_name: string
      email_verified: boolean
    }
    message?: string | null
  }

  type StreamingServiceId =
    | 'netflix'
    | 'prime-video'
    | 'disney-plus'
    | 'youtube'
    | 'hulu'
    | 'max'
    | 'apple-tv'
    | 'peacock'
    | 'paramount-plus'
    | 'spotify'

  interface TailscaleStatus {
    installed: boolean
    connected: boolean
    backendState: string
    tailnet: string | null
    deviceName: string | null
    authUrl?: string
    message: string | null
    installing?: boolean
    installMessage?: string | null
  }

  interface SpotifyStatus {
    installed: boolean
    installing: boolean
    installMessage: string | null
  }

  interface DiscordStatus {
    installed: boolean
    installing: boolean
    installMessage: string | null
  }

  interface Window {
    launcher: {
      platform: string
      version: string

      getGames: () =>
        Promise<Game[]>

      getGameDetails: (
        gameId: number
      ) =>
        Promise<GameDetails | null>

      getArtworkOptions: (
        gameId: number
      ) =>
        Promise<ArtworkOptionsResult>

      setCoverOverride: (
        gameId: number,
        coverUrl: string
      ) =>
        Promise<unknown>

      clearCoverOverride: (
        gameId: number
      ) =>
        Promise<unknown>

      installGame: (
        gameId: number, sourceId?: number
      ) =>
        Promise<LauncherActionResult>

      uninstallGame: (gameId: number, sourceId: number) =>
        Promise<{ success: boolean; error?: string; handedOff?: boolean; message?: string }>
      checkRemoval: (gameId: number, sourceId: number) =>
        Promise<{ removed?: boolean; unavailable?: boolean; error?: string }>

      launchGame: (
        gameId: number
      ) =>
        Promise<LauncherActionResult>

      hideWindow: () => Promise<{ success: boolean }>

      showWindow: () => Promise<{ success: boolean }>

      getGameInstallStatus: (
        gameId: number
      ) => Promise<{
        state:
          | 'not_installed'
          | 'downloading'
          | 'installing'
          | 'uninstalling'
          | 'installed'
          | 'unknown'
          | 'failed'
          | 'cancelled'
        progress: number
        appId?: string
        name?: string
        downloadedBytes?: number
        totalBytes?: number
        sizeOnDisk?: number
        error?: string
      }>

      getDownloadTasks: () => Promise<DownloadTask[]>

      cancelGameInstall: (gameId: number, sourceId?: number) => Promise<{
        success: boolean
        error?: string
      }>

      dismissDownloadTask: (gameId: number, sourceId?: number) => Promise<boolean>

      syncSteam: () =>
        Promise<SteamSyncResult>

      syncEpic: () =>
        Promise<SteamSyncResult>

      getEpicConnectionStatus: () =>
        Promise<EpicConnectionStatus>

      syncEa: () => Promise<SteamSyncResult>

      installEaApp: () => Promise<{ success: boolean; error?: string }>

      openEaApp: () => Promise<{ success: boolean; error?: string }>

      setEaPlayMember: (enabled: boolean) => Promise<boolean>

      syncGog: () =>
        Promise<{ success: boolean; found: number; added?: number; installed?: number; error?: string }>

      connectGog: () => Promise<{ success: boolean; error?: string }>

      disconnectGog: () => Promise<{ success: boolean }>

      getProviderSyncStatus: () =>
        Promise<{
          steam: ProviderSyncStatus
          epic: ProviderSyncStatus
          ea: ProviderSyncStatus
          gog: ProviderSyncStatus
        }>

      getAccountLinkStatus: () => Promise<AccountLinkStatus>

      beginAccountLink: () => Promise<AccountLinkStatus>

      openAccountVerification: () => Promise<{ success: boolean }>

      cancelAccountLink: () => Promise<AccountLinkStatus>

      unlinkAccount: () => Promise<{
        status: 'unlinked'
        remoteRevoked: boolean
      }>

      openStreamingService: (serviceId: StreamingServiceId) => Promise<{
        player: 'desktop' | 'kiosk'
        url: string
      }>

      openJellyfin: (serverUrl?: string) => Promise<{
        player: 'desktop' | 'flatpak'
        url: string | null
      }>

      getJellyfinPlayerStatus: () => Promise<{
        installed: boolean
        installing: boolean
      }>

      installJellyfinDesktop: () => Promise<{
        installed: boolean
        player?: 'native' | 'flatpak'
        alreadyInstalled: boolean
      }>

      getSpotifyStatus: () => Promise<SpotifyStatus>

      installSpotify: () => Promise<{
        installed: boolean
        alreadyInstalled: boolean
      }>

      getDiscordStatus: () => Promise<DiscordStatus>

      installDiscord: () => Promise<{
        installed: boolean
        alreadyInstalled: boolean
      }>

      launchDiscord: () => Promise<{ launched: boolean }>

      getTailscaleStatus: () => Promise<TailscaleStatus>

      installTailscale: () => Promise<TailscaleStatus>

      connectTailscale: () => Promise<TailscaleStatus>

      disconnectTailscale: () => Promise<TailscaleStatus>


      getGameRuntimeStatus: (
        gameId: number
      ) =>
        Promise<{
          status:
            | 'stopped'
            | 'launching'
            | 'running'

          sessionId: number | null
          failed?: boolean
          startedAt?: string
        }>

      onLibraryChanged: (callback: () => void) => () => void

      getControllerStatus: () => Promise<ControllerStatus>
      onControllerStatus: (callback: (status: ControllerStatus) => void) => () => void
      onControllerCommand: (
        callback: (
          command: ControllerCommand
        ) => void
      ) => () => void
    }
  }
}