export {}

declare global {
  type GameInfo = { description?:string; installed?:number; download?:number; size?:number; installer?:string; required?:string }
  type ShopCard = { id:number; title:string; price:number|null; discount:number; image?:string; reason?:string }
  type ShopFeed = { popular:ShopCard[]; deals:ShopCard[]; picks:ShopCard[]; fresh:ShopCard[]; time:number }
  type ShopOffer = { name:string; price:number; store:'steam'|'epic'|'gog'|'ea'|'partner'; key:string; via:string }
  type Comparison = { search?:ShopOffer[]; offers:ShopOffer[]; checked:number; partial:boolean; description?:string; required?:string }
  type SaveAction = 'read' | 'backup' | 'restore'
  type SaveBackup = { id: string; created: number; count: number; bytes: number; safety: boolean }
  type SaveStatus = { label?: string; count?: number; latest?: number; bytes?: number
    cloud: string; backups: SaveBackup[]; message?: string }
  type RecoveryAction = 'diagnose' | 'verify' | 'repair' | 'reset' | 'status'
  type RecoveryReport = { message: string; working?: boolean; repairable?: boolean }
  type GameField = 'runner' | 'engine' | 'resolution' | 'display' | 'graphics'
  type PerformanceField = 'preset' | 'cap' | 'scale' | 'filter' | 'monitor'
  type GameChange = { field: GameField | PerformanceField; value: string } | null
  type GameOptions = {
    displayInfo: string
    knytt: boolean
    automatic: string | null
    performance: {
      values: Record<PerformanceField, string>
      choices: Partial<Record<PerformanceField, string[]>>
      notes: string[]
      steam: string
    }
    values: Record<GameField, string>
    choices: Partial<Record<GameField, string[]>>
    tools: { current?: string; available: { id: string; name: string; origin: string }[] } | null
    args: string[]
  }
  type RunnerStore = 'gog' | 'ea' | 'epic'
  type RunnerStatus = {
    tools: { id: string; kind: 'wine' | 'proton'; name: string; origin: string; build: string; file: string }[]
    choices: { store: RunnerStore; active?: string; recommended?: string; saved: string; available: string[]; busy: boolean }[]
  }
  type SoftwareStatus = {
    current: string; pending: string; automatic: boolean; failed: boolean; busy: boolean; session: boolean
  }
  type AudioAction = 'read' | 'volume' | 'mute' | 'output' | 'gain' | 'micMute' | 'input' | 'test'
  type AudioStatus = QuickStatus & { inputs: QuickStatus['outputs']; gain: number | null; micMuted: boolean }
  type DisplayAction = 'read' | 'preview' | 'keep' | 'revert'
  type DisplayStatus = {
    name?: string; scope?: string; editable?: boolean; error?: string; pending?: boolean
    modes?: { id: string; width: number; height: number; hz: number; current: boolean }[]
  }
  type WirelessAction = 'read' | 'scan' | 'on' | 'off' | 'connect' | 'disconnect' | 'pair' | 'forget'
  type WirelessStatus = {
    enabled?: boolean
    device?: string
    error?: string
    items?: { id: string; name: string; connected: boolean; security?: string; signal?: number; saved?: boolean; address?: string; paired?: boolean }[]
    profiles?: { id: string; name: string }[]
  }
  type QuickStatus = {
    power?: Record<string, boolean>
    powerBusy?: boolean
    vmware?: boolean
    session?: 'gamescope' | 'weston' | null
    volume: number | null
    muted: boolean
    outputs: { id: string; label: string; active: boolean }[]
    network: string[]
    mode: string
    modes: string[]
    battery: number | null
  }

  type InstallLocation = { id: string; label: string }
  type LibrarySettings = {
    locations: InstallLocation[]
    defaultId: string
    steamLocations: InstallLocation[]
    steamDefault: string
    eaDefault: string
  }
  type StorageReport = LibrarySettings & {
    primary: string
    drives: { mount: string; total: number; used: number; available: number }[]
    games: { id: number; title: string; sourceId: number; store: string; libraryId?: string; needsVerification?: boolean; mount: string | null; bytes: number | null }[]
  }

  type ControllerStatus = 'searching' | 'connected' | 'disconnected' | 'unsupported' | 'denied'

  type ControllerCommand =
    | 'scrollUp' | 'scrollDown'
    | 'triangle'
    | 'up'
    | 'down'
    | 'left'
    | 'right'
    | 'select'
    | 'back'
    | 'menu'
    | 'secondary'
    | 'previousTab'
    | 'nextTab'

  type InstallState =
    | 'not_installed'
    | 'downloading'
    | 'installing'
    | 'uninstalling'
    | 'installed'
    | 'unknown'
    | 'failed'
    | 'cancelled'

  type LocalVerdict = 'verified' | 'setup' | 'blocked' | 'windows'
  type Compatibility = LocalVerdict | 'playable' | 'unknown'
  interface WindowsEdition {
    target: { environment: 'windows'; store: string; appId: string; client: string; provider: null }
    category: 'required' | 'restricted' | 'review' | null
    saved: boolean
    installed: boolean
    platforms: string | null
    checked: string | null
  }
  interface Game {
    windows?: WindowsEdition[]
    id: number
    title: string
    description: string | null
    cover_image: string | null
    hero_image: string | null
    stores: string
    last_played_at: string | null
    compat_verdict: Compatibility
    compat_by_store: Record<string, Compatibility>
    compat_store: string
    installed: number
  }

  interface GameSource {
    windows?: WindowsEdition | null
    local_verdict: LocalVerdict | null
    tested_at: string | null
    checked_at: string | null
    verdict: Compatibility
    reason: string | null
    report_source: string | null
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

  interface TransferStats {
    bytesPerSecond?: number
    etaSeconds?: number
  }

  interface StoreCheck {
    store: 'epic' | 'ea' | 'gog'
    checked: number
    total: number
    reportedAt: number | null
    updates: (TransferStats & { id: number; sourceId: number; title: string; store: StoreCheck['store']; state: string; progress?: number })[]
  }

  type SteamworksUpdate = { state: string; scheduledAt: number | null }
  interface SteamUpdate extends TransferStats {
    state: 'Updating' | 'Requested' | 'Paused' | 'Update pending' | 'Not started'
    id: number
    title: string
    appId: string
    paused: boolean
    downloadedBytes: number
    totalBytes: number
  }

  type QueueAction = 'add' | 'remove' | 'first' | 'start' | 'pause'
  interface InstallQueue {
    running: boolean
    items: { gameId: number; sourceId: number; store: string; title: string }[]
  }

  interface DownloadTask extends TransferStats {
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
      runners: (action: 'read' | 'set', store?: RunnerStore, id?: string) => Promise<RunnerStatus>
      previewGameOverlay: () => Promise<void>
      softwareUpdate: (action: 'read' | 'automatic' | 'install', value?: boolean | string) => Promise<SoftwareStatus | null>
      startup: (enabled?: boolean) => Promise<boolean | null>
      audio: (action: AudioAction, value?: string | number) => Promise<AudioStatus>
      display: (action: DisplayAction, id?: string) => Promise<DisplayStatus>
      wireless: (request: { kind: 'wifi' | 'bluetooth'; action: WirelessAction; id?: string; password?: string }) => Promise<WirelessStatus>
      powerConfig: (minutes?: number) => Promise<{ minutes: number; failed: boolean; vmware: boolean }>
      powerPoll: () => Promise<number>
      powerActivity: () => void
      onPower: (callback: (event: 'suspend' | 'resume') => void) => () => void
      quickStatus: () => Promise<QuickStatus>
      changeQuick: (action: string, value?: string | number) => Promise<QuickStatus>
      platform: string
      version: string

      setStoreLibrary: (store: 'ea' | 'steam', id: string) => Promise<LibrarySettings>
      setDefaultLibrary: (id: string) => Promise<LibrarySettings>
      verifySteamFiles: (sourceId: number) => Promise<{ success: boolean; error?: string }>
      moveGame: (sourceId: number, id: string) => Promise<{ success: boolean; needsVerification?: boolean; verified?: boolean; verificationPending?: boolean; error?: string }>
      browseStore: (store: ShopOffer['store'], key?:string) => Promise<void>
      discover: (force?:boolean) => Promise<ShopFeed>
      comparePrices: (id:number) => Promise<Comparison>
      gameLanguage: (language?:string) => Promise<string>
      gameInfo: (id:number) => Promise<GameInfo>
      openSteamSettings: () => Promise<{ success: boolean; error?: string }>
      getStorage: () => Promise<StorageReport>
      getScreenshots: (gameId: number) => Promise<string[]>
      getGames: () =>
        Promise<Game[]>

      saveWindowsPlan: (id: number, saved: boolean) => Promise<void>
      setCompatibility: (sourceId: number, verdict: LocalVerdict | null) => Promise<void>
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

      gameSettings: (sourceId: number, change?: GameChange) => Promise<GameOptions>
      gameSaves: (id: number, action: SaveAction, backup?: string) => Promise<SaveStatus>
      recoverGame: (id: number, action: RecoveryAction) => Promise<RecoveryReport | null>
      launchGame: (
        gameId: number, sourceId?: number, defaultsOnce?: boolean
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

      updateSteamGame: (id: string) => Promise<{ success: boolean; reason?: string }>
      getUpdateSettings: () => Promise<{ label: string; allowed: boolean; reduced: boolean }>
      cycleUpdateSetting: (key: 'window' | 'reduced') => Promise<{ label: string; allowed: boolean; reduced: boolean }>
      setAutomaticUpdates: (enabled: boolean) => Promise<boolean>
      updateStoreGame: (sourceId: number) => Promise<{ success: boolean; reason?: string; handedOff?: boolean }>
      getStoreUpdates: (force: boolean) => Promise<StoreCheck[]>
      getSteamUpdates: () => Promise<{ automatic: boolean; steamworks: SteamworksUpdate | null; updates: SteamUpdate[]; unavailable: boolean }>
      openSteamDownloads: () => Promise<{ success: boolean; error?: string }>
      getInstallQueue: () => Promise<InstallQueue>
      changeInstallQueue: (action: QueueAction, id?: number) => Promise<InstallQueue>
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