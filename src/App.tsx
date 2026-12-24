import { Discovery } from './Discovery'
import { PlanFilters, PlanLabel, planMatch, type PlanFilter } from './WindowsPlan'
import { GameSettings } from './GameSettings'
import { CompatibilityFilters, CompatibilityReport, RatingBadge, ratingFor, ratings, type RatingFilter } from './Compatibility'
import Runners from './Runners'
import SoftwareUpdates from './SoftwareUpdates'
import ControllerKeyboard from './ControllerKeyboard'
import { controlsIn, focusControl, moveFocus, scrollPage } from './navigation'
import { recoveryFor, waitForRemoval, type Recovery } from './recovery'
import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import {
  ArrowDownToLine,
  Bell,
  Heart,
  ChevronRight,
  CircleCheck,
  Clock3,
  Download,
  ExternalLink,
  Gamepad2,
  Grid2X2,
  HardDrive,
  House,
  Keyboard,
  Library,
  Link2,
  List,
  Monitor,
  Network,
  Play,
  Power,
  RefreshCw,
  Search,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Store,
  TriangleAlert,
  Tv,
  UserRound,
  UsersRound,
  Volume2,
} from 'lucide-react'
import {
  siBattledotnet,
  siEa,
  siEpicgames,
  siGogdotcom,
  siItchdotio,
  siPlaystation,
  siSteam,
  siUbisoft,
} from 'simple-icons'
import { Brand, Backdrop, Cover, ConsoleClock, Gallery } from './ConsoleChrome'
import './App.css'
import './orbit.css'
import './Destinations.css'
import { PlayerPicker, Portrait, usePlayers } from './Players'
import { useIdlePower } from './IdlePower'
import { AudioPanel, DisplayPanel } from './AudioDisplay'
import Wireless from './Wireless'
import { QuickPanel } from './QuickPanel'
import './ConsoleMenus.css'
import { cue, levelLabels, useFeedback } from './feedback'
import './Feedback.css'
import { Startup } from './Startup'

type ArtworkOption = {
  id: number
  url: string
  width: number | null
  height: number | null
  score: number | null
}

type ArtworkResult = {
  game: {
    id: number
    name: string | null
  } | null
  artwork: ArtworkOption[]
}

type HubView =
  | 'home'
  | 'library'
  | 'store'
  | 'media'
  | 'social'
  | 'downloads'
  | 'account'
  | 'settings'

type LibraryFilter =
  | 'favorites'
  | 'all'
  | 'installed'
  | 'not-installed'
  | 'steam'
  | 'epic'
  | 'ea'
  | 'gog'

type SettingsTab =
  | 'account'
  | 'services'
  | 'controller'
  | 'interface'
  | 'downloads'
  | 'storage'
  | 'game'
  | 'system'

const streamingServices: { id: StreamingServiceId; label: string; mark: string }[] = [
  { id: 'netflix', label: 'Netflix', mark: 'N' },
  { id: 'prime-video', label: 'Prime Video', mark: 'prime' },
  { id: 'disney-plus', label: 'Disney+', mark: 'D+' },
  { id: 'youtube', label: 'YouTube', mark: 'play' },
  { id: 'hulu', label: 'Hulu', mark: 'hulu' },
  { id: 'max', label: 'Max', mark: 'M' },
  { id: 'apple-tv', label: 'Apple TV+', mark: 'tv+' },
  { id: 'peacock', label: 'Peacock', mark: 'P' },
  { id: 'paramount-plus', label: 'Paramount+', mark: 'P+' },
  { id: 'spotify', label: 'Spotify', mark: 'S' },
]

type StoreId = 'steam' | 'epic' | 'ea' | 'gog'

const hasStore = (game: { stores: string }, store: StoreId) =>
  game.stores.split(',').includes(store)

const descriptionLanguages:Record<string,string> = { english:'English',french:'Français',german:'Deutsch',spanish:'Español',italian:'Italiano',
  brazilian:'Português (Brasil)',polish:'Polski',japanese:'日本語',koreana:'한국어',schinese:'简体中文',russian:'Русский' }

const storeLabels: Record<StoreId, string> = {
  steam: 'Steam',
  epic: 'Epic Games',
  ea: 'EA',
  gog: 'GOG',
}

function storeLabel(store: string) {
  return storeLabels[store as StoreId] ?? store
}

function PlatformLogo({
  store,
  className = '',
}: {
  store: StoreId
  className?: string
}) {
  const icon = store === 'steam' ? siSteam : store === 'ea' ? siEa : store === 'gog' ? siGogdotcom : siEpicgames

  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      role="img"
      aria-label={storeLabel(store)}
    >
      <path d={icon.path} />
    </svg>
  )
}

const upcomingStores = [
  { id: 'xbox', label: 'Xbox', note: 'Includes Game Pass', icon: null, initial: 'X' },
  { id: 'playstation', label: 'PlayStation', note: 'PlayStation Network', icon: siPlaystation, initial: 'P' },
  { id: 'ubisoft', label: 'Ubisoft Connect', note: 'Ubisoft+ included', icon: siUbisoft, initial: 'U' },
  { id: 'battlenet', label: 'Battle.net', note: 'Blizzard games', icon: siBattledotnet, initial: 'B' },
  { id: 'nintendo', label: 'Nintendo', note: 'Nintendo account', icon: null, initial: 'N' },
  { id: 'itch', label: 'itch.io', note: 'Indie library', icon: siItchdotio, initial: 'I' },
]

function formatBytes(bytes: number) {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return '0 MB'
  }

  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let value = bytes
  let unitIndex = 0

  while (
    value >= 1024 &&
    unitIndex < units.length - 1
  ) {
    value /= 1024
    unitIndex += 1
  }

  const precision =
    value >= 10 || unitIndex === 0 ? 0 : 1

  return `${value.toFixed(precision)} ${units[unitIndex]}`
}

function formatPlaytime(seconds: number) {
  if (!Number.isFinite(seconds) || seconds < 60) {
    return seconds > 0 ? '<1m' : 'Not played yet'
  }

  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)

  if (hours === 0) return `${minutes}m`
  return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`
}

function formatLastPlayed(value: string | null | undefined) {
  if (!value) return 'Never'

  const date = new Date(`${value.replace(' ', 'T')}Z`)
  if (Number.isNaN(date.getTime())) return 'Unknown'

  const days = Math.floor((Date.now() - date.getTime()) / 86400000)
  if (days <= 0) return 'Today'
  if (days === 1) return 'Yesterday'
  if (days < 7) return `${days} days ago`

  return date.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' })
}

function isActiveDownload(task: DownloadTask) {
  return task.state === 'installing' || task.state === 'downloading'
}

function transferLabel({ bytesPerSecond, etaSeconds }: TransferStats) {
  if (!bytesPerSecond || !Number.isFinite(bytesPerSecond) || bytesPerSecond <= 0) return ''
  const speed = formatBytes(Math.max(1, bytesPerSecond)) + '/s'
  if (!etaSeconds || !Number.isFinite(etaSeconds) || etaSeconds <= 0) return speed
  const minutes = Math.ceil(etaSeconds / 60)
  const remaining = etaSeconds < 60 ? `${Math.ceil(etaSeconds)}s`
    : minutes < 60 ? `${minutes}m`
    : [`${Math.floor(minutes / 60)}h`, minutes % 60 ? `${minutes % 60}m` : ''].filter(Boolean).join(' ')
  return `${speed} · About ${remaining} left`
}

function InstallProgress({ task }: { task: DownloadTask }) {
  const { progress, downloadedBytes, totalBytes } = task
  const amount = totalBytes > 0 ? `${formatBytes(downloadedBytes)} / ${formatBytes(totalBytes)}`
    : downloadedBytes > 0 ? formatBytes(downloadedBytes) : null
  const label = `${storeLabel(task.store)} · ${task.phase}`
  const rate = task.phase === 'Downloading' && !task.unavailable ? transferLabel(task) : ''
  const details = [amount && task.store === 'gog' ? amount + ' written' : amount, rate].filter(Boolean).join(' · ')
  return (
    <div className="install-progress">
      <div className="install-progress-header">
        <span>{label}</span>
        {progress !== null && <span>{Math.min(99, Math.round(progress))}%</span>}
      </div>
      <div className="download-progress" role="progressbar" aria-label={`${task.title} · ${label}`}
        aria-valuenow={progress ?? undefined}>
        <i className={progress === null ? 'indeterminate' : undefined}
          style={progress === null ? undefined : { width: `${progress}%` }} />
      </div>
      {details && <small>{details}</small>}
    </div>
  )
}

function preferredInstallSource(game: GameDetails | null) {
  const ownedSources =
    game?.sources.filter((source) => source.owned) ?? []
  return ownedSources.find((item) => item.install_state === 'installed') ??
    ownedSources.find((item) => item.store === 'steam') ??
    ownedSources[0]
}

function preferredStoreName(game: GameDetails | null) {
  const source = preferredInstallSource(game)
  if (source?.store === 'epic') {
    return 'Legendary'
  }

  if (source?.store === 'ea') {
    return 'EA app'
  }

  if (source?.store === 'gog') {
    return 'GOG'
  }

  if (source?.store === 'steam') {
    return 'Steam'
  }

  return source?.store ?? 'Launcher'
}

function formatSyncTime(value: string | null | undefined) {
  if (!value) return 'Never synced'
  const date = new Date(`${value.replace(' ', 'T')}Z`)
  if (Number.isNaN(date.getTime())) return 'Last sync time unavailable'
  return `Last synced ${date.toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })}`
}

const controllerLabels = {
  searching: 'Checking controller…',
  connected: 'Controller ready',
  disconnected: 'No controller',
  unsupported: 'Unsupported controller',
  denied: 'Controller access denied',
}

function App() {
  const feedback = useFeedback()
  const [controllerStatus, setControllerStatus] = useState<ControllerStatus>('searching')
  const controllerLabel = controllerLabels[controllerStatus]
  const controllerReady = controllerStatus === 'connected'
  useEffect(() => {
    let useSnapshot = true
    const unsubscribe = window.launcher.onControllerStatus(status => {
      useSnapshot = false
      setControllerStatus(status)
    })
    window.launcher.getControllerStatus().then(status => {
      if (useSnapshot) setControllerStatus(status)
    }).catch(error => console.error('Controller status unavailable', error))
    return () => {
      useSnapshot = false
      unsubscribe()
    }
  }, [])

  const [activeView, setActiveView] =
    useState<HubView>('home')

  const [homeId, setHomeId] = useState<number | null>(null)
  const [focusId, setFocusId] = useState<number | null>(null)
  const [managing, setManaging] = useState(false)
  const profiles = usePlayers()
  const { name: profileName, favorites, compact: compactMode, avatar } = profiles.player
  const idlePower = useIdlePower()
  const [menu, setMenu] = useState<'startup' | 'replay' | 'quick' | 'wifi' | 'bluetooth' | 'audio' | 'display' | 'players' | 'new' | null>('startup')
  const menuOrigin = useRef<HTMLElement | null>(null)
  const [editing, setEditing] = useState(false)
  function toggleFavorite(id: number) {
    profiles.change({ favorites: favorites.includes(id) ? favorites.filter(item => item !== id) : [...favorites, id] })
  }
  function showMenu(next: 'quick' | 'wifi' | 'bluetooth' | 'audio' | 'display' | 'players') {
    if (!menu) menuOrigin.current = document.activeElement as HTMLElement
    setMenu(next)
  }
  const restoreMenuFocus = useRef<HTMLElement | null>(null)
  function dismissMenu() {
    setMenu(null)
    const origin = menuOrigin.current
    menuOrigin.current = null
    if (origin?.isConnected && origin !== document.body) {
      restoreMenuFocus.current = origin
    } else pendingFocus.current = '.hub-nav-item.active'
  }
  function startPlayer() {
    setMenu(null)
    menuOrigin.current = null
    setEditing(false)
    setLibrarySearch('')
    setLibraryFilter('all')
    setCompatFilter('all')
    setPlanFilter(null)
    setSortBy('recent')
    setHomeId(null)
    setFocusId(null)
    navigateTo('home')
    history.current = []
    pendingFocus.current = '.hub-nav-item.active'
  }
  function goSettings(tab: SettingsTab) {
    setMenu(null)
    setSettingsTab(tab)
    navigateTo('settings')
    pendingFocus.current = '.settings-tab.active'
  }
  const [planFilter, setPlanFilter] = useState<PlanFilter | null>(null)
  const [compatFilter, setCompatFilter] = useState<RatingFilter>('all')
  const [libraryFilter, setLibraryFilter] =
    useState<LibraryFilter>('all')

  const [librarySearch, setLibrarySearch] =
    useState('')

  const [sortBy, setSortBy] =
    useState<'recent' | 'title' | 'installed'>('recent')

  const [settingsTab, setSettingsTab] =
    useState<SettingsTab>('account')

  const [libraryMessage, setLibraryMessage] =
    useState<string | null>(null)

  const [syncingEpic, setSyncingEpic] =
    useState(false)

  const [syncingSteam, setSyncingSteam] =
    useState(false)

  const [providerSyncStatuses, setProviderSyncStatuses] =
    useState<{
      steam: ProviderSyncStatus | null
      epic: ProviderSyncStatus | null
      ea: ProviderSyncStatus | null
      gog: ProviderSyncStatus | null
    }>({ steam: null, epic: null, ea: null, gog: null })

  const [syncingEa, setSyncingEa] =
    useState(false)

  const [eaBusy, setEaBusy] =
    useState(false)

  const [syncingGog, setSyncingGog] =
    useState(false)

  const [gogBusy, setGogBusy] =
    useState(false)

  const [accountLinkStatus, setAccountLinkStatus] =
    useState<AccountLinkStatus>({ status: 'loading' })

  const [accountLinkBusy, setAccountLinkBusy] =
    useState(false)

  const [spotifyStatus, setSpotifyStatus] =
    useState<SpotifyStatus | null>(null)

  const [spotifyInstallBusy, setSpotifyInstallBusy] =
    useState(false)

  const [discordStatus, setDiscordStatus] =
    useState<DiscordStatus | null>(null)

  const [discordBusy, setDiscordBusy] =
    useState(false)

  const [socialMessage, setSocialMessage] =
    useState<string | null>(null)

  const [jellyfinPlayerStatus, setJellyfinPlayerStatus] =
    useState<{ installed: boolean; installing: boolean } | null>(null)

  const [jellyfinInstallBusy, setJellyfinInstallBusy] =
    useState(false)

  const [mediaMessage, setMediaMessage] =
    useState<string | null>(null)

  const [tailscaleStatus, setTailscaleStatus] =
    useState<TailscaleStatus>({
      installed: false,
      connected: false,
      backendState: 'Checking',
      tailnet: null,
      deviceName: null,
      message: 'Checking Tailscale status…',
    })

  const [tailscaleBusy, setTailscaleBusy] =
    useState(false)

  const [games, setGames] =
    useState<Game[]>([])

  const [storeChecks, setStoreChecks] = useState<StoreCheck[]>([])
  const [checkingStores, setCheckingStores] = useState(true)
  const [storeError, setStoreError] = useState(false)
  const checkSequence = useRef(0)
  const storeUpdates = storeChecks.flatMap(result => result.updates)
  const incomplete = storeError || storeChecks.some(result => result.checked < result.total)
  async function checkStoreUpdates(force = false) {
    const sequence = ++checkSequence.current
    setCheckingStores(true)
    try {
      const checks = await window.launcher.getStoreUpdates(force)
      if (sequence !== checkSequence.current) return
      setStoreChecks(checks)
      setStoreError(false)
    } catch {
      if (sequence === checkSequence.current) setStoreError(true)
    } finally {
      if (sequence === checkSequence.current) setCheckingStores(false)
    }
  }
  useEffect(() => {
    void checkStoreUpdates()
    const timer = window.setInterval(() => void checkStoreUpdates(), 15 * 60 * 1000)
    return () => { ++checkSequence.current; window.clearInterval(timer) }
  }, [games])

  const pendingEa = storeUpdates.some(row => row.store === 'ea')
  useEffect(() => {
    if (!pendingEa) return
    const refresh = () => void checkStoreUpdates(true)
    window.addEventListener('focus', refresh)
    return () => window.removeEventListener('focus', refresh)
  }, [pendingEa])

  const trackingPatch = storeUpdates.some(row => row.state === 'Updating')
  useEffect(() => {
    if (!trackingPatch) return
    const timer = window.setInterval(() => void checkStoreUpdates(false), 4000)
    return () => window.clearInterval(timer)
  }, [trackingPatch])

  const [steamworks, setSteamworks] = useState<SteamworksUpdate | null>(null)
  const openSteamDownloads = async () => {
    try {
      const result = await window.launcher.openSteamDownloads()
      if (!result.success) throw new Error(result.error)
    } catch { setHubIssue({ message: 'Couldn’t open Steam. Check the client and try again.', services: true }) }
  }
  const [steamUpdates, setSteamUpdates] = useState<SteamUpdate[]>([])
  const gameUpdates = [
    ...steamUpdates.map(update => ({ ...update, store: 'steam' as const })),
    ...storeUpdates,
  ].sort((a, b) => a.title.localeCompare(b.title, undefined, { numeric: true }))
  const [savingUpdates, setSavingUpdates] = useState(false)
  const [policy, setPolicy] = useState<{ label: string; allowed: boolean; reduced: boolean } | null>(null)
  useEffect(() => {
    let stopped = false
    const read = () => window.launcher.getUpdateSettings().then(value => {
      if (!stopped) setPolicy(value)
    }).catch(() => { if (!stopped) setPolicy(null) })
    if (!savingUpdates) void read()
    const timer = window.setInterval(() => { if (!savingUpdates) void read() }, 30000)
    return () => { stopped = true; window.clearInterval(timer) }
  }, [savingUpdates])
  async function cycleUpdateSetting(key: 'window' | 'reduced') {
    if (savingUpdates) return
    setSavingUpdates(true)
    try { setPolicy(await window.launcher.cycleUpdateSetting(key)) }
    catch { setHubIssue({ message: 'Couldn’t save download settings. Try again.' }) }
    finally { setSavingUpdates(false) }
  }
  const [startup, setStartup] = useState<boolean | null>(null)
  const [savingStartup, setSavingStartup] = useState(false)
  useEffect(() => {
    window.launcher.startup().then(setStartup).catch(() =>
      setHubIssue({ message: 'Couldn’t read the FinalForm startup entry.' }))
  }, [])
  const [autoGames, setAutoGames] = useState(false)
  const [updateTick, refreshUpdates] = useState(0)
  const [requesting, setRequesting] = useState<string[]>([])
  const [updateWarning, setUpdateWarning] = useState(false)
  useEffect(() => {
    let stopped = false
    let timer: number
    let resultPending = false
    async function check() {
      try {
        const result = await window.launcher.getSteamUpdates()
        resultPending = result.updates.some(u => u.state === 'Requested' || u.state === 'Updating')
        if (!stopped) {
          setAutoGames(result.automatic)
          setSteamworks(result.steamworks ?? null)
          setSteamUpdates(result.updates)
          setUpdateWarning(result.unavailable)
        }
      } catch {
        if (!stopped) setUpdateWarning(true)
      } finally {
        if (!stopped) timer = window.setTimeout(check, activeView === 'downloads' || resultPending ? 4000 : 60000)
      }
    }
    void check()
    return () => { stopped = true; window.clearTimeout(timer) }
  }, [games, activeView, updateTick])

  const [downloadTasks, setDownloadTasks] =
    useState<DownloadTask[]>([])

  const [selectedGame, setSelectedGame] =
    useState<GameDetails | null>(null)

  const [loadingDetails, setLoadingDetails] =
    useState(false)

  const pendingSession = useRef<number | null>(null)
  const launchInFlight = useRef(false)
  const [restorePlayFor, setRestorePlayFor] = useState<number | null>(null)
  const [runtimeStatus, setRuntimeStatus] =
    useState<
      'stopped' | 'launching' | 'running'
    >('stopped')

  const activeDownloads = downloadTasks.filter(isActiveDownload)
  const [installQueue, setInstallQueue] = useState<InstallQueue>({ running: false, items: [] })
  const readyToInstall = games.filter(game => !game.installed &&
    !installQueue.items.some(item => item.gameId === game.id) &&
    !activeDownloads.some(item => item.game_id === game.id))
  const queueRevision = useRef(0)
  async function changeQueue(action: QueueAction, sourceId?: number) {
    const revision = ++queueRevision.current
    try {
      const state = await window.launcher.changeInstallQueue(action, sourceId)
      if (revision === queueRevision.current) setInstallQueue(state)
    } catch {
      const message = 'Couldn’t change the install queue. Check the game and try again.'
      if (selectedGameRef.current) setIssue({ gameId: selectedGameRef.current.id, message })
      else setHubIssue({ message })
    }
  }
  const [eaHandoff, setEaHandoff] = useState(false)
  const [pendingTasks, setPendingTasks] = useState<number[]>([])
  const [startingInstalls, setStartingInstalls] = useState<number[]>([])
  const refreshDownloads = useRef<() => Promise<void>>(async () => {})
  const [downloadWarning, setDownloadWarning] = useState(false)

  const [
    uninstallingGameId,
    setUninstallingGameId,
  ] = useState<number | null>(
    null
  )

  const [
    showInstallConfirm,
    setShowInstallConfirm,
  ] = useState(false)

  const [
    installChoice,
    setInstallChoice,
  ] = useState<'cancel' | 'install'>(
    'cancel'
  )

  const [
    showUninstallConfirm,
    setShowUninstallConfirm,
  ] = useState(false)

  const [
    uninstallChoice,
    setUninstallChoice,
  ] = useState<'cancel' | 'uninstall'>(
    'cancel'
  )

  const [
    actionState,
    setActionState,
  ] = useState<
    | 'idle'
    | 'uninstalling'
    | 'launching'
  >('idle')

  const [issue, setIssue] = useState<(Recovery & { gameId: number }) | null>(null)
  const [hubIssue, setHubIssue] = useState<Recovery | null>(null)
  const [libraryUnavailable, setLibraryUnavailable] = useState(false)

  function openServices() {
    setSettingsTab('services')
    navigateTo('settings')
    pendingFocus.current = '.service-list button:not(:disabled)'
  }

  const [epicConnected, setEpicConnected] =
    useState(false)
  const epicConnectedRef = useRef(false)
  const activeViewRef = useRef<HubView>('home')
  const history = useRef<HubView[]>([])
  const requestId = useRef(0)
  const [keyboard, setKeyboard] = useState<'search' | 'profile' | null>(null)

  useEffect(() => {
    activeViewRef.current = activeView
  }, [activeView])

  useEffect(() => {
    document.body.classList.toggle('compact-mode', compactMode)
  }, [compactMode])

  function navigateTo(view: HubView) {
    if (activeView !== view) history.current = [...history.current.slice(-19), activeView]
    requestId.current++
    setLoadingDetails(false)
    returnControl.current = null
    pendingFocus.current = activeView !== view || selectedGame ? '.hub-nav-item.active, .profile-button.active' : null
    setSelectedGame(null)
    setHubIssue(null)
    setActiveView(view)
    setLibraryMessage(null)
  }

  useEffect(() => {
    let cancelled = false

    async function refreshEpicConnection() {
      try {
        const statuses =
          await window.launcher.getProviderSyncStatus()

        if (!cancelled) {
          setProviderSyncStatuses(statuses)
          setEpicConnected(statuses.epic.connected)
          const newlyConnected =
            statuses.epic.connected && !epicConnectedRef.current
          epicConnectedRef.current = statuses.epic.connected

          if (newlyConnected) {
            const result =
              await window.launcher.syncEpic()

            if (result.success && !cancelled) {
              setGames(await window.launcher.getGames())
              setProviderSyncStatuses(
                await window.launcher.getProviderSyncStatus()
              )
            }
          }
        }
      } catch (error) {
        console.error(
          'Failed to read Epic connection status:',
          error
        )
      }
    }

    refreshEpicConnection()

    const interval =
      window.setInterval(
        refreshEpicConnection,
        15000
      )

    return () => {
      cancelled = true
      window.clearInterval(interval)
    }
  }, [])

  useEffect(() => {
    if (activeView !== 'settings' || settingsTab !== 'system') return

    let cancelled = false
    async function refreshTailscaleStatus() {
      try {
        const status = await window.launcher.getTailscaleStatus()
        if (!cancelled) setTailscaleStatus(status)
      } catch (error) {
        if (!cancelled) {
          setTailscaleStatus((current) => ({
            ...current,
            message: error instanceof Error ? error.message : 'Tailscale status unavailable.',
          }))
        }
      }
    }

    refreshTailscaleStatus()
    const interval = window.setInterval(refreshTailscaleStatus, tailscaleBusy ? 1500 : 10000)
    return () => {
      cancelled = true
      window.clearInterval(interval)
    }
  }, [activeView, settingsTab, tailscaleBusy])

  useEffect(() => {
    let cancelled = false
    window.launcher.getJellyfinPlayerStatus()
      .then((status) => {
        if (!cancelled) setJellyfinPlayerStatus(status)
      })
      .catch((error) => {
        console.error('Failed to check Jellyfin Media Player:', error)
        if (!cancelled) setJellyfinPlayerStatus({ installed: false, installing: false })
      })
    return () => { cancelled = true }
  }, [])

  useEffect(() => {
    let cancelled = false
    window.launcher.getSpotifyStatus()
      .then((status) => {
        if (!cancelled) setSpotifyStatus(status)
      })
      .catch((error) => {
        console.error('Failed to check Spotify:', error)
        if (!cancelled) setSpotifyStatus({ installed: false, installing: false, installMessage: null })
      })
    return () => { cancelled = true }
  }, [])

  useEffect(() => {
    let cancelled = false
    window.launcher.getDiscordStatus()
      .then((status) => {
        if (!cancelled) setDiscordStatus(status)
      })
      .catch((error) => {
        console.error('Failed to check Discord:', error)
        if (!cancelled) setDiscordStatus({ installed: false, installing: false, installMessage: null })
      })
    return () => { cancelled = true }
  }, [])

  /*
   * Artwork picker state.
   */
  const [
    artworkPickerOpen,
    setArtworkPickerOpen,
  ] = useState(false)

  const [
    artworkOptions,
    setArtworkOptions,
  ] = useState<ArtworkOption[]>([])

  const [
    artworkLoading,
    setArtworkLoading,
  ] = useState(false)

  const playButtonRef =
    useRef<HTMLButtonElement | null>(
      null
    )

  const selectedGameRef = useRef<GameDetails | null>(null)
  const artworkRequest = useRef(0)
  useLayoutEffect(() => {
    selectedGameRef.current = selectedGame
  }, [selectedGame])

  /*
   * Load library.
   */
  useEffect(() => {
    let cancelled = false
    async function loadGames() {
      try {
        const items = await window.launcher.getGames()
        if (!cancelled) {
          setGames(items)
          setLibraryUnavailable(false)
          const id = selectedGameRef.current?.id
          if (id !== undefined) {
            const details = await window.launcher.getGameDetails(id)
            if (!cancelled && details) setSelectedGame(current => current?.id === id ? details : current)
          }
        }
      } catch {
        if (!cancelled) setLibraryUnavailable(true)
      }
    }
    void loadGames()
    const unsubscribe = window.launcher.onLibraryChanged(loadGames)
    return () => {
      cancelled = true
      unsubscribe()
    }
  }, [])

  useEffect(() => {
    let cancelled = false

    async function refreshAccountLinkStatus() {
      try {
        const status = await window.launcher.getAccountLinkStatus()
        if (!cancelled) setAccountLinkStatus(status)
      } catch (error) {
        if (!cancelled) {
          setAccountLinkStatus({
            status: 'error',
            message: error instanceof Error ? error.message : 'Account status unavailable.',
          })
        }
      }
    }

    refreshAccountLinkStatus()
    const interval = window.setInterval(refreshAccountLinkStatus, 2000)

    return () => {
      cancelled = true
      window.clearInterval(interval)
    }
  }, [])

  // One serial poll feeds both views, including tasks restored after a restart.
  useEffect(() => {
    let cancelled = false
    let timer: number
    let previous: DownloadTask[] = []
    async function refreshDownloadTasks() {
      try {
        const revision = queueRevision.current
        const snapshot = await window.launcher.getDownloadTasks()
        const pending = await window.launcher.getInstallQueue().catch(() => null)
        if (!cancelled && pending && revision === queueRevision.current) setInstallQueue(pending)
        const tasks = snapshot.map(task => {
          if (!task.unavailable) return task
          const last = previous.find(old => old.source_id === task.source_id && isActiveDownload(old))
          if (!last || last.progress === null) return task
          return { ...task, progress: last.progress, downloadedBytes: last.downloadedBytes,
            totalBytes: last.totalBytes, phase: 'Last known progress · Retrying status check' }
        })
        if (cancelled) return
        setDownloadWarning(false)
        setDownloadTasks(tasks)
        const finished = new Set(tasks.filter(t => t.state === 'installed').map(t => t.game_id))
        for (const old of previous) {
          if (isActiveDownload(old) && !tasks.some(t => t.source_id === old.source_id)) {
            finished.add(old.game_id)
          }
        }
        if (finished.size) {
          const games = await window.launcher.getGames()
          if (cancelled) return
          setGames(games)
          const id = selectedGameRef.current?.id
          if (id !== undefined && finished.has(id)) {
            const details = await window.launcher.getGameDetails(id)
            if (!cancelled && details) {
              setSelectedGame(current => current?.id === id ? details : current)
            }
          }
        }
        previous = tasks
      } catch (error) {
        if (!cancelled) setDownloadWarning(true)
        console.error('Failed to load download tasks:', error)
      } finally {
        if (!cancelled) timer = window.setTimeout(scheduleRefresh, 1200)
      }
    }
    let chain = Promise.resolve()
    function scheduleRefresh() {
      window.clearTimeout(timer)
      chain = chain.then(async () => {
        window.clearTimeout(timer)
        if (!cancelled) await refreshDownloadTasks()
      })
      return chain
    }
    refreshDownloads.current = scheduleRefresh
    void scheduleRefresh()
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [])

  const [storage, setStorage] = useState<StorageReport | null>(null)
  const [libraryChoice, setLibraryChoice] = useState<{ store: 'ea' | 'steam'; id: string } | null>(null)
  const [moveChoice, setMoveChoice] = useState<{ sourceId: number; target: string } | null>(null)
  const [storageBusy, setStorageBusy] = useState(false)
  const [storageNotice, setStorageNotice] = useState('')
  async function storageAction(action: () => Promise<string>) {
    if (storageBusy) return
    setStorageBusy(true)
    setStorageNotice('')
    try { setStorageNotice(await action()) }
    catch { setStorageNotice('Could not complete the request. Check the drive and refresh Storage.') }
    finally { setStorageBusy(false) }
  }
  const [storageTick, refreshStorage] = useState(0)
  const [storageStatus, setStorageStatus] = useState<'loading' | 'ready' | 'failed'>('loading')
  const [storageSource, setStorageSource] = useState<number | undefined>()
  const viewingStorage = activeView === 'settings' && settingsTab === 'storage' && !selectedGame
  useEffect(() => {
    if (!viewingStorage) return
    let stopped = false
    setMoveChoice(null)
    setLibraryChoice(null)
    setStorageStatus('loading')
    window.launcher.getStorage().then(report => {
      if (stopped) return
      setStorage(report)
      setStorageStatus('ready')
    }).catch(() => { if (!stopped) setStorageStatus('failed') })
    return () => { stopped = true }
  }, [viewingStorage, storageTick])

  const repairPending = storage?.games.some(game => game.needsVerification)
  useEffect(() => {
    if (!viewingStorage || !repairPending) return
    const refresh = () => refreshStorage(n => n + 1)
    window.addEventListener('focus', refresh)
    return () => window.removeEventListener('focus', refresh)
  }, [viewingStorage, repairPending])

  const [language,setLanguage] = useState('english')
  const [languageError,setLanguageError] = useState(false)
  const [facts,setFacts] = useState<Record<number,GameInfo>>({})
  const editions=selectedGame?.sources.map(s=>s.source_id+':'+s.install_state).join(',')
  useEffect(()=>{
    let live=true
    window.launcher.gameLanguage().then(value=>{if(live && typeof value==='string')setLanguage(value)}).catch(()=>setLanguageError(true))
    return ()=>{live=false}
  },[])
  useEffect(()=>{
    let live=true
    setFacts({})
    for(const source of selectedGame?.sources ?? []) {
      const id=source.source_id
      window.launcher.gameInfo(id).catch(()=>({})).then(result=>{
        if(live)setFacts(previous=>({...previous,[id]:result}))
      })
    }
    return ()=>{live=false}
  },[editions,language])

  useEffect(() => {
    if (keyboard || showInstallConfirm || showUninstallConfirm || restorePlayFor === null || runtimeStatus !== 'stopped' || actionState !== 'idle' || startingInstalls.includes(restorePlayFor)) return
    const frame = requestAnimationFrame(() => {
      if (selectedGame?.id === restorePlayFor && !artworkPickerOpen) {
        playButtonRef.current?.focus()
      }
      setRestorePlayFor(null)
    })
    return () => cancelAnimationFrame(frame)
  }, [keyboard, showInstallConfirm, showUninstallConfirm, restorePlayFor, selectedGame, runtimeStatus, actionState, artworkPickerOpen, startingInstalls])

  /*
   * Runtime status watcher.
   */
  useEffect(() => {
    if (!selectedGame) {
      setRuntimeStatus('stopped')
      return
    }

    let cancelled = false

    async function checkRuntimeStatus() {
      try {
        const result =
          await window.launcher
            .getGameRuntimeStatus(
              selectedGame!.id
            )

        if (!cancelled) {
          setRuntimeStatus(result.status)
          if (result.status === 'stopped' && result.sessionId !== null &&
              result.sessionId === pendingSession.current) {
            pendingSession.current = null
            setRestorePlayFor(selectedGame!.id)
            if (result.failed) {
              const installed = selectedGame!.sources.find(source => source.install_state === 'installed')
              setIssue({ gameId: selectedGame!.id, ...recoveryFor(installed?.store === 'ea' ? 'EA launch timeout' : null, 'launch') })
            }
          }
        }
      } catch (error) {
        console.error(
          'Failed to get runtime status:',
          error
        )
      }
    }

    checkRuntimeStatus()

    const interval =
      window.setInterval(
        checkRuntimeStatus,
        1000
      )

    return () => {
      cancelled = true
      window.clearInterval(interval)
    }
  }, [selectedGame])

  const page = selectedGame ? 'game-' + selectedGame.id : activeView
  const previousPage = useRef('')
  const returnControl = useRef<string | null>(null)
  const pendingFocus = useRef<string | null>(null)
  const lastPosition = useRef(0)
  const activeDialog = useRef<Element | null>(null)

  // Only change focus on transitions or if the focused control disappeared.
  // Refreshes of the library, artwork or task list must not steal focus.
  useLayoutEffect(() => {
    const dialog = document.querySelector('[role="dialog"]')
    const changed = page !== previousPage.current
    const opened = dialog !== activeDialog.current
    previousPage.current = page
    activeDialog.current = dialog
    if (dialog) {
      if (!dialog.contains(document.activeElement)) {
        const controls = controlsIn(dialog)
        const current = dialog.querySelector<HTMLElement>('.player-choice[aria-pressed=true]')
        focusControl(current ?? controls[opened ? 0 : Math.min(lastPosition.current, controls.length - 1)])
      }
      return
    }
    if (changed && !selectedGame) document.querySelector('.hub-page')?.scrollTo(0, 0)
    const menuTarget = restoreMenuFocus.current
    restoreMenuFocus.current = null
    if (menuTarget?.isConnected && !menuTarget.matches(':disabled')) {
      focusControl(menuTarget)
      return
    }
    const requested = pendingFocus.current
    pendingFocus.current = null
    if (requested) {
      const target = document.querySelector<HTMLElement>(requested)
      if (target && !target.matches(':disabled')) {
        focusControl(target)
        return
      }
    }
    if (!changed && document.activeElement !== document.body &&
        !document.activeElement?.matches(':disabled')) return
    if ((changed || opened) && selectedGame) {
      focusControl(document.querySelector<HTMLElement>('.details-actions button:enabled, .recovery-card button:enabled')
        ?? document.querySelector('.back-button'))
    } else if (changed) {
      const origin = returnControl.current
      returnControl.current = null
      focusControl((origin && document.querySelector<HTMLElement>(origin)) ||
        document.querySelector<HTMLElement>('.hub-nav-item.active, .profile-button.active'))
    } else {
      const controls = controlsIn(document)
      focusControl(controls[Math.min(lastPosition.current, controls.length - 1)])
    }
  })

  function closeKeyboard(value?: string) {
    setKeyboard(null)
    if (keyboard === 'profile') {
      if (value?.trim()) profiles.change({ name: value.trim() })
      pendingFocus.current = '[data-entry="profile"]'
    } else if (value !== undefined) {
      setLibrarySearch(value)
      if (activeView !== 'library') { setLibraryFilter('all'); setCompatFilter('all'); setPlanFilter(null) }
      navigateTo('library')
      pendingFocus.current = '.library-all-section .hub-game-card, .library-all-section .empty-state button'
    } else pendingFocus.current = '[data-entry="search"]'
  }

  const powerEvent = useEffectEvent((event: 'suspend' | 'resume') => {
    idlePower.activity()
    if (menu === 'quick') dismissMenu()
    if (event === 'resume') {
      refreshUpdates(n => n + 1)
      void refreshDownloads.current()
    }
  })
  useEffect(() => window.launcher.onPower(event => powerEvent(event)), [])

  const handleController = useEffectEvent((command: ControllerCommand) => {
    if (idlePower.activity()) return
    if (command === 'scrollUp' || command === 'scrollDown') return scrollPage(command === 'scrollDown')
    const dialog = document.querySelector('[role="dialog"]')
    if (dialog?.matches('.pad-overlay')) {
      if (command === 'back') { dialog.querySelector<HTMLButtonElement>('.pad-heading button')?.click(); return }
      const shortcut = dialog.querySelector<HTMLButtonElement>('[data-edit="' + command + '"]')
      if (shortcut) { shortcut.click(); return }
      if (command === 'menu') { dialog.querySelector<HTMLButtonElement>('.pad-accept')?.click(); return }
    }
    if (command === 'triangle') command = 'menu'
    if (command === 'back' && !dialog?.matches('.setup-screen,.pad-overlay,.quick-shade')) cue('back')
    if ((menu === 'startup' || menu === 'replay') && command === 'back') {
      dialog?.querySelector<HTMLButtonElement>('[data-setup-back], .pad-heading button, .boot-sky button')?.click()
      return
    }
    if (menu && command === 'back') {
      if (menu === 'new') setMenu('players')
      else if (menu === 'quick' || menu === 'wifi' || menu === 'bluetooth' || menu === 'audio' || menu === 'display') document.querySelector<HTMLButtonElement>('[data-quick-back]')?.click()
      else dismissMenu()
      return
    }
    if ((menu === 'quick' || menu === 'audio') && document.activeElement?.matches('.volume-row') &&
        (command === 'left' || command === 'right')) {
      document.activeElement.parentElement?.querySelector<HTMLButtonElement>(command === 'left' ? '[data-volume="-5"]' : '[data-volume="5"]')?.click()
      return
    }
    if (command === 'back') {
      if (dialog?.matches('.price-sheet')) {dialog.querySelector<HTMLButtonElement>('[data-close-prices]')?.click();return}
      if (keyboard) closeKeyboard()
      else if (showInstallConfirm) closeInstallConfirmation()
      else if (showUninstallConfirm) closeUninstallConfirmation()
      else if (artworkPickerOpen) closeArtworkPicker()
      else if (loadingDetails) {
        requestId.current++
        setLoadingDetails(false)
      } else if (selectedGame) setSelectedGame(null)
      else if (hubIssue) setHubIssue(null)
      else if (libraryMessage) setLibraryMessage(null)
      else if (activeView === 'library' && librarySearch) {
        setLibrarySearch('')
        pendingFocus.current = '[data-entry="search"]'
      } else {
        const prior = history.current.pop()
        setActiveView(prior ?? 'home')
        pendingFocus.current = '.hub-nav-item.active, .profile-button.active'
        if (!prior && activeView === 'home') {
          pendingFocus.current = null
          focusControl(document.querySelector('.hub-nav-item.active, .profile-button.active'))
        }
      }
      return
    }
    if (command === 'previousTab' || command === 'nextTab') {
      if (!dialog) {
        cue('tab')
        const index = navigationItems.findIndex(item => item.id === activeView)
        const count = navigationItems.length
        const next = command === 'nextTab' ? index + 1 : (index < 0 ? count : index) - 1
        navigateTo(navigationItems[(next + count) % count].id)
      }
      return
    }
    if (command === 'menu') {
      if (menu === 'quick') { cue('back'); dismissMenu() }
      else if (!dialog) { cue('select'); showMenu('quick') }
      return
    }
    const controls = controlsIn(dialog ?? document)
    const index = controls.findIndex(el => el === document.activeElement)
    if (command === 'select') {
      if (index < 0) {
        focusControl(controls[0])
        return
      }
      lastPosition.current = index
      const control = controls[index]
      if (control instanceof HTMLInputElement) {
        cue('select')
        requestId.current++
        setLoadingDetails(false)
        setKeyboard(control.dataset.entry === 'profile' ? 'profile' : 'search')
      } else control.click()
      return
    }
    const before = document.activeElement
    moveFocus(controls, command)
    if (before !== document.activeElement) cue('move')
  })

  useEffect(() => {
    const unsubscribe = window.launcher.onControllerCommand(command => {
      document.body.classList.add('using-controller')
      handleController(command)
    })
    function pointer() { document.body.classList.remove('using-controller') }
    function keydown(event: KeyboardEvent) {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.isComposing) return
      const input = event.target instanceof HTMLInputElement
      const dialog = document.querySelector('[role="dialog"]')
      if (event.key === 'Tab' && dialog) {
        const controls = controlsIn(dialog)
        const i = controls.findIndex(el => el === document.activeElement)
        event.preventDefault()
        focusControl(controls[(i + (event.shiftKey ? -1 : 1) + controls.length) % controls.length])
        return
      }
      if (input && event.key !== 'Escape') return
      if (event.key === '/' && !dialog) {
        event.preventDefault()
        focusControl(document.querySelector('[data-entry="search"]'))
        return
      }
      const map: Record<string, ControllerCommand> = {
        PageUp: 'scrollUp', PageDown: 'scrollDown', ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right',
        Escape: 'back', Backspace: 'back', F2: 'menu',
      }
      if (!map[event.key]) return
      event.preventDefault()
      if (input) focusControl(document.querySelector('.hub-nav-item.active, .profile-button.active'))
      else if (!event.repeat || map[event.key] !== 'back') handleController(map[event.key])
    }
    window.addEventListener('keydown', keydown)
    window.addEventListener('pointerdown', pointer)
    return () => {
      unsubscribe()
      window.removeEventListener('keydown', keydown)
      window.removeEventListener('pointerdown', pointer)
    }
  }, [])

  /*
   * Open game details.
   */
  async function openGame(
    gameId: number, sourceId?: number, play = false
  ) {
    const id = ++requestId.current
    const origin = (document.activeElement as HTMLElement | null)?.dataset.origin
    try {
      setLoadingDetails(true)

      const game =
        await window.launcher
          .getGameDetails(
            gameId
          )

      if (id !== requestId.current) return
      if (game) {
        returnControl.current = origin ? `[data-origin="${CSS.escape(origin)}"]` : null
        setIssue(null)
        setStorageSource(sourceId)
        setManaging(false)
        setSelectedGame(game)
        if (play && game.sources.some(source => source.owned && source.install_state === 'installed')) {
          void handlePlay(game.id)
        }
      }
    } catch (error) {
      if (id !== requestId.current) return
      setHubIssue({ message: 'Couldn’t open this game. Refresh the library in Services and try again.', services: true })
      console.error(
        'Failed to load game details:',
        error
      )
    } finally {
      if (id === requestId.current) setLoadingDetails(false)
    }
  }

  /*
   * Install game.
   */
  async function handleInstall(gameId: number, sourceId?: number) {
    if (startingInstalls.includes(gameId) || pendingTasks.includes(gameId)) return
    setLibraryMessage(null)
    setHubIssue(null)
    setStartingInstalls(ids => [...ids, gameId])
    setIssue(null)
    try {
      const result = await window.launcher.installGame(gameId, sourceId)
      if (!result.success) throw new Error(result.error || 'Install request failed.')
    } catch (error) {
      const failure = recoveryFor(error, 'install')
      if (selectedGameRef.current?.id === gameId) {
        setIssue({ gameId, ...failure })
        setRestorePlayFor(gameId)
      } else if (activeViewRef.current === 'downloads') {
        setHubIssue(failure)
      }
    } finally {
      await refreshDownloads.current()
      setStartingInstalls(ids => ids.filter(id => id !== gameId))
    }
  }

  function openInstallConfirmation() {
    setInstallChoice('cancel')
    setShowInstallConfirm(true)
  }

  function closeInstallConfirmation() {
    setShowInstallConfirm(false)
    setInstallChoice('cancel')

    pendingFocus.current = '.details-actions .play-button'
  }

  async function confirmInstallGame() {
    const game =
      selectedGameRef.current

    if (!game) {
      return
    }

    setShowInstallConfirm(false)

    await handleInstall(game.id)
  }

  function openUninstallConfirmation() {
    setUninstallChoice('cancel')
    setShowUninstallConfirm(true)
  }

  function closeUninstallConfirmation() {
    setShowUninstallConfirm(false)
    setUninstallChoice('cancel')

    pendingFocus.current = '.details-actions .uninstall-button'
  }

  async function confirmUninstallGame() {
    const game = selectedGameRef.current
    const source = game?.sources.find(item => item.install_state === 'installed' && (storageSource === undefined || item.source_id === storageSource))
    setShowUninstallConfirm(false)
    if (!game || !source || uninstallingGameId !== null) return
    setIssue(null)
    setEaHandoff(false)
    setUninstallingGameId(game.id)
    setActionState('uninstalling')
    try {
      const result = await window.launcher.uninstallGame(game.id, source.source_id)
      if (!result.success) throw new Error(result.error)
      // Allow time to sign in and complete the EA client's own confirmation.
      const check = () => window.launcher.checkRemoval(game.id, source.source_id)
      setEaHandoff(Boolean(result.handedOff))
      if (result.handedOff) await waitForRemoval(check, undefined, 120, 180000)
      else await waitForRemoval(check)
      const [details, library] = await Promise.all([
        window.launcher.getGameDetails(game.id),
        window.launcher.getGames(),
      ])
      if (selectedGameRef.current?.id === game.id) setStorageSource(undefined)
      setSelectedGame(current => current?.id === game.id ? details : current)
      setGames(library)
    } catch (error) {
      const failure = recoveryFor(error, 'uninstall')
      if (selectedGameRef.current?.id === game.id) {
        setIssue({ gameId: game.id, ...failure, services: true })
        setRestorePlayFor(game.id)
      } else setHubIssue(failure)
    } finally {
      setUninstallingGameId(null)
      setActionState(current => current === 'uninstalling' ? 'idle' : current)
    }
  }

  /*
   * Launch game.
   */
  async function handlePlay(
    gameId: number, sourceId?: number, defaultsOnce = false
  ) {
    if (launchInFlight.current || runtimeStatus !== 'stopped') return
    launchInFlight.current = true
    pendingSession.current = null
    setIssue(null)
    setRuntimeStatus('launching')
    setActionState('launching')
    try {
      const result = await window.launcher.launchGame(gameId, sourceId, defaultsOnce)
      if (!result.success) throw new Error(result.error || 'The game could not be launched.')
      pendingSession.current = result.sessionId ?? null
    } catch (error) {
      if (selectedGameRef.current?.id === gameId) {
        setRuntimeStatus('stopped')
        setRestorePlayFor(gameId)
        setIssue({ gameId, ...recoveryFor(error, 'launch') })
      }
    } finally {
      launchInFlight.current = false
      setActionState((current) => current === 'launching' ? 'idle' : current)
    }
  }

  /*
   * Refresh library.
   */
  async function refreshLibrary() {
    try {
      setGames(await window.launcher.getGames())
      setLibraryUnavailable(false)
    } catch {
      setLibraryUnavailable(true)
    }
  }

  /*
   * Refresh selected game.
   */
  async function refreshSelectedGame(
    gameId: number
  ) {
    try {
      const updatedGame =
        await window.launcher
          .getGameDetails(
            gameId
          )

      if (updatedGame) {
        setSelectedGame(current => current?.id === gameId ? updatedGame : current)
      }
    } catch (error) {
      console.error(
        'Failed to refresh game details:',
        error
      )
    }
  }

  /*
   * Open artwork picker.
   */
  const [artworkError, setArtworkError] = useState('')

  async function openArtworkPicker() {
    const game =
      selectedGameRef.current

    if (!game) {
      return
    }

    const id = ++artworkRequest.current
    setArtworkLoading(true)
    setArtworkError('')
    setArtworkPickerOpen(true)
    try {
      const result: ArtworkResult = await window.launcher.getArtworkOptions(game.id)
      if (id === artworkRequest.current) setArtworkOptions(result.artwork ?? [])
    } catch (error) {
      if (id === artworkRequest.current) {
        setArtworkOptions([])
        setArtworkError(/STEAMGRIDDB_API_KEY|SteamGridDB HTTP (401|403)/i.test(String(error))
          ? 'Check the SteamGridDB API key and restart FinalForm.'
          : 'Couldn’t load artwork. Close and reopen to retry.')
      }
    } finally {
      if (id === artworkRequest.current) setArtworkLoading(false)
    }
  }

  function closeArtworkPicker() {
    artworkRequest.current++
    setArtworkPickerOpen(false)
    setArtworkOptions([])
    pendingFocus.current = '.change-artwork-button'
  }

  /*
   * Select custom cover.
   */
  async function chooseArtwork(
    coverUrl: string
  ) {
    const game =
      selectedGameRef.current

    if (!game) {
      return
    }

    try {
      await window.launcher
        .setCoverOverride(
          game.id,
          coverUrl
        )

      await Promise.all([
        refreshSelectedGame(
          game.id
        ),
        refreshLibrary(),
      ])

      if (selectedGameRef.current?.id === game.id) closeArtworkPicker()
    } catch (error) {
      console.error(
        'Failed to select artwork:',
        error
      )
    }
  }

  /*
   * Restore provider artwork.
   */
  async function useDefaultArtwork() {
    const game =
      selectedGameRef.current

    if (!game) {
      return
    }

    try {
      await window.launcher
        .clearCoverOverride(
          game.id
        )

      await Promise.all([
        refreshSelectedGame(
          game.id
        ),
        refreshLibrary(),
      ])

      if (selectedGameRef.current?.id === game.id) closeArtworkPicker()
    } catch (error) {
      console.error(
        'Failed to restore default artwork:',
        error
      )
    }
  }

  const installedGames = games.filter((game) => game.installed)
  const epicGames = games.filter((game) => hasStore(game, 'epic'))
  const eaGames = games.filter((game) => hasStore(game, 'ea'))
  const gogGames = games.filter((game) => hasStore(game, 'gog'))
  const steamGames = games.filter((game) => hasStore(game, 'steam'))
  const lastPlayedGames = [...games]
    .filter((game) => game.last_played_at)
    .sort((left, right) =>
      String(right.last_played_at).localeCompare(String(left.last_played_at))
    )
  const featuredGame =
    [...games].sort((left, right) =>
      Number(Boolean(right.hero_image)) - Number(Boolean(left.hero_image))
    )[0] ?? null
  const continueGames = Array.from(new Map(
    [...lastPlayedGames, ...installedGames, ...games].map(game => [game.id, game])
  ).values()).slice(0, 16)
  const spotlight = continueGames.find(game => game.id === homeId) ?? continueGames[0]
  const matchingGames = games
    .filter((game) => {
      if (libraryFilter === 'favorites' && !favorites.includes(game.id)) return false
      if (libraryFilter === 'installed' && !game.installed) return false
      if (libraryFilter === 'not-installed' && game.installed) return false
      if (libraryFilter === 'steam' && !hasStore(game, 'steam')) return false
      if (libraryFilter === 'epic' && !hasStore(game, 'epic')) return false
      if (libraryFilter === 'ea' && !hasStore(game, 'ea')) return false
      if (libraryFilter === 'gog' && !hasStore(game, 'gog')) return false
      return game.title.toLowerCase().includes(librarySearch.trim().toLowerCase())
    })
  const filteredGames = matchingGames
    .filter(game => planFilter ? planMatch(game, libraryFilter, planFilter)
      : compatFilter === 'all' || ratingFor(game, libraryFilter) === compatFilter)
    .sort((left, right) => {
      if (sortBy === 'title') return left.title.localeCompare(right.title)
      if (sortBy === 'installed') return right.installed - left.installed || left.title.localeCompare(right.title)
      return right.id - left.id
    })

  const navigationItems = [
    { id: 'home' as const, label: 'Home', icon: House },
    { id: 'library' as const, label: 'Library', icon: Library },
    { id: 'store' as const, label: 'Store', icon: Store },
    { id: 'media' as const, label: 'Media', icon: Tv },
    { id: 'social' as const, label: 'Social', icon: UsersRound },
    { id: 'downloads' as const, label: 'Downloads', icon: Download },
    { id: 'settings' as const, label: 'Settings', icon: Settings },
  ]

  function renderTopbar() {
    const preview = activeView === 'library'
      ? filteredGames.find(game => game.id === focusId) ?? filteredGames[0] : null
    const previewPlan = preview && planFilter ? planMatch(preview, libraryFilter, planFilter) : undefined
    return (
      <>
        {idlePower.warning}
        {(menu === 'startup' || menu === 'replay') && <Startup
          replay={menu === 'replay'} controller={controllerLabel} connected={controllerReady}
          profiles={profiles} message={hubIssue?.message || libraryMessage}
          stores={<>{renderProviderCard('steam')}{renderProviderCard('epic')}{renderProviderCard('gog')}{renderProviderCard('ea')}</>}
          finish={() => {
            if (menu === 'replay') {
              setMenu(null)
              pendingFocus.current = '.replay-setup'
            } else setMenu('players')
          }} />}
        {(menu === 'wifi' || menu === 'bluetooth') && <Wireless kind={menu} back={dismissMenu} />}
        {menu === 'audio' && <AudioPanel back={dismissMenu} />}
        {menu === 'display' && <DisplayPanel back={dismissMenu} />}
        {menu === 'quick' && <QuickPanel name={profileName} avatar={avatar} controller={controllerLabel}
          close={dismissMenu} switchPlayer={() => showMenu('players')} settings={goSettings} />}
        {menu === 'players' && <PlayerPicker model={profiles} cancel={dismissMenu}
          add={() => setMenu('new')} select={id => { profiles.choose(id); startPlayer() }} />}
        {menu === 'new' && <ControllerKeyboard field="profile" initial="" onClose={name => {
          if (!name?.trim()) { setMenu('players'); return }
          profiles.add(name.trim())
          startPlayer()
        }} />}
        {keyboard && <ControllerKeyboard field={keyboard}
          initial={keyboard === 'search' ? librarySearch : profileName} onClose={closeKeyboard} />}
        <header className="hub-topbar">
          <Brand />
        <nav className="hub-nav" aria-label="Main navigation">
          {navigationItems.map((item, index) => {
            const Icon = item.icon
            return (
              <button
                key={item.id}
                className={activeView === item.id ? 'hub-nav-item active' : 'hub-nav-item'}
                data-controller-focus
                data-nav={item.id}
                data-pad-left={index > 0 ? '[data-nav="' + navigationItems[index - 1].id + '"]' : undefined}
                data-pad-right={index + 1 < navigationItems.length ? '[data-nav="' + navigationItems[index + 1].id + '"]' : undefined}
                data-pad-down={activeView !== item.id ? undefined : selectedGame ? '.details-actions button:enabled'
                  : item.id === 'home' ? '.featured-actions button' : item.id === 'library' ? '.filter-tab.active'
                  : item.id === 'store' ? '.store-feature button' : item.id === 'settings' ? '.settings-tab.active'
                  : item.id === 'media' ? '.jellyfin-actions button:enabled' : item.id === 'social' ? '.discord-actions button:enabled' : undefined}
                aria-current={activeView === item.id ? 'page' : undefined}
                onClick={() => navigateTo(item.id)}
              >
                <Icon size={18} />
                <span>{item.label}</span>
                {item.id === 'downloads' && (activeDownloads.length > 0 || installQueue.items.length > 0 || gameUpdates.length > 0 || steamworks) && (
                  <span className="nav-live-dot" />
                )}
              </button>
            )
          })}
        </nav>
          <label className="global-search">
            <Search size={17} />
            <input
              data-entry="search"
              maxLength={128}
              value={librarySearch}
              onChange={(event) => {
                setLibrarySearch(event.target.value)
                if (selectedGame || activeView !== 'library') {
                  navigateTo('library')
                  pendingFocus.current = '[data-entry="search"]'
                }
              }}
              placeholder="Search your games"
              aria-label="Search your games"
            />

          </label>
          <div className="topbar-actions">
            <button className="icon-button" aria-label="Quick settings" title="Quick settings (F2)"
              onClick={() => showMenu('quick')}><SlidersHorizontal size={18} /></button>
            <button
              className="icon-button"
              data-controller-focus
              title="Notifications"
              aria-label="Notifications"
              onClick={() => navigateTo('downloads')}
            ><Bell size={18} /></button>
            <button
              className="icon-button controller-status-button"
              data-controller-focus
              title={controllerLabel}
              data-connected={controllerReady}
              aria-label={`Controller settings, ${controllerLabel}`}
              onClick={() => {
                setSettingsTab('controller')
                navigateTo('settings')
              }}
            ><Gamepad2 size={18} /><span className="topbar-presence" /></button>
            <ConsoleClock />
            <button
              aria-label="Account"
              aria-current={activeView === 'account' ? 'page' : undefined}
              className={activeView === 'account' ? 'profile-button active' : 'profile-button'}
              data-controller-focus
              onClick={() => navigateTo('account')}
            >
              <Portrait avatar={avatar} />
            </button>
          </div>
        </header>
        <footer className="orbit-hints">
          {preview && !selectedGame && <strong>{preview.title} · {ratings[ratingFor(preview, previewPlan?.target.store ?? libraryFilter)].label} · {(previewPlan?.installed ?? preview.installed) ? 'Installed' : 'Not installed'} · {(previewPlan?.target.store ?? preview.stores).split(',').filter(Boolean).map(storeLabel).join(' / ')}</strong>}
          {selectedGame && <span>Right stick  Scroll</span>}<span>Options  Quick settings</span><span>L1 / R1  Tabs</span><span>✕  Select</span><span>◯  Back</span>
        </footer>
      </>
    )
  }

  async function refreshProviders() {
    try {
      setProviderSyncStatuses(await window.launcher.getProviderSyncStatus())
    } catch {
      // Keep the last known connection state. The background watcher retries.
    }
  }

  async function syncLibrary(store: StoreId) {
    const busy = { steam: setSyncingSteam, ea: setSyncingEa, gog: setSyncingGog, epic: setSyncingEpic }[store]
    const api = window.launcher
    const sync = { steam: api.syncSteam, ea: api.syncEa, gog: api.syncGog, epic: api.syncEpic }[store]
    busy(true)
    setHubIssue(null)
    setLibraryMessage(null)
    try {
      const result = await sync()
      if (!result.success) throw new Error(result.error)
      setGames(await api.getGames())
      setLibraryUnavailable(false)
      setLibraryMessage(`${storeLabel(store)} library refreshed.`)
    } catch (error) {
      setHubIssue(recoveryFor(error, 'sync'))
    } finally {
      busy(false)
      void refreshProviders()
    }
  }

  async function runEaAction(action: () => Promise<{ success: boolean; error?: string }>) {
    setEaBusy(true)
    setLibraryMessage(null)
    setHubIssue(null)

    try {
      const result = await action()
      if (!result.success) setHubIssue(recoveryFor(result.error, 'sync'))
    } catch (error) {
      setHubIssue(recoveryFor(error, 'sync'))
    } finally {
      void refreshProviders()
      setEaBusy(false)
    }
  }

  async function connectGogAccount() {
    setGogBusy(true)
    setLibraryMessage(null)
    setHubIssue(null)

    try {
      const result = await window.launcher.connectGog()
      if (!result.success) {
        setHubIssue(recoveryFor(result.error, 'sync'))
        return
      }
      await syncLibrary('gog')
    } catch (error) {
      setHubIssue(recoveryFor(error, 'sync'))
    } finally {
      void refreshProviders()
      setGogBusy(false)
    }
  }

  async function disconnectGogAccount() {
    setGogBusy(true)
    try {
      await window.launcher.disconnectGog()
      void refreshProviders()
    } catch (error) {
      setHubIssue(recoveryFor(error, 'sync'))
    } finally {
      setGogBusy(false)
    }
  }

  async function updateTask(task: DownloadTask, action: 'cancel' | 'dismiss') {
    if (pendingTasks.includes(task.game_id) || startingInstalls.includes(task.game_id)) return
    setPendingTasks(ids => [...ids, task.game_id])
    setHubIssue(null)
    setLibraryMessage(null)
    try {
      if (action === 'cancel') {
        const result = await window.launcher.cancelGameInstall(task.game_id, task.source_id)
        if (!result.success) throw new Error(result.error)
        setLibraryMessage(`${task.title} cancelled.`)
      } else if (!await window.launcher.dismissDownloadTask(task.game_id, task.source_id)) {
        throw new Error('Task changed')
      }
    } catch (error) {
      setHubIssue(recoveryFor(error, 'download'))
    } finally {
      await refreshDownloads.current()
      setPendingTasks(ids => ids.filter(id => id !== task.game_id))
    }
  }

  /*
   * GAME DETAILS
   */
  if (selectedGame) {
    const installedSource =
      selectedGame.sources.find(
        (source) =>
          source.install_state === 'installed' && (storageSource === undefined || source.source_id === storageSource)
      )

    const description = selectedGame.sources.map(s=>facts[s.source_id]?.description).find(Boolean)
      || (selectedGame.sources.some(s=>!facts[s.source_id]) ? 'Loading description…' :
        (language==='english' && selectedGame.description && !/[\u0400-\u04ff\u3040-\u30ff\u4e00-\u9fff]/.test(selectedGame.description)
          ? selectedGame.description : 'Description unavailable in this language.'))
    const queued = installQueue.items.find(item => item.gameId === selectedGame.id)
    const gameTasks = activeDownloads.filter(task => task.game_id === selectedGame.id)
    const isInstalling = !installedSource && (gameTasks.length > 0 || startingInstalls.includes(selectedGame.id))
    const failedTask = downloadTasks.find(task => task.game_id === selectedGame.id && task.state === 'failed')

    const recovery = issue?.gameId === selectedGame.id ? issue
      : !installedSource && failedTask ? recoveryFor(failedTask.error, 'install') : null

    const isUninstalling = uninstallingGameId === selectedGame.id

    const isActionBusy =
      (actionState === 'uninstalling' && isUninstalling) ||
      actionState === 'launching'

    return (
      <div className={compactMode ? 'hub-layout compact-mode' : 'hub-layout'}>
        <div className="hub-stage orbit-details">
          {renderTopbar()}
          <main className="details hub-details">
        <button
          className="back-button"
          onClick={() =>
            setSelectedGame(null)
          }
        >
          ← Back
        </button>

        <Backdrop key={selectedGame.id} game={selectedGame} />
        <div className="game-hero">
          <div className="game-hero-overlay">
            <div className="game-hero-content">
              <div className="game-hero-main">
                <h1>
                  {selectedGame.title}
                </h1>

                <div className="featured-platforms">
                  {[...new Set(selectedGame.sources.filter((source) => source.owned).map((source) => source.store))]
                    .filter((store): store is StoreId => store === 'steam' || store === 'epic' || store === 'ea' || store === 'gog')
                    .map((store) => (
                      <span className="platform-pill" key={store}>
                        <PlatformLogo store={store} className="pill-logo" />
                        {storeLabel(store)}
                      </span>
                    ))}
                  {storeUpdates.filter(u => u.id === selectedGame.id).map(u =>
                    <span className="platform-pill" key={u.sourceId}>{storeLabel(u.store)} · {u.state}</span>)}
                  {installedSource && <span className="platform-pill ready"><CircleCheck size={13} /> Installed</span>}
                </div>

                <p className="description">
                  {description}
                </p>


              </div>
            </div>
          </div>
        </div>

        {selectedGame.sources.map(source=>{
          const data=facts[source.source_id]
          const installed=source.install_state==='installed'
          const transfer=gameTasks.find(task=>task.source_id===source.source_id)?.totalBytes
          const download=transfer || data?.download
          return <div key={source.source_id} className="game-footprint">
            <strong>{storeLabel(source.store)}</strong>
            {installed && <span>On disk · {data?.installed ? formatBytes(data.installed) : data ? 'Unavailable' : 'Measuring…'}</span>}
            {download ? <span>{transfer ? 'Download' : data?.installer ? data.installer+' installer' : 'Estimated download'} · {formatBytes(download)}</span>
              : !installed && <span>{data ? 'Download size unavailable' : 'Checking download size…'}</span>}
            {!installed && data?.size && <span>Estimated install · {formatBytes(data.size)}</span>}
            {data?.required && <span>Required space · {data.required}</span>}
          </div>
        })}
        <div className="details-actions">
          <button
            ref={playButtonRef}
            className="play-button"
            disabled={
              runtimeStatus ===
                'launching' ||
              runtimeStatus ===
                'running' ||
              isInstalling ||
              isActionBusy
            }
            onClick={() => {
              if (installedSource) {
                handlePlay(selectedGame.id, installedSource.source_id)
              } else if (queued) {
                navigateTo('downloads')
              } else if (failedTask) {
                void handleInstall(selectedGame.id, failedTask.source_id)
              } else {
                openInstallConfirmation()
              }
            }}
          >
            {isInstalling
              ? 'Installing...'
              : !installedSource
                ? queued ? 'Queued · View downloads' : failedTask ? `Retry ${storeLabel(failedTask.store)} install` : 'Install'
                : runtimeStatus ===
                    'launching'
                  ? 'Launching...'
                  : runtimeStatus ===
                      'running'
                    ? '● Running'
                    : 'Play'}
          </button>

          {gameUpdates.filter(u => u.id === selectedGame.id).map(u =>
            <span className="detail-patch" key={u.store === 'steam' ? u.appId : `source-${u.sourceId}`}>
              {renderUpdateButton(u)}
              {u.state === 'Updating' && transferLabel(u) && <small>{transferLabel(u)}</small>}
            </span>)}
          {gameTasks.map(task => <InstallProgress key={task.source_id} task={task} />)}
          {isInstalling && downloadWarning && <p role="status">Checking download status again…</p>}

          <button className="manage-game" aria-expanded={managing} onClick={() => setManaging(!managing)}>Manage game</button>
          <button className="favorite-game" aria-label="Favorite" aria-pressed={favorites.includes(selectedGame.id)}
            onClick={() => toggleFavorite(selectedGame.id)}><Heart size={21} /></button>
          {managing && <>
          {installedSource &&
            runtimeStatus === 'stopped' && (
              <button
                className="uninstall-button"
                disabled={
                  uninstallingGameId !== null ||
                  isActionBusy
                }
                onClick={
                  openUninstallConfirmation
                }
              >
                {isUninstalling
                  ? 'Uninstalling...'
                  : 'Uninstall'}
              </button>
            )}

          <button
            className="change-artwork-button"
            onClick={
              openArtworkPicker
            }
          >
            Change Artwork
          </button>
          </>}
        </div>

        {isUninstalling && <p role="status">{eaHandoff
          ? 'In the EA app, open Library, select the game and choose Manage → Uninstall.' : 'Checking for removal…'}</p>}
        {recovery && !isInstalling && !isUninstalling && (
          <div className="recovery-card" role="alert">
            <TriangleAlert size={18} /><span>{recovery.message}</span>
            {installedSource && window.launcher.platform === 'linux' && runtimeStatus === 'stopped' &&
              <button className="download-action" onClick={() => {
                setManaging(true)
                requestAnimationFrame(() => document.querySelector<HTMLButtonElement>('.repair-toggle')?.focus())
              }}>Recovery options</button>}
            {recovery.services && <button className="download-action" onClick={openServices}>Services</button>}
            {failedTask && <button className="download-action" onClick={() => navigateTo('downloads')}>Downloads</button>}
          </div>
        )}

        {managing && window.launcher.platform === 'linux' && runtimeStatus === 'stopped' &&
          selectedGame.sources.filter(source => source.install_state === 'installed').map((source, _, editions) =>
            <GameSettings key={source.source_id} source={source} store={storeLabel(source.store)}
              retry={!isActionBusy ? () => void handlePlay(selectedGame.id, source.source_id, true) : undefined}
              play={editions.length > 1 && !isActionBusy && !isUninstalling
                ? () => void handlePlay(selectedGame.id, source.source_id) : undefined} />)}

        {selectedGame.sources.map(source => <CompatibilityReport key={source.source_id}
          source={source} store={storeLabel(source.store)} />)}

                <dl className="game-stats">
                  <div><dt>Last played</dt><dd>{formatLastPlayed(selectedGame.last_played_at)}</dd></div>
                  <div><dt>Play time</dt><dd>{formatPlaytime(selectedGame.total_play_seconds)}</dd></div>
                  <div><dt>Launches</dt><dd>{selectedGame.session_count}</dd></div>
                </dl>
        {selectedGame.sources.some(source => source.store === "steam" && source.owned) && <Gallery key={selectedGame.id} gameId={selectedGame.id} />}
        <div className="details-body">
          <section className="details-card about-card">
            <h2>About this game</h2>
            <p>{description}</p>

            <h3>Owned on</h3>
            <ul className="owned-list">
              {selectedGame.sources.filter((source) => source.owned).map((source) => (
                <li key={source.source_id}>
                  {(source.store === 'steam' || source.store === 'epic') && (
                    <PlatformLogo store={source.store} className="owned-logo" />
                  )}
                  <strong>{storeLabel(source.store)}</strong>
                  <span>
                    {source.install_state === 'installed'
                      ? 'Installed'
                      : gameTasks.some(task => task.source_id === source.source_id)
                        ? 'Installing…'
                        : 'Not installed'}
                  </span>
                </li>
              ))}
            </ul>
          </section>

          <aside className="details-card install-card">
            <div className={installedSource ? 'install-status ready' : 'install-status'}>
              {installedSource ? <CircleCheck size={22} /> : <ArrowDownToLine size={22} />}
              <div>
                <strong>{installedSource ? 'Installed' : isInstalling ? 'Installing' : 'Not installed'}</strong>
                <span>{installedSource ? 'Ready to play' : isInstalling ? gameTasks[0]?.phase ?? 'Preparing' : 'Install to start playing'}</span>
              </div>
            </div>

            {installedSource && (
              <dl className="install-details">
                <div>
                  <dt>Store</dt>
                  <dd>{storeLabel(installedSource.store)}</dd>
                </div>
                {installedSource.install_path && (
                  <div>
                    <dt>Location</dt>
                    <dd className="install-path" title={installedSource.install_path}>{installedSource.install_path}</dd>
                  </div>
                )}
              </dl>
            )}
          </aside>
        </div>

        {showInstallConfirm && (
          <div
            className="artwork-overlay"
            role="dialog"
            aria-modal="true"
            aria-label="Confirm install"
          >
            <div className="artwork-picker">
              <div className="artwork-picker-header">
                <div>
                  <h2>
                    Install {selectedGame.title}?
                  </h2>
                  <p>
                    {preferredStoreName(selectedGame) === 'EA app'
                      ? 'When this install starts, select the game in EA Library and choose Download. The queue waits for completion.'
                      : 'Install now or add this game to the queue in Downloads.'}
                  </p>
                </div>
              </div>

              <div className="artwork-footer">
                <button
                  className={
                    installChoice === 'cancel'
                      ? 'secondary-button selected'
                      : 'secondary-button'
                  }
                  onFocus={() =>
                    setInstallChoice('cancel')
                  }
                  onClick={
                    closeInstallConfirmation
                  }
                >
                  Cancel
                </button>

                <button
                  className={
                    installChoice === 'install'
                      ? 'play-button selected'
                      : 'play-button'
                  }
                  onFocus={() =>
                    setInstallChoice('install')
                  }
                  onClick={
                    confirmInstallGame
                  }
                >
                  Install
                </button>
                <button className="secondary-button queue-add" onClick={() => {
                  closeInstallConfirmation()
                  void changeQueue('add', preferredInstallSource(selectedGame)?.source_id)
                }}>Add to queue</button>
              </div>
            </div>
          </div>
        )}

        {showUninstallConfirm && (
          <div
            className="artwork-overlay"
            role="dialog"
            aria-modal="true"
            aria-label="Confirm uninstall"
          >
            <div className="artwork-picker">
              <div className="artwork-picker-header">
                <div>
                  <h2>
                    Uninstall {selectedGame.title}{installedSource ? ` (${storeLabel(installedSource.store)})` : ''}?
                  </h2>
                  <p>
                    {installedSource?.store === 'ea'
                      ? 'FinalForm will start EA’s uninstaller. If unavailable, finish removal in the EA app.'
                      : 'This removes the game from this device. It stays in your store library.'}
                  </p>
                </div>
              </div>

              <div className="artwork-footer">
                <button
                  className={
                    uninstallChoice === 'cancel'
                      ? 'secondary-button selected'
                      : 'secondary-button'
                  }
                  onFocus={() =>
                    setUninstallChoice('cancel')
                  }
                  onClick={
                    closeUninstallConfirmation
                  }
                >
                  Cancel
                </button>

                <button
                  className={
                    uninstallChoice === 'uninstall'
                      ? 'play-button selected'
                      : 'play-button'
                  }
                  onFocus={() =>
                    setUninstallChoice('uninstall')
                  }
                  onClick={
                    confirmUninstallGame
                  }
                >
                  Uninstall
                </button>
              </div>
            </div>
          </div>
        )}

        {artworkPickerOpen && (
          <div
            className="artwork-overlay"
            role="dialog"
            aria-modal="true"
            aria-label="Choose artwork"
          >
            <div className="artwork-picker">
              <div className="artwork-picker-header">
                <div>
                  <h2>
                    Choose Artwork
                  </h2>

                  <p>
                    {selectedGame.title}
                  </p>
                </div>

                <button
                  className="artwork-close" aria-label="Close artwork"
                  onClick={
                    closeArtworkPicker
                  }
                >
                  ✕
                </button>
              </div>

              {artworkLoading ? (
                <div className="artwork-message">
                  Loading artwork...
                </div>
              ) : artworkOptions.length ===
                0 ? (
                <div className="artwork-message">
                  {artworkError || 'No alternate artwork found.'}
                </div>
              ) : (
                <div className="artwork-grid">
                  {artworkOptions.map(
                    (
                      artwork,
                      index
                    ) => (
                      <button
                        key={
                          artwork.id
                        }
                        className="artwork-card"
                        onClick={() =>
                          chooseArtwork(
                            artwork.url
                          )
                        }
                      >
                        <img
                          src={
                            artwork.url
                          }
                          alt={`Artwork option ${
                            index + 1
                          }`}
                        />
                      </button>
                    )
                  )}
                </div>
              )}

              <div className="artwork-footer">
                <button
                  className="secondary-button"
                  onClick={
                    useDefaultArtwork
                  }
                >
                  Use Default
                </button>

                <div className="artwork-controls">
                  <span>
                    Select
                  </span>

                  <span>
                    Back to cancel
                  </span>
                </div>
              </div>
            </div>
          </div>
        )}
          </main>
        </div>
      </div>
    )
  }

  function renderUpdateButton(update: (typeof gameUpdates)[number] | { store: 'steam'; id: null; appId: '228980'; title: string; state: string }) {
    const key = update.store === 'steam' ? update.appId : 'source-' + update.sourceId
    const progress = 'progress' in update && update.progress ? ' ' + Math.floor(update.progress) + '%' : ''
    const busy = requesting.includes(key) || update.state === 'Requested' || update.state === 'Updating'
    const label = busy ? (update.state === 'Updating' ? 'Updating' + progress : 'Requested')
      : update.store === 'ea' ? 'Open EA'
      : ['Not started', 'Retry update'].includes(update.state) ? 'Retry update' : 'Update'
    return (
      <button className="quiet-action patch-action" data-store={update.store} data-controller-focus
        aria-label={`${label} ${update.title} on ${storeLabel(update.store)}`} disabled={busy}
        onClick={async () => {
          setRequesting(old => [...old, key])
          try {
            const result = update.store === 'steam'
              ? await window.launcher.updateSteamGame(update.appId)
              : await window.launcher.updateStoreGame(update.sourceId)
            if (!result.success) throw Error(result.reason)
          } catch (error) {
            const message = error instanceof Error && error.message === 'playing'
              ? 'Close the running game before updating.'
              : error instanceof Error && error.message === 'busy' ? 'Wait for the current update to finish.'
              : error instanceof Error && error.message === 'changed' ? 'Update status changed. Check again in Downloads.'
              : `Check your ${storeLabel(update.store)} connection and try again.`
            if (selectedGameRef.current?.id === update.id) setIssue({ gameId: update.id, message })
            else setHubIssue({ message })
          } finally {
            setRequesting(old => old.filter(id => id !== key))
            refreshUpdates(n => n + 1)
            if (update.store !== 'steam') void checkStoreUpdates()
          }
        }}>{label}</button>
    )
  }

  function renderGameCard(game: Game, compact = false, section = 'grid') {
    const plan = activeView === 'library' && planFilter ? planMatch(game, libraryFilter, planFilter) : undefined
    const stores = plan?.target.store ?? game.stores
    const installed = plan?.installed ?? game.installed
    const rating = ratingFor(game, plan?.target.store ?? (activeView === 'library' ? libraryFilter : 'all'))
    const hasUpdate = gameUpdates.some(update => update.id === game.id)
    return (
      <button
        key={game.id}
        className={compact ? 'hub-game-card compact' : 'hub-game-card'}
        data-origin={`${section}-${game.id}`}
        data-controller-focus
        data-pad-up={activeView === 'home' ? '.featured-actions button' : undefined}
        data-preview={activeView === 'home' && spotlight?.id === game.id}
        onFocus={() => activeView === 'home' ? setHomeId(game.id) : setFocusId(game.id)}
        onPointerEnter={() => activeView === 'home' ? setHomeId(game.id) : setFocusId(game.id)}
        onClick={() => openGame(game.id)}
        aria-label={`Open ${game.title}, ${ratings[rating].label}${hasUpdate ? ', update pending' : ''}`}
      >
        <span className="hub-game-art">
          <Cover game={game} />
          <span className="game-platform-badges" aria-label={`Available on ${stores}`}>
            {stores.split(',').filter(Boolean).map((store) => (
              <span className={`game-platform-badge ${store}`} key={store} title={storeLabel(store)}>
                <PlatformLogo store={store as StoreId} />
              </span>
            ))}
          </span>
          <RatingBadge rating={rating} compact />
          {plan && planFilter && <PlanLabel plan={plan} filter={planFilter} />}
          {hasUpdate && <span className="patch-badge">Update</span>}
          <span className={installed ? 'game-state installed' : 'game-state'}>
            {installed ? <CircleCheck size={14} /> : <ArrowDownToLine size={14} />}
          </span>
        </span>
        <span className="hub-game-title">{game.title}</span>
        <span className="hub-game-subtitle">
          {stores.split(',').filter(Boolean).map((store) => store === 'epic' ? 'Epic' : storeLabel(store)).join(' · ') || 'Library'}
        </span>
      </button>
    )
  }

  function renderFeaturedGame(
    showStoreCallToAction = false,
    game = featuredGame,
    label = 'Featured from your library'
  ) {
    if (!game) {
      return (
        <section className="hub-featured empty-featured">
          <div className="featured-copy">
            <span className="eyebrow">Your collection</span>
            <h2>Your games, all together.</h2>
            <p>Connect a store library to bring its games into FinalForm.</p>
            <button className="primary-action" data-controller-focus onClick={() => navigateTo('account')}>
              <Link2 size={17} /> Connect a store
            </button>
          </div>
        </section>
      )
    }

    return (
      <section
        className="hub-featured"
        style={{
          backgroundImage: game.hero_image || game.cover_image
            ? `linear-gradient(90deg, rgba(5,10,17,.96) 0%, rgba(5,10,17,.72) 38%, rgba(5,10,17,.12) 100%), url("${game.hero_image || game.cover_image}")`
            : undefined,
        }}
      >
        <div className="featured-copy">
          <span className="eyebrow"><Sparkles size={14} /> {label}</span>
          <h2>{game.title}</h2>
          <div className="featured-platforms">
            {game.stores.split(',').filter(Boolean).map((store) => (
              <span className="platform-pill" key={store}>{storeLabel(store)}</span>
            ))}
            {game.installed && <span className="platform-pill ready"><CircleCheck size={13} /> Installed</span>}
            {game.last_played_at && <span className="platform-pill"><Clock3 size={13} /> Last played</span>}
          </div>
          <p>{game.description || 'Ready when you are.'}</p>
          <div className="featured-actions">
            <button className="primary-action" data-origin="hero-action" data-pad-left=".hub-nav-item.active"
              data-pad-up=".store-intro button" data-pad-right={showStoreCallToAction ? '.featured-actions .quiet-action' : '.featured-open'} data-controller-focus onClick={() => openGame(game.id)}>
              {game.installed ? <Play size={17} fill="currentColor" /> : <ArrowDownToLine size={17} />}
              {game.installed ? 'Play' : 'View game'}
            </button>
            {showStoreCallToAction && (
              <button className="quiet-action" data-pad-right=".featured-open" data-controller-focus onClick={() => navigateTo('store')}>
                <Store size={17} /> Explore stores
              </button>
            )}
          </div>
        </div>
        <button
          className="featured-open" data-origin="hero-open" data-pad-up=".store-intro button"
          data-pad-left=".featured-actions button:last-child"
          data-controller-focus
          onClick={() => openGame(game.id)}
          aria-label={`Game info for ${game.title}`}
        ><ChevronRight size={22} /></button>
      </section>
    )
  }

  function renderGameRail(title: string, items: Game[], icon: 'clock' | 'sparkles' = 'clock') {
    const RailIcon = icon === 'clock' ? Clock3 : Sparkles
    return (
      <section className="hub-section">
        <div className="section-heading">
          <h2><RailIcon size={18} /> {title}</h2>
          {items.length > 0 && <span>{items.length} games</span>}
        </div>
        {items.length > 0 ? (
          <div className="game-rail">
            {items.map((game) => renderGameCard(game, true, title))}
          </div>
        ) : (
          <div className="empty-strip">Games from your connected libraries will appear here.</div>
        )}
      </section>
    )
  }

  function renderLibraryToolbar() {
    const filters: { id: LibraryFilter; label: string; count: number }[] = [
      { id: 'all', label: 'All games', count: games.length },
      { id: 'installed', label: 'Installed', count: installedGames.length },
      { id: 'favorites', label: 'Favorites', count: games.filter(game => favorites.includes(game.id)).length },
      { id: 'not-installed', label: 'Not installed', count: games.length - installedGames.length },
      { id: 'steam', label: 'Steam', count: steamGames.length },
      { id: 'epic', label: 'Epic Games', count: epicGames.length },
      { id: 'ea', label: 'EA', count: eaGames.length },
      { id: 'gog', label: 'GOG', count: gogGames.length },
    ]

    return (
      <div className="library-toolbar">
        <div className="filter-tabs" role="group" aria-label="Filter games">
          {filters.map((filter, index) => (
            <button
              key={filter.id}
              className={libraryFilter === filter.id ? 'filter-tab active' : 'filter-tab'}
              data-controller-focus
              data-pad-up='.compat-filters [aria-pressed=true]'
              data-library-filter={filter.id}
              data-pad-left={index ? '[data-library-filter="' + filters[index - 1].id + '"]' : undefined}
              data-pad-right={index + 1 < filters.length ? '[data-library-filter="' + filters[index + 1].id + '"]' : '.sort-button'}
              data-pad-down=".library-all-section .hub-game-card"
              aria-pressed={libraryFilter === filter.id}
              onClick={() => setLibraryFilter(filter.id)}
            >
              {filter.label}<span>{filter.count}</span>
            </button>
          ))}
        </div>
        <div className="library-sort">
          <SlidersHorizontal size={16} />
          <span>Sort</span>
          <div className="sort-buttons">
            <button data-pad-up=".all-games-heading button, [data-entry=search]" className={sortBy === 'recent' ? 'sort-button active' : 'sort-button'} data-controller-focus aria-label="Sort by recently added" onClick={() => setSortBy('recent')}><Clock3 size={15} /></button>
            <button data-pad-up=".all-games-heading button, [data-entry=search]" className={sortBy === 'title' ? 'sort-button active' : 'sort-button'} data-controller-focus aria-label="Sort by title" onClick={() => setSortBy('title')}><List size={15} /></button>
            <button data-pad-up=".all-games-heading button, [data-entry=search]" className={sortBy === 'installed' ? 'sort-button active' : 'sort-button'} data-controller-focus aria-label="Sort installed games first" onClick={() => setSortBy('installed')}><CircleCheck size={15} /></button>
          </div>
        </div>
      </div>
    )
  }

  function renderLibraryGrid() {
    return (
      <section className="hub-section library-all-section">
        <div className="section-heading all-games-heading">
          <h2>{planFilter ? 'Windows plan' : 'Game library'} <span className="section-total">{filteredGames.length}</span></h2>
          <button className="windows-toggle" data-pad-right=".all-games-heading .text-action" aria-pressed={!!planFilter} data-controller-focus
            data-pad-down=".compat-filters [aria-pressed=true]" data-pad-up=".hub-nav-item.active"
            onClick={() => setPlanFilter(planFilter ? null : 'candidates')}>
            <Monitor size={18} />{planFilter ? 'Back to library' : 'Windows plan'}
          </button>
          {librarySearch && <button className="text-action" data-controller-focus onClick={() => setLibrarySearch('')}>Clear search</button>}
        </div>
        {planFilter ? <PlanFilters value={planFilter} games={matchingGames} store={libraryFilter} choose={setPlanFilter} />
          : <CompatibilityFilters value={compatFilter} games={matchingGames} store={libraryFilter} choose={setCompatFilter} />}
        {renderLibraryToolbar()}
        {loadingDetails && <p className="loading-inline">Loading game details…</p>}
        {filteredGames.length > 0 ? (
          <div className="hub-game-grid">
            {filteredGames.map(game => renderGameCard(game))}
          </div>
        ) : (
          <div className="empty-state">
            <Search size={24} />
            <h3>No games match this view</h3>
            <p>{planFilter === 'saved' ? 'Open a game and select Add to plan under its Linux report.'
              : planFilter === 'builds' ? 'Steam platform details may still be loading. Try another filter.'
              : 'Try another filter or search term.'}</p>
            <button className="quiet-action" data-controller-focus onClick={() => { setLibraryFilter('all'); setLibrarySearch(''); setCompatFilter('all'); setPlanFilter(null) }}>Show all games</button>
          </div>
        )}
      </section>
    )
  }

  function renderProviderCard(store: StoreId) {
    const isEpic = store === 'epic'
    const isEa = store === 'ea'
    const isGog = store === 'gog'
    const count = isGog ? gogGames.length : isEa ? eaGames.length : isEpic ? epicGames.length : steamGames.length
    const status = providerSyncStatuses[store]
    const connected = status?.connected ?? (isEpic ? epicConnected : false)
    const needsAttention = status?.syncState === 'error'
    const configured = status?.configured ?? false
    const statusLabel = needsAttention
      ? 'Needs attention'
      : connected
        ? 'Connected'
        : configured
          ? 'Not connected'
          : 'Setup required'
    const syncDescription = status?.error
      ? `${status.lastSuccessAt ? `Last successful: ${formatSyncTime(status.lastSuccessAt)} · ` : ''}${recoveryFor(status.error, 'sync').message}`
      :
      (status?.lastSuccessAt
        ? formatSyncTime(status.lastSuccessAt)
        : isGog
          ? (status?.username ? `Signed in as ${status.username}.` : 'Sign in to import your GOG library.')
        : isEa
          ? (status?.installMessage ?? 'Install the EA app (runs under Wine) to import installed games.')
          : isEpic
          ? 'Connect with Legendary to import your library.'
          : 'Set up Steam Web API credentials to sync ownership.')
    const isSyncing = isGog ? syncingGog : isEa ? syncingEa : isEpic ? syncingEpic : syncingSteam
    return (
      <article className="service-card" key={store} data-provider={store}>
        <div className={`service-logo ${store}`}>
          <PlatformLogo store={store} />
        </div>
        <div className="service-info">
          <strong>{storeLabel(store)}</strong>
          <span className={`service-status ${connected ? 'connected' : ''} ${needsAttention ? 'attention' : ''}`}>
            <i />{statusLabel}
          </span>
          <small>{status?.gameCount ?? count} {((status?.gameCount ?? count) === 1) ? 'game' : 'games'} synced</small>
          <small className="service-sync-description">{syncDescription}</small>
        </div>
        <button
          className="service-action"
          data-controller-focus
          disabled={isSyncing || (isGog && !connected)}
          onClick={() => syncLibrary(store)}
        >
          {isSyncing ? <RefreshCw className="spinning" size={15} /> : <RefreshCw size={15} />}
          {isSyncing ? 'Syncing' : needsAttention ? 'Retry sync' : 'Sync library'}
        </button>
        {isGog && (
          <div className="service-extra-actions">
            <button
              className="service-action"
              data-controller-focus
              disabled={gogBusy || !configured}
              onClick={connected ? disconnectGogAccount : connectGogAccount}
            >
              {gogBusy ? 'Working…' : connected ? 'Sign out' : 'Sign in to GOG'}
            </button>
          </div>
        )}
        {isEa && (
          <div className="service-extra-actions">
            <button
              className="service-action"
              data-controller-focus
              disabled={eaBusy || !status?.configured || status?.installing}
              onClick={() => runEaAction(connected ? window.launcher.openEaApp : window.launcher.installEaApp)}
            >
              {connected ? 'Open EA app' : status?.installing ? 'Installing…' : 'Install EA app'}
            </button>
            <button
              className={status?.eaPlay ? 'toggle-switch on' : 'toggle-switch'}
              role="switch"
              aria-checked={Boolean(status?.eaPlay)}
              aria-label="I have EA Play"
              title="Include EA Play Play List games (requires membership)"
              data-controller-focus
              disabled={eaBusy}
              onClick={() => runEaAction(async () => {
                await window.launcher.setEaPlayMember(!status?.eaPlay)
                await window.launcher.syncEa()
                setGames(await window.launcher.getGames())
                return { success: true }
              })}
            ><span /></button>
            <small>EA Play</small>
          </div>
        )}
      </article>
    )
  }

  function renderMoreStores() {
    return (
      <>
        <div className="section-heading more-stores-heading">
          <h2>More store fronts</h2>
          <span>Coming soon</span>
        </div>
        <div className="service-grid">
          {upcomingStores.map((store) => (
            <article className="service-card upcoming" key={store.id}>
              <div className="service-logo">
                {store.icon
                  ? <svg viewBox="0 0 24 24" role="img" aria-label={store.label}><path d={store.icon.path} /></svg>
                  : <span className="store-initial">{store.initial}</span>}
              </div>
              <div className="service-info">
                <strong>{store.label}</strong>
                <span className="service-status"><i />Not connected</span>
                <small className="service-sync-description">{store.note}</small>
              </div>
              <button
                className="service-action"
                data-controller-focus
                onClick={() => setLibraryMessage(`${store.label} support is coming soon.`)}
              >
                <Link2 size={15} />Connect
              </button>
            </article>
          ))}
        </div>
      </>
    )
  }

  function downloadArt(id: number, fallback?: string | null) {
    const game = games.find(item => item.id === id)
    const src = game?.hero_image || game?.cover_image || fallback
    return <div className="download-task-art">{src ? <img src={src} alt="" /> : <Gamepad2 />}</div>
  }

  function renderMediaView() {
    return (
      <>
        <h1 className="destination-title">Media</h1>
        <section className="jellyfin-panel">
          <h2>Discover Jellyfin</h2>
          <p>Stream movies, shows and music from your server.</p>
          <div className="jellyfin-actions">
            {jellyfinPlayerStatus?.installed ? (
              <button
                className="service-action"
                data-controller-focus
                onClick={async () => {
                  try {
                    const result = await window.launcher.openJellyfin()
                    setMediaMessage(result.player === 'flatpak' ? 'Opened Jellyfin Desktop.' : 'Opened Jellyfin Media Player.')
                  } catch (error) {
                    setMediaMessage(error instanceof Error ? error.message : 'Could not open Jellyfin Desktop.')
                  }
                }}
              ><Play size={15} />Open Jellyfin</button>
            ) : (
              <button
                className="service-action"
                data-controller-focus
                disabled={jellyfinInstallBusy || jellyfinPlayerStatus === null}
                onClick={async () => {
                  setJellyfinInstallBusy(true)
                  setMediaMessage('Preparing Jellyfin Desktop installation…')
                  try {
                    await window.launcher.installJellyfinDesktop()
                    setJellyfinPlayerStatus(await window.launcher.getJellyfinPlayerStatus())
                    setMediaMessage('Jellyfin Desktop installed.')
                  } catch (error) {
                    setMediaMessage(error instanceof Error ? error.message : 'Could not install Jellyfin Desktop.')
                  } finally {
                    setJellyfinInstallBusy(false)
                  }
                }}
              ><Download size={15} />{jellyfinInstallBusy ? 'Installing…' : 'Install Jellyfin Desktop'}</button>
            )}
          </div>
        </section>
        <section className="hub-section media-services-section">
          <div className="section-heading">
            <h2>Streaming apps</h2>
          </div>
          <div className="media-service-grid">
            {streamingServices.map((service) => (
              <button
                className={`media-service-card ${service.id}`}
                data-controller-focus
                key={service.id}
                disabled={service.id === 'spotify' && (!spotifyStatus || spotifyInstallBusy)}
                onClick={async () => {
                  setMediaMessage(null)
                  try {
                    if (service.id === 'spotify' && !spotifyStatus?.installed) {
                      setSpotifyInstallBusy(true)
                      setMediaMessage('Requesting authorization to install Spotify…')
                      await window.launcher.installSpotify()
                      setSpotifyStatus(await window.launcher.getSpotifyStatus())
                      await window.launcher.openStreamingService(service.id)
                      setMediaMessage('Spotify installed and opened.')
                      return
                    }
                    const result = await window.launcher.openStreamingService(service.id)
                    setMediaMessage(result.player === 'desktop' ? `Opened ${service.label} desktop app.` : `Opened ${service.label} app window.`)
                  } catch (error) {
                    setMediaMessage(error instanceof Error ? error.message : `Could not open ${service.label}.`)
                  } finally {
                    setSpotifyInstallBusy(false)
                  }
                }}
              >
                <span className="media-service-mark">
                  {service.mark === 'play' ? <Play size={18} fill="currentColor" /> : service.mark}
                </span>
                <span className="media-service-copy">
                  <span className="media-service-name">{service.label}</span>
                  {service.id === 'spotify' && <small>{spotifyInstallBusy ? (spotifyStatus?.installMessage || 'Installing…') : spotifyStatus?.installed ? 'Desktop app · Open' : 'Install desktop app'}</small>}
                </span>
                {service.id === 'spotify' && !spotifyStatus?.installed ? <Download size={15} /> : <ExternalLink size={15} />}
              </button>
            ))}
          </div>
        </section>
        {mediaMessage && <p className="media-message" role="status">{mediaMessage}</p>}
      </>
    )
  }

  function renderSocialView() {
    return (
      <>
        <h1 className="destination-title">Social</h1>
        <div className="social-columns">
        <section className="social-activity">
          <h2>Recently played</h2>
          {!lastPlayedGames.length && <p>Your recent games will appear here after you play.</p>}
          {lastPlayedGames.slice(0, 4).map(game => (
            <button key={game.id} data-controller-focus data-origin={'social-' + game.id}
              onClick={() => openGame(game.id)}>
              <Cover game={game} />
              <span>{game.title}<small>{formatLastPlayed(game.last_played_at)}</small></span>
              <ChevronRight />
            </button>
          ))}
        </section>
        <div className="social-card">
          {spotlight && <Backdrop key={spotlight.id} game={spotlight} />}
          <div className="social-profile">
            <Portrait avatar={avatar} />
            <strong>{profileName || 'Player'}</strong>
            <button className="quiet-action" data-controller-focus onClick={() => navigateTo('account')}>View profile</button>
          </div>
        <section className="discord-panel">
          <div className="discord-heading">
            <span className="discord-mark"><UsersRound size={20} /></span>
            <div>
              <h2>Discord</h2>
              <p>{discordStatus?.installed ? 'Desktop app installed' : 'Official Linux desktop app'}</p>
            </div>
            <span className={`service-status ${discordStatus?.installed ? 'connected' : ''}`}>
              <i />{discordStatus?.installing ? 'Installing' : discordStatus?.installed ? 'Installed' : discordStatus ? 'Not installed' : 'Checking'}
            </span>
          </div>
          {discordStatus?.installMessage && <p className="discord-note">{discordStatus.installMessage}</p>}
          <div className="discord-actions">
            <button
              className="service-action"
              data-controller-focus
              disabled={!discordStatus || discordBusy || discordStatus.installing}
              onClick={async () => {
                setDiscordBusy(true)
                setSocialMessage(null)
                try {
                  if (!discordStatus?.installed) {
                    await window.launcher.installDiscord()
                    setDiscordStatus(await window.launcher.getDiscordStatus())
                  }
                  await window.launcher.launchDiscord()
                  setSocialMessage('Discord is open. Sign in or join voice in the Discord app.')
                } catch (error) {
                  setSocialMessage(error instanceof Error ? error.message : 'Could not open Discord.')
                  try {
                    setDiscordStatus(await window.launcher.getDiscordStatus())
                  } catch {}
                } finally {
                  setDiscordBusy(false)
                }
              }}
            >
              {discordStatus?.installed ? <ExternalLink size={15} /> : <Download size={15} />}
              {discordBusy ? 'Working…' : discordStatus?.installed ? 'Open Discord' : 'Install Discord'}
            </button>
          </div>
          <p className="discord-note">Discord manages your sign-in, friends, and voice session. It stays open when FinalForm launches a game.</p>
        </section>
        </div>
        </div>
        {socialMessage && <p className="media-message" role="status">{socialMessage}</p>}
      </>
    )
  }

  function renderIdentity() {
    return <>
      <div className="identity-header">
        <Portrait avatar={avatar} />
        <div><h2>{profileName || 'Player'}</h2><small>{avatar < 0 ? 'Guest session' : 'Local profile'}</small></div>
        {avatar >= 0 && <button className="quiet-action edit-player" aria-expanded={editing}
          onClick={() => {
            if (!editing) pendingFocus.current = '[data-entry="profile"]'
            setEditing(!editing)
          }}>{editing ? 'Done' : 'Edit profile'}</button>}
      </div>
      {editing && avatar >= 0 && <div className="edit-identity">
        <label className="form-field"><span>Display name</span><input data-entry="profile" value={profileName}
          maxLength={32} onChange={event => profiles.change({ name: event.target.value })}
          onBlur={() => { if (!profileName.trim()) profiles.change({ name: 'Player' }) }} /></label>
        {['Explorer', 'Pilot', 'Astronaut', 'Fox'].map((label, index) =>
          <button key={label} aria-label={label} aria-pressed={avatar === index}
            onClick={() => profiles.change({ avatar: index })}><Portrait avatar={index} /></button>)}
      </div>}
      {profiles.error && <p role="alert">Couldn’t save profiles on this device.</p>}
      <h3>Linked accounts</h3>
      <div className="linked-stores">
        {(['steam', 'epic', 'gog', 'ea'] as const).map(store => {
          const status = providerSyncStatuses[store]
          const connected = status?.connected ?? (store === 'epic' && epicConnected)
          return <button key={store} onClick={() => {
            goSettings('services')
            pendingFocus.current = '[data-provider="' + store + '"] button:enabled'
          }}>
            <PlatformLogo store={store} />{storeLabel(store)}
            <span>{status?.syncState === 'error' ? 'Needs attention' : connected
              ? <><CircleCheck size={16} /> Connected</> : 'Link account'}</span>
            <ChevronRight />
          </button>
        })}
      </div>
      <p>Store sign-ins, games and play history are shared on this console.</p>
      <button className="quiet-action switch-player" onClick={() => showMenu('players')}><UsersRound size={18} />Switch profile</button>
    </>
  }

  function renderSettingsView() {
    const tabs: { id: SettingsTab; label: string; icon: typeof UserRound }[] = [
      { id: 'account', label: 'Account', icon: UserRound },
      { id: 'services', label: 'Connected services', icon: Link2 },
      { id: 'controller', label: 'Controller', icon: Gamepad2 },
      { id: 'interface', label: 'Interface', icon: Monitor },
      { id: 'downloads', label: 'Downloads', icon: Download },
      { id: 'storage', label: 'Storage', icon: HardDrive },
      { id: 'game', label: 'Game settings', icon: SlidersHorizontal },
      { id: 'system', label: 'System', icon: Settings },
    ]
    const activeTab = tabs.find((tab) => tab.id === settingsTab) ?? tabs[0]
    const ActiveIcon = activeTab.icon

    return (
      <div className="settings-view">
        <div className="settings-sidebar">
        <h1 className="destination-title">Settings</h1>
        <div className="settings-tabs" aria-orientation="vertical" role="tablist" aria-label="Settings sections">
          {tabs.map((tab) => {
            const Icon = tab.icon
            return (
              <button
                key={tab.id}
                role="tab"
                aria-label={tab.label}
                aria-selected={settingsTab === tab.id}
                data-pad-right={settingsTab === tab.id ? '.settings-content :is(button:enabled,input:enabled)' : undefined}
                className={settingsTab === tab.id ? 'settings-tab active' : 'settings-tab'}
                data-controller-focus
                onClick={() => setSettingsTab(tab.id)}
              ><Icon size={16} /><span>{tab.label}</span></button>
            )
          })}
        </div>
        </div>
        <section className="settings-content" key={settingsTab}>
          <div className="settings-title-row">
            <div><span className="eyebrow">Preferences</span><h2><ActiveIcon size={21} />{activeTab.label}</h2></div>
          </div>
          {settingsTab === 'account' && (
            <div className="settings-panel account-panel">
              {renderIdentity()}
              <div className="account-numbers"><div><strong>{games.length}</strong><span>Games</span></div><div><strong>{installedGames.length}</strong><span>Installed</span></div><div><strong>{steamGames.length + epicGames.length + eaGames.length + gogGames.length}</strong><span>Store entries</span></div></div>
              <div className="account-link-section">
                <div className="account-link-heading">
                  <div>
                    <strong>FinalForm account</strong>
                    <p>{accountLinkStatus.status === 'linked' ? `Signed in as ${accountLinkStatus.user?.email}` : accountLinkStatus.status === 'pending' ? 'Approve the code in your browser to finish linking.' : 'Connect your web account to this console.'}</p>
                  </div>
                  {accountLinkStatus.status === 'linked' && <span className="account-link-pill connected"><CircleCheck size={14} />Connected</span>}
                  {accountLinkStatus.status === 'pending' && <span className="account-link-pill pending">Waiting</span>}
                </div>
                {accountLinkStatus.status === 'pending' && (
                  <div className="account-link-pending">
                    <span className="account-link-code">{accountLinkStatus.userCode}</span>
                    <span className="account-link-expiry">Expires in {Math.max(0, Math.ceil(((accountLinkStatus.expiresAt ?? Date.now()) - Date.now()) / 1000))} seconds</span>
                    {accountLinkStatus.message && <p className="account-link-message">{accountLinkStatus.message}</p>}
                    <div className="account-link-actions">
                      <button className="quiet-action" data-controller-focus disabled={accountLinkBusy} onClick={async () => {
                        setAccountLinkBusy(true)
                        try {
                          await window.launcher.openAccountVerification()
                        } catch (error) {
                          setAccountLinkStatus((current) => ({ ...current, message: error instanceof Error ? error.message : 'Could not open the account page.' }))
                        } finally {
                          setAccountLinkBusy(false)
                        }
                      }}>Open account page</button>
                      <button className="quiet-action" data-controller-focus disabled={accountLinkBusy} onClick={async () => {
                        setAccountLinkBusy(true)
                        try {
                          setAccountLinkStatus(await window.launcher.cancelAccountLink())
                        } finally {
                          setAccountLinkBusy(false)
                        }
                      }}>Cancel</button>
                    </div>
                  </div>
                )}
                {accountLinkStatus.message && accountLinkStatus.status !== 'pending' && <p className="account-link-message" role="status">{accountLinkStatus.message}</p>}
                {accountLinkStatus.status === 'linked' ? (
                  <button className="quiet-action" data-controller-focus disabled={accountLinkBusy} onClick={async () => {
                    setAccountLinkBusy(true)
                    try {
                      const result = await window.launcher.unlinkAccount()
                      setAccountLinkStatus({ status: 'unlinked', message: result.remoteRevoked ? 'This console was disconnected.' : 'Disconnected locally. The account service could not confirm remote revocation.' })
                    } catch (error) {
                      setAccountLinkStatus({ status: 'error', message: error instanceof Error ? error.message : 'Could not disconnect the account.' })
                    } finally {
                      setAccountLinkBusy(false)
                    }
                  }}>Disconnect account</button>
                ) : accountLinkStatus.status !== 'pending' && (
                  <button className="quiet-action" data-controller-focus disabled={accountLinkBusy || accountLinkStatus.status === 'loading'} onClick={async () => {
                    setAccountLinkBusy(true)
                    try {
                      setAccountLinkStatus(await window.launcher.beginAccountLink())
                    } catch (error) {
                      setAccountLinkStatus({ status: 'error', message: error instanceof Error ? error.message : 'Could not start account linking.' })
                    } finally {
                      setAccountLinkBusy(false)
                    }
                  }}><Link2 size={15} />Connect account</button>
                )}
              </div>
              <button className="quiet-action" data-controller-focus onClick={() => { setSettingsTab('services'); navigateTo('settings') }}>Manage connected services <ChevronRight size={16} /></button>
            </div>
          )}
          {settingsTab === 'services' && (
            <div className="service-list">
              <p className="settings-description">Synchronize game libraries from providers supported by this MVP.</p>
              {renderProviderCard('steam')}
              {renderProviderCard('epic')}
              {renderProviderCard('ea')}
              {renderProviderCard('gog')}
              {renderMoreStores()}
            </div>
          )}
          {settingsTab === 'controller' && (
            <div className="settings-panel">
              <div className="setting-row">
                <span className="setting-icon"><Gamepad2 size={18} /></span>
                <div><strong>Controller navigation</strong>
                  <p>{controllerReady ? 'L1 / R1 switch tabs · D-pad moves · Right stick scrolls · Select opens or types · Back returns · Secondary cycles controls · Options opens Quick settings or returns from another app.'
                    : controllerStatus === 'denied' ? 'Check joystick permissions for your Linux user. Retrying automatically.'
                    : controllerStatus === 'unsupported' ? 'No matching button layout. Connect a supported DualSense controller.'
                    : 'Connect a controller to resume navigation. FinalForm checks automatically.'}</p>
                </div>
                <span className={controllerReady ? 'enabled-pill' : 'setting-value'}>
                  {controllerReady && <CircleCheck size={14} />}{controllerLabel}
                </span>
              </div>
              <div className="setting-row"><span className="setting-icon"><Keyboard size={18} /></span><div><strong>External app controls</strong><p>Mouse mode starts when you open an external app. Press Create to toggle it. Left stick moves, right stick scrolls, ✕ clicks, ○ escapes. D-pad tabs between controls, R1 presses Enter and △ opens the keyboard. Options returns to FinalForm.</p></div></div>
              <div className="setting-row"><span className="setting-icon"><Keyboard size={18} /></span><div><strong>Keyboard navigation</strong><p>Arrow keys move focus; Enter selects; Escape goes back.</p></div><span className="enabled-pill"><CircleCheck size={14} /> Enabled</span></div>
            </div>
          )}
          {settingsTab === 'interface' && (
            <div className="settings-panel">
              <div className="setting-row"><span className="setting-icon"><Grid2X2 size={18} /></span><div><strong>Compact library</strong><p>Use smaller cards in game rows and grids.</p></div><button className={compactMode ? 'toggle-switch on' : 'toggle-switch'} role="switch" aria-label="Compact library" data-pad-up=".settings-tab.active" data-pad-left=".settings-tab.active" aria-checked={compactMode} data-controller-focus onClick={() => profiles.change({ compact: !compactMode })}><span /></button></div>
              <div className="setting-row">
                <span className="setting-icon"><Volume2 size={18} /></span>
                <div><strong>Interface sounds</strong><p>Startup, navigation and typing sounds for this console.</p></div>
                <button className="quiet-action" data-sound-level data-pad-left=".settings-tab.active"
                  aria-label={'Interface sounds, ' + levelLabels[feedback.sound]} onClick={feedback.cycleSound}>
                  {levelLabels[feedback.sound]}
                </button>
              </div>
              <div className="setting-row">
                <span className="setting-icon"><Monitor size={18} /></span>
                <div><strong>Reduce motion</strong><p>Skip transitions and shorten the startup animation.</p></div>
                <button className={feedback.reduced ? 'toggle-switch on' : 'toggle-switch'} role="switch"
                  aria-label="Reduce motion" aria-checked={feedback.reduced} data-pad-left=".settings-tab.active"
                  onClick={feedback.toggleMotion}><span /></button>
              </div>
              <div className="setting-row"><span className="setting-icon"><Monitor size={18} /></span><div><strong>Display mode</strong><p>Designed for desktop and TV-sized displays.</p></div><span className="setting-value">Automatic</span></div>
              <div className="setting-row"><span className="setting-icon"><Monitor size={18}/></span>
                <div><strong>Game descriptions</strong><p>{languageError ? 'Could not save language. Try again.' : 'Choose the language for game details. Availability varies by publisher.'}</p></div>
                <button data-controller-focus className="quiet-action" data-language data-pad-left=".settings-tab.active" onClick={async()=>{
                  const list=Object.keys(descriptionLanguages)
                  try {
                    setLanguage(await window.launcher.gameLanguage(list[(list.indexOf(language)+1)%list.length]))
                    setLanguageError(false)
                  } catch {setLanguageError(true)}
                }}>{descriptionLanguages[language]} ›</button>
              </div>
            </div>
          )}
          {settingsTab === 'downloads' && (
            <div className="settings-panel">
              <div className="setting-row">
                <span className="setting-icon"><RefreshCw size={18} /></span>
                <div><strong>Automatic game updates</strong>
                  <p>While idle, update Steam (including paused patches), Epic and GOG games. Open EA once per pending update. Enable automatic updates in EA too.</p>
                </div>
                <button role="switch" aria-label="Automatic game updates" aria-checked={autoGames}
                  className={autoGames ? 'toggle-switch on' : 'toggle-switch'} data-controller-focus
                  data-pad-up=".settings-tab.active" aria-disabled={savingUpdates}
                  onClick={async () => {
                    if (savingUpdates) return
                    setSavingUpdates(true)
                    try {
                      setAutoGames(await window.launcher.setAutomaticUpdates(!autoGames))
                      refreshUpdates(n => n + 1)
                    } catch { setHubIssue({ message: 'Couldn’t save automatic updates. Try again.' }) }
                    finally { setSavingUpdates(false) }
                  }}><span /></button>
              </div>
              <div className="setting-row">
                <span className="setting-icon"><Clock3 size={18} /></span>
                <div><strong>Automatic update hours</strong>
                  <p>Daily in console time. Manual updates are always available. Active transfers continue after the window closes.</p>
                </div>
                <button className="quiet-action" data-controller-focus data-update="window"
                  aria-label={`Automatic update hours, ${policy?.label ?? 'Unavailable'}`} aria-disabled={savingUpdates}
                  onClick={() => cycleUpdateSetting('window')}>{policy?.label ?? 'Unavailable'} <ChevronRight size={15} /></button>
              </div>
              <div className="setting-row">
                <span className="setting-icon"><ArrowDownToLine size={18} /></span>
                <div><strong>Reduce parallel downloads</strong>
                  <p>Use one download worker for new Epic and GOG updates. Steam and EA control their own speeds.</p>
                </div>
                <button className={policy?.reduced ? 'toggle-switch on' : 'toggle-switch'} role="switch"
                  data-controller-focus data-update="reduced" aria-label="Reduce parallel downloads"
                  aria-checked={Boolean(policy?.reduced)} aria-disabled={savingUpdates}
                  onClick={() => cycleUpdateSetting('reduced')}><span /></button>
              </div>
              <div className="setting-row"><span className="setting-icon"><HardDrive size={18} /></span><div><strong>Install location</strong><p>Choose where new games are installed.</p></div><button className="quiet-action" data-controller-focus onClick={() => { setSettingsTab('storage'); pendingFocus.current = '.storage-refresh' }}>Storage</button></div>
              <div className="setting-row"><span className="setting-icon"><ArrowDownToLine size={18} /></span><div><strong>Active downloads</strong><p>{activeDownloads.length ? `${activeDownloads.length} active` : 'No active downloads.'}</p></div><button className="quiet-action" data-controller-focus onClick={() => navigateTo('downloads')}>View downloads <ChevronRight size={15} /></button></div>
            </div>
          )}
          {settingsTab === 'storage' && (
            <div className="settings-panel storage-panel">
              <div className="setting-row">
                <span className="setting-icon"><HardDrive size={18} /></span>
                <div aria-live="polite"><strong>Device storage</strong>
                  <p>{storageStatus === 'failed' ? 'Storage check failed. Refresh to try again.'
                    : storageStatus === 'loading' ? 'Checking game folders…'
                    : 'Sizes cover installed game folders. Select a game to manage it.'}</p>
                </div>
                <button className="quiet-action storage-refresh" data-controller-focus data-pad-up=".settings-tab.active"
                  aria-disabled={storageBusy || storageStatus === 'loading'} onClick={() => !storageBusy && storageStatus !== 'loading' && refreshStorage(n => n + 1)}>
                  <RefreshCw size={15} /> Refresh</button>
              </div>
              {storageNotice && <p role="status">{storageNotice}</p>}
              {storage && storageStatus !== 'failed' && <>
                {storage.drives.map(d => (
                  <div className="storage-drive" key={d.mount}>
                    <strong>{d.mount === storage.primary ? 'Home drive' : d.mount}</strong>
                    <span>{formatBytes(d.available)} available</span>
                    <meter min={0} max={d.total || 1} value={d.used} aria-label={`Used space on ${d.mount}`} />
                    <small>{formatBytes(d.used)} used of {formatBytes(d.total)} · Available space excludes system reserves</small>
                  </div>
                ))}
                <h3>Install locations</h3>
                <div className="setting-row">
                  <span className="setting-icon"><Download size={18} /></span>
                  <div><strong>Default install library</strong><p>New Epic and GOG games only. Select to cycle through available locations.</p></div>
                  <button className="quiet-action library-default" data-controller-focus aria-disabled={storageBusy}
                    onClick={() => storageAction(async () => {
                      const next = (storage.locations.findIndex(l => l.id === storage.defaultId) + 1) % storage.locations.length
                      const settings = await window.launcher.setDefaultLibrary(storage.locations[next].id)
                      setStorage(old => old && { ...old, ...settings })
                      return 'Default saved. Existing games stay in place.'
                    })}>{storage.locations.find(l => l.id === storage.defaultId)?.label ?? 'Drive offline'} <ChevronRight size={15} /></button>
                </div>
                {(['steam', 'ea'] as const).map(store => {
                  const isSteam = store === 'steam'
                  const candidates = storage.locations.filter(l => l.id.startsWith('/') &&
                    !storage.steamLocations.some(v => v.id.startsWith('steam:' + l.id + '/')))
                  const options = isSteam ? [{ id: 'auto', label: 'Steam preference' }, ...storage.steamLocations,
                    ...candidates.map(l => ({ id: 'add:' + l.id, label: 'Add ' + l.label }))] : storage.locations
                  const saved = isSteam ? storage.steamDefault : storage.eaDefault
                  const pending = libraryChoice?.store === store
                  const chosen = pending ? libraryChoice.id : saved
                  return <div key={store}>
                    <div className="setting-row">
                      <span className="setting-icon"><HardDrive size={18} /></span>
                      <div><strong>{storeLabel(store)} install location</strong>
                        <p>{isSteam ? 'Select a library or add a mounted drive for new installs.'
                          : 'Experimental. Exit EA first. Redirects the EA Games folder for new downloads. Keep the drive connected.'}</p>
                      </div>
                      <button className="quiet-action library-default" data-store-library={store} data-controller-focus
                        onClick={() => {
                          if (storageBusy) return
                          const next = options[(options.findIndex(l => l.id === chosen) + 1) % options.length]
                          setLibraryChoice(next.id === saved ? null : { store, id: next.id })
                        }}>{options.find(l => l.id === chosen)?.label ?? 'Drive offline'} <ChevronRight size={15}/></button>
                    </div>
                    {pending && <div className="storage-confirm">
                      <strong>Use {options.find(l => l.id === chosen)?.label} for {storeLabel(store)}? Existing games stay on their drives.</strong>
                      <button className="quiet-action" data-controller-focus onClick={() => !storageBusy && setLibraryChoice(null)}>Cancel</button>
                      <button className="quiet-action" data-controller-focus onClick={() => storageAction(async () => {
                        try {
                          const settings = await window.launcher.setStoreLibrary(store, chosen)
                          setStorage(old => old && { ...old, ...settings })
                          setLibraryChoice(null)
                          refreshStorage(n => n + 1)
                          return `${storeLabel(store)} location saved.`
                        } catch { return isSteam ? 'Steam could not confirm the library. Finish downloads, refresh or add the drive in Steam Storage.'
                          : 'Close games and the EA app, finish downloads and check the drive before retrying.' }
                      })}>Save location</button>
                    </div>}
                  </div>
                })}
                <div className="setting-row">
                  <span className="setting-icon"><ExternalLink size={18} /></span>
                  <div><strong>Store tools</strong><p>Add a Steam library or check downloads in the client.</p></div>
                  {(['Steam', 'EA'] as const).map(store => <button key={store} className="quiet-action" data-controller-focus
                    onClick={() => storageAction(async () => {
                      const result = await (store === 'Steam' ? window.launcher.openSteamSettings() : window.launcher.openEaApp())
                      return result.success ? '' : `Couldn’t open ${store}.`
                    })}>Open {store}</button>)}
                </div>
                <h3>Installed games ({storage.games.length})</h3>
                {storage.games.map(game => {
                  const targets = (game.store === 'steam' ? storage.steamLocations : storage.locations).filter(l => l.id !== game.libraryId)
                  const target = moveChoice?.sourceId === game.sourceId && targets.find(l => l.id === moveChoice.target)
                  return <div key={game.sourceId}>
                  <div className="storage-line">
                  <button key={game.sourceId} className="storage-game" data-controller-focus
                    data-origin={`storage-${game.sourceId}`}
                    onClick={() => openGame(game.id, game.sourceId)}>
                    <strong>{game.title}</strong>
                    <span>{storeLabel(game.store)}{storage.drives.length > 1 && game.mount && ` · ${game.mount}`}</span>
                    <b>{game.bytes === null ? 'Size unavailable' : formatBytes(game.bytes)}</b>
                    <ChevronRight size={16} />
                  </button>
                  {game.needsVerification && <button className="quiet-action storage-verify" data-controller-focus
                    aria-disabled={storageBusy} aria-label={`Verify files for ${game.title} in Steam`}
                    onClick={() => storageAction(async () => {
                      const result = await window.launcher.verifySteamFiles(game.sourceId)
                      refreshStorage(n => n + 1)
                      return result.success ? 'Verification requested. Refresh Storage after Steam finishes.' : result.error || 'Could not start verification.'
                    })}>Verify files</button>}
                  {!game.needsVerification && game.libraryId && targets.length > 0 && <button className="quiet-action storage-move" data-controller-focus
                    aria-label={`Move ${game.title}`} aria-disabled={storageBusy}
                    onClick={() => {
                      if (storageBusy) return
                      setStorageNotice('')
                      setMoveChoice(target ? null : { sourceId: game.sourceId, target: targets[0].id })
                    }}>Move</button>}
                  </div>
                  {game.needsVerification && <p role="status">Steam reports missing or damaged files. Verification may replace modified files.</p>}
                  {target && !game.needsVerification && <div className="storage-confirm">
                    <strong>{storageBusy ? 'Moving and verifying' : 'Move'} {game.title} to {target.label}?</strong>
                    {game.store === 'steam' && <span>Keep Steam and FinalForm open. If Steam reports missing files, it will verify and repair the game. This can replace modified files.</span>}
                    {game.store === 'ea' && <span>Experimental. Exit EA before moving and keep both libraries connected.</span>}
                    {targets.length > 1 && <button className="quiet-action" data-controller-focus onClick={() => {
                      if (!storageBusy) setMoveChoice({ sourceId: game.sourceId, target: targets[(targets.indexOf(target)+1) % targets.length].id })
                    }}>Change destination</button>}
                    <button className="quiet-action" data-controller-focus onClick={() => { if (!storageBusy) setMoveChoice(null) }}>Cancel</button>
                    <button className="quiet-action" data-controller-focus aria-disabled={storageBusy}
                      onClick={() => storageAction(async () => {
                        const result = await window.launcher.moveGame(game.sourceId, target.id)
                        setMoveChoice(null)
                        refreshStorage(n => n + 1)
                        if (result.verified) return `Moved ${game.title} to ${target.label}. Steam verified the files.`
                        if (result.verificationPending) return `Moved ${game.title}. Steam has not confirmed verification. Check Steam downloads and refresh Storage.`
                        if (result.needsVerification) return `Moved ${game.title}. Steam requires a file check. Select Verify files.`
                        return result.success ? `Moved ${game.title} to ${target.label}.` : result.error || 'Move failed.'
                      })}>Confirm move</button>
                  </div>}
                  </div>
                })}
              </>}
            </div>
          )}
          {settingsTab === 'game' && (
            <div className="settings-panel">
              <div className="setting-row"><span className="setting-icon"><SlidersHorizontal size={18} /></span><div><strong>Default library order</strong><p>Choose how the library is organized.</p></div><div className="segmented-control"><button data-controller-focus data-pad-up=".all-games-heading button, [data-entry=search]" className={sortBy === 'recent' ? 'selected' : ''} onClick={() => setSortBy('recent')}>Recent</button><button data-controller-focus data-pad-up=".all-games-heading button, [data-entry=search]" className={sortBy === 'title' ? 'selected' : ''} onClick={() => setSortBy('title')}>Title</button></div></div>
              {window.launcher.platform === 'linux' && <Runners />}
            </div>
          )}
          {settingsTab === 'system' && (
            <div className="settings-panel">
              <div className="setting-row">
                <span className="setting-icon"><Play size={18} /></span>
                <div><strong>First-time setup</strong><p>Replay the startup animation and review your setup.</p></div>
                <button className="quiet-action replay-setup" data-controller-focus
                  onClick={() => setMenu('replay')}>Replay setup</button>
              </div>
              <div className="setting-row">
                <span className="setting-icon"><Gamepad2 size={18} /></span>
                <div><strong>In-game overlay</strong>
                  <p>Hold Create and press Options, or press Ctrl + Shift + F10. Pause your game first.</p></div>
                <button className="quiet-action" data-controller-focus onClick={() => void window.launcher.previewGameOverlay()}>Preview overlay</button>
              </div>
              <SoftwareUpdates />
              {idlePower.settings}
              {startup !== null && <div className="setting-row">
                <span className="setting-icon"><Power size={18} /></span>
                <div><strong>Start FinalForm at sign-in</strong>
                  <p>Open the console automatically when you sign in to Linux.</p></div>
                <button role="switch" aria-label="Start FinalForm at sign-in" aria-checked={startup}
                  className={startup ? 'toggle-switch on' : 'toggle-switch'} data-controller-focus
                  aria-disabled={savingStartup} onClick={async () => {
                    if (savingStartup) return
                    setSavingStartup(true)
                    try { setStartup(await window.launcher.startup(!startup)) }
                    catch { setHubIssue({ message: 'Couldn’t save startup preferences. Check Linux startup applications.' }) }
                    finally { setSavingStartup(false) }
                  }}><span /></button>
              </div>}
              <div className="setting-row">
                <span className="setting-icon"><SlidersHorizontal size={18} /></span>
                <div><strong>Audio and display</strong><p>Manage speakers, microphone, resolution and refresh rate.</p></div>
                <button className="quiet-action" data-controller-focus onClick={() => showMenu('audio')}>Audio</button>
                <button className="quiet-action" data-controller-focus onClick={() => showMenu('display')}>Display</button>
              </div>
              <div className="setting-row">
                <span className="setting-icon"><Network size={18} /></span>
                <div><strong>Wireless connections</strong><p>Join a network or pair a controller, headset or accessory.</p></div>
                <button className="quiet-action" data-controller-focus onClick={() => showMenu('wifi')}>Wi-Fi</button>
                <button className="quiet-action" data-controller-focus onClick={() => showMenu('bluetooth')}>Bluetooth</button>
              </div>
              <div className="setting-row tailscale-setting-row">
                <span className="setting-icon"><Network size={18} /></span>
                <div>
                  <strong>Tailscale VPN</strong>
                  <p>{tailscaleStatus.installMessage || (tailscaleStatus.connected
                    ? `Connected${tailscaleStatus.tailnet ? ` to ${tailscaleStatus.tailnet}` : ''}${tailscaleStatus.deviceName ? ` · ${tailscaleStatus.deviceName}` : ''}`
                    : tailscaleStatus.message)}</p>
                </div>
                <span className={`service-status ${tailscaleStatus.connected ? 'connected' : ''}`}><i />{tailscaleStatus.installing ? 'Installing' : tailscaleStatus.backendState === 'Checking' ? 'Checking' : tailscaleStatus.connected ? 'Connected' : tailscaleStatus.installed ? 'Disconnected' : 'Not installed'}</span>
                <button
                  className="quiet-action"
                  data-controller-focus
                  disabled={tailscaleBusy || tailscaleStatus.installing || tailscaleStatus.backendState === 'Checking'}
                  onClick={async () => {
                    setTailscaleBusy(true)
                    try {
                      if (!tailscaleStatus.installed) {
                        setTailscaleStatus((current) => ({
                          ...current,
                          installing: true,
                          installMessage: 'Starting Tailscale installation…',
                        }))
                        setTailscaleStatus(await window.launcher.installTailscale())
                      } else {
                        const status = tailscaleStatus.connected
                          ? await window.launcher.disconnectTailscale()
                          : await window.launcher.connectTailscale()
                        setTailscaleStatus(status)
                      }
                    } catch (error) {
                      setTailscaleStatus((current) => ({
                        ...current,
                        message: error instanceof Error ? error.message : 'Tailscale action failed.',
                      }))
                    } finally {
                      setTailscaleBusy(false)
                    }
                  }}
                >{tailscaleStatus.installing ? 'Installing…' : tailscaleBusy ? 'Working…' : !tailscaleStatus.installed ? 'Install Tailscale' : tailscaleStatus.connected ? 'Disconnect' : 'Connect tailnet'}</button>
              </div>
              <div className="setting-row"><span className="setting-icon"><HardDrive size={18} /></span><div><strong>Platform</strong><p>FinalForm desktop runtime</p></div><span className="setting-value">{window.launcher.platform}</span></div>
              <div className="setting-row"><span className="setting-icon"><ShieldCheck size={18} /></span><div><strong>FinalForm version</strong><p>Launcher shell and local library database.</p></div><span className="setting-value">{window.launcher.version}</span></div>
            </div>
          )}
        </section>
      </div>
    )
  }

  function renderTasks(title: string, tasks: typeof downloadTasks) {
    if (!tasks.length) return null
    return (
      <section className="download-task-list" aria-label={title}>
        <div className="section-heading"><h2>{title}</h2><span>{tasks.length} tasks</span></div>
        {tasks.map((task) => {
          const active = isActiveDownload(task)
          const failed = task.state === 'failed'
          const cancelled = task.state === 'cancelled'
          const failure = failed ? recoveryFor(task.error, 'install') : null

          const busy = pendingTasks.includes(task.game_id) || startingInstalls.includes(task.game_id)
          return (
            <article className={`download-task ${failed ? 'failed' : ''} ${cancelled ? 'cancelled' : ''}`} key={task.source_id}>
              {downloadArt(task.game_id, task.cover_image)}
              <div className="download-task-main">
                <div className="download-task-title-row">
                  <strong>{task.title}</strong>
                  <span className={`download-state ${failed ? 'failed' : cancelled ? 'cancelled' : active ? 'active' : 'complete'}`}>
                    {failed ? 'Failed' : cancelled ? 'Cancelled' : task.unavailable ? 'Rechecking' : active ? 'In progress' : 'Installed'}
                  </span>
                </div>
                {active ? <InstallProgress task={task} /> : (
                  <>
                    <span>{storeLabel(task.store)}</span>
                    {failure && <small className="download-error-detail">{failure.message}</small>}
                  </>
                )}
              </div>
              <div className="download-task-actions">
                {active && (task.store === 'epic' || task.store === 'gog') && (
                  <button className="download-action danger" data-controller-focus disabled={busy} onClick={() => updateTask(task, 'cancel')}>Cancel</button>
                )}
                {active && task.external && (
                  <button className="download-action subtle" data-controller-focus disabled={busy} onClick={() => updateTask(task, 'dismiss')}>Stop tracking</button>
                )}
                {active && task.store === 'steam' && !task.external && (
                  <span className="steam-cancel-note">Cancel in Steam</span>
                )}
                {failure?.services && <button className="download-action" data-controller-focus onClick={openServices}>Services</button>}
                {(failed || cancelled) && (
                  <>
                    <button className="download-action" data-controller-focus disabled={busy} onClick={() => handleInstall(task.game_id, task.source_id)}>Retry</button>
                    <button className="download-action subtle" data-controller-focus disabled={busy} onClick={() => updateTask(task, 'dismiss')}>Dismiss</button>
                  </>
                )}
              </div>
            </article>
          )
        })}
      </section>
    )
  }

  const hubClassName = compactMode ? 'hub-layout compact-mode' : 'hub-layout'
  return (
    <div className={hubClassName}>
      <div className={'hub-stage orbit-' + activeView}>
        {renderTopbar()}
        <main className="hub-page" key={activeView}>
          {activeView === 'home' && (spotlight ? <>
            <Backdrop key={spotlight.id} game={spotlight} />
            <section className="orbit-hero">
              <div className="orbit-eyebrow">{spotlight.stores.split(',').filter(Boolean).map(storeLabel).join('  ·  ')}</div>
              <h1>{spotlight.title}</h1>
              <p>{ratings[ratingFor(spotlight)].label} · {spotlight.installed ? 'Installed' : 'In your library'}
                {spotlight.last_played_at && '  ·  Last played ' + formatLastPlayed(spotlight.last_played_at)}</p>
              <div className="featured-actions">
                <button className="primary-action" data-origin="hero-action" data-controller-focus
                  data-pad-up=".hub-nav-item.active" data-pad-down=".game-rail [data-preview=true]"
                  onClick={() => openGame(spotlight.id, undefined, !!spotlight.installed)}>
                  {spotlight.installed ? '▶  Play' : 'View game'}
                </button>
                <button className="orbit-info" data-origin="hero-info" data-controller-focus
                  data-pad-up=".hub-nav-item.active" data-pad-down=".game-rail [data-preview=true]"
                  onClick={() => openGame(spotlight.id)}>Details</button>
              </div>
            </section>
            {renderGameRail('Jump back in', continueGames)}
          </> : renderFeaturedGame())}

          {activeView === 'library' && renderLibraryGrid()}

          {activeView === 'store' && (
            <>
              <Discovery manage={()=>navigateTo('account')} library={games}/>
              <h2 className="destination-heading">Browse stores</h2>
              <div className="store-tiles">
                {(['steam', 'epic', 'gog', 'ea'] as const).map(store => (
                  <button className={'destination-tile ' + store} key={store} data-controller-focus
                    aria-label={'Browse ' + storeLabel(store)}
                    onClick={async () => {
                      try {
                        if (store === 'ea') {
                          const result = await window.launcher.openEaApp().catch(() => null)
                          if (result?.success) return
                        }
                        await window.launcher.browseStore(store)
                      } catch {
                        setHubIssue({ message: 'Couldn’t open ' + storeLabel(store) + '. Check your connection and try again.' })
                      }
                    }}>
                    <PlatformLogo store={store} />{storeLabel(store)}
                  </button>
                ))}
              </div>
              <p>Steam and EA open their desktop clients when available. Epic and GOG may ask you to confirm your account.</p>
            </>
          )}

          {activeView === 'media' && renderMediaView()}

          {activeView === 'social' && renderSocialView()}

          {activeView === 'downloads' && (
            <>
              <h1 className="destination-title">Downloads</h1>
              <section className="downloads-summary">
                <div>

                  <h2>{downloadWarning ? 'Refreshing downloads…' : activeDownloads.length ? 'Downloads in progress' : installQueue.items.length ? 'Games queued' : downloadTasks.some(task => task.state === 'failed' || task.state === 'cancelled') ? 'Tasks need attention' : gameUpdates.length || steamworks ? 'Updates available' : checkingStores ? 'Checking for updates…' : updateWarning || incomplete ? 'Update check incomplete' : 'All caught up'}</h2>
                  <p>{downloadWarning ? 'Last known status shown. FinalForm will retry automatically.' : installQueue.items.length ? `${installQueue.items.length} waiting · ${installQueue.running ? 'Queue on' : 'Queue paused'}` : downloadTasks.length > 0 ? `${downloadTasks.length} current or recent task${downloadTasks.length === 1 ? '' : 's'}` : steamworks ? 'Select Update to request the Steamworks download.' : gameUpdates.length ? 'Select a game to see its details.' : checkingStores ? 'Checking installed games.' : incomplete || updateWarning ? 'Some games could not be checked.' : 'Your installed games are up to date.'}</p>
                </div>
                <span className="download-summary-icon"><ArrowDownToLine size={23} /></span>
              </section>

              {renderTasks('Transferring', activeDownloads)}
              {installQueue.items.length > 0 && <section className="install-queue" aria-label="Install queue">
                <div className="section-heading">
                  <h2>Install queue ({installQueue.items.length})</h2>
                  <button className="quiet-action queue-toggle" data-controller-focus
                    onClick={() => changeQueue(installQueue.running ? 'pause' : 'start')}>
                    {installQueue.running ? 'Pause queue' : 'Start queue'}
                  </button>
                </div>
                <p>{installQueue.running ? 'Starts one game at a time while FinalForm is focused. Pausing lets the current transfer finish.'
                  : 'Start the queue when ready. Games install in order using your current library settings.'}</p>
                {installQueue.items.map((item, index) => <div className="queue-entry" key={item.sourceId}>
                  <button className="patch-row" data-controller-focus data-origin={`queue-${item.sourceId}`} onClick={() => openGame(item.gameId)}>
                    {downloadArt(item.gameId)}
                    <strong>{index + 1}. {item.title}</strong>
                    <span>{storeLabel(item.store)}{item.store === 'ea' && ' · Finish in EA'}</span>
                    <ChevronRight size={16} />
                  </button>
                  {index > 0 && <button className="quiet-action" data-controller-focus onClick={() => changeQueue('first', item.sourceId)}>Move to front</button>}
                  <button className="quiet-action" data-controller-focus onClick={() => changeQueue('remove', item.sourceId)}>Remove</button>
                </div>)}
              </section>}
              <section className="game-updates" aria-label="Game updates">
                <div className="section-heading">
                  <h2>{steamworks ? 'Updates' : 'Game updates'} ({gameUpdates.length + Number(!!steamworks)})</h2>
                  <button className="quiet-action" data-controller-focus aria-disabled={checkingStores}
                    onClick={() => {
                      if (checkingStores) return
                      refreshUpdates(n => n + 1)
                      void checkStoreUpdates(true)
                    }}>
                    <RefreshCw size={15} className={checkingStores ? 'spinning' : ''} />
                    {checkingStores ? 'Checking…' : 'Check again'}
                  </button>
                </div>
                {autoGames && policy && !policy.allowed && <p role="status">Automatic updates wait until {policy.label.split(' ')[0]} console time. You can still update manually.</p>}
                {(updateWarning || incomplete) && !checkingStores && (gameUpdates.length > 0 || downloadTasks.length > 0) &&
                  <p role="status">Some games could not be checked. Results may be incomplete.</p>}
                {gameUpdates.map(update => {
                  const origin = update.store === 'steam' ? `patch-${update.appId}` : `store-patch-${update.sourceId}`
                  return (
                    <div className="patch-entry" key={origin}>
                      <button className="patch-row" data-controller-focus data-origin={origin}
                        onClick={() => openGame(update.id)}>
                        {downloadArt(update.id)}
                        <strong>{update.title}</strong>
                        <span>{storeLabel(update.store)} · {update.store === 'steam' && update.totalBytes > 0 &&
                          `${formatBytes(update.downloadedBytes)} of ${formatBytes(update.totalBytes)} · `}{update.state}
                          {update.state === 'Updating' && transferLabel(update) && <small className="patch-rate">{transferLabel(update)}</small>}
                        </span>
                        <ChevronRight size={16} />
                      </button>
                      {renderUpdateButton(update)}
                    </div>
                  )
                })}
                {steamworks && <div className="patch-entry">
                  <div className="patch-row steamworks-update">
                    <PlatformLogo store="steam" className="pill-logo" />
                    <strong>Steamworks Common Redistributables</strong>
                    <span>Steam component · {steamworks.state}
                      {steamworks.scheduledAt && ' · ' + new Date(steamworks.scheduledAt * 1000).toLocaleString()}
                    </span>
                  </div>
                  {renderUpdateButton({ store: 'steam', appId: '228980', id: null,
                    title: 'Steamworks Common Redistributables', state: steamworks.state })}
                </div>}
                {(steamUpdates.length > 0 || steamworks) && (
                  <button className="quiet-action" data-controller-focus onClick={openSteamDownloads}>Open Steam downloads <ExternalLink size={15} /></button>
                )}
              </section>

              {renderTasks('Recent', downloadTasks.filter(task => !isActiveDownload(task)))}
              <div className="section-heading"><h2><ArrowDownToLine size={18} /> Ready to install</h2><span>{readyToInstall.length}</span></div>
              <div className="hub-game-grid">{readyToInstall.slice(0, 18).map((game) => renderGameCard(game))}</div>
              {games.length === installedGames.length && <div className="empty-state"><CircleCheck size={25} /><h3>Everything is installed</h3><p>New installs will appear here.</p></div>}
            </>
          )}

          {activeView === 'account' && (
            <>
              <section className="account-dashboard">
                <h1 className="destination-title">Account</h1>
                {renderIdentity()}
                <button className="quiet-action" onClick={() => goSettings('account')}>Account settings <ChevronRight size={16} /></button>
              </section>
            </>
          )}

          {activeView === 'settings' && renderSettingsView()}

          {libraryUnavailable && !hubIssue && (
            <div className="hub-toast recovery-toast" role="alert">
              <TriangleAlert size={16} />Couldn’t read the game library.
              <button data-controller-focus onClick={refreshLibrary}>Retry</button>
            </div>
          )}
          {hubIssue && (
            <div className="hub-toast recovery-toast" role="alert">
              <TriangleAlert size={16} />{hubIssue.message}
              {hubIssue.services && !(activeView === 'settings' && settingsTab === 'services') && <button data-controller-focus onClick={openServices}>Services</button>}
              <button data-controller-focus aria-label="Dismiss error" onClick={() => setHubIssue(null)}>×</button>
            </div>
          )}
          {!hubIssue && !libraryUnavailable && libraryMessage && (
            <div className="hub-toast" role="status">
              <CircleCheck size={16} />{libraryMessage}
              <button data-controller-focus aria-label="Dismiss message" onClick={() => setLibraryMessage(null)}>×</button>
            </div>
          )}
        </main>
      </div>
    </div>
  )
}

export default App