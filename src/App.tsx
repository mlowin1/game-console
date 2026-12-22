import ControllerKeyboard from './ControllerKeyboard'
import { controlsIn, focusControl, moveFocus } from './navigation'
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
  ChevronDown,
  ChevronRight,
  CircleCheck,
  Clock3,
  Download,
  ExternalLink,
  Film,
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
import logoMark from './assets/finalform-icon.png'
import './App.css'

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

function InstallProgress({ task }: { task: DownloadTask }) {
  const { progress, downloadedBytes, totalBytes } = task
  const amount = totalBytes > 0 ? `${formatBytes(downloadedBytes)} / ${formatBytes(totalBytes)}`
    : downloadedBytes > 0 ? formatBytes(downloadedBytes) : null
  const label = `${storeLabel(task.store)} · ${task.phase}`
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
      {amount && <small>{amount}</small>}
    </div>
  )
}

function preferredStoreName(game: GameDetails | null) {
  const ownedSources =
    game?.sources.filter((source) => source.owned) ?? []
  const source =
    ownedSources.find((item) => item.install_state === 'installed') ??
    ownedSources.find((item) => item.store === 'steam') ??
    ownedSources[0]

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

  const [profileName, setProfileName] =
    useState(() =>
      window.localStorage.getItem('game-console-profile') || 'Player'
    )

  const [compactMode, setCompactMode] =
    useState(() =>
      window.localStorage.getItem('game-console-compact') === 'true'
    )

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
    window.localStorage.setItem('game-console-profile', profileName)
  }, [profileName])

  useEffect(() => {
    window.localStorage.setItem('game-console-compact', String(compactMode))
    document.body.classList.toggle('compact-mode', compactMode)
  }, [compactMode])

  function navigateTo(view: HubView) {
    if (activeView !== view) history.current = [...history.current.slice(-19), activeView]
    requestId.current++
    setLoadingDetails(false)
    returnControl.current = null
    pendingFocus.current = activeView !== view || selectedGame ? '.hub-nav-item.active' : null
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
        const snapshot = await window.launcher.getDownloadTasks()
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

  const [installSizeBytes, setInstallSizeBytes] =
    useState<number | null>(null)

  useEffect(() => {
    let cancelled = false
    const gameId = selectedGame?.id
    const installed = selectedGame?.sources.some(
      (source) => source.install_state === 'installed'
    )

    if (gameId === undefined || !installed) {
      Promise.resolve().then(() => {
        if (!cancelled) setInstallSizeBytes(null)
      })
      return () => { cancelled = true }
    }

    window.launcher.getGameInstallStatus(gameId)
      .then((status) => {
        if (!cancelled) {
          setInstallSizeBytes(status.sizeOnDisk && status.sizeOnDisk > 0 ? status.sizeOnDisk : null)
        }
      })
      .catch(() => {
        if (!cancelled) setInstallSizeBytes(null)
      })

    return () => { cancelled = true }
  }, [selectedGame])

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
              setIssue({ gameId: selectedGame!.id, ...recoveryFor(null, 'launch') })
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
        focusControl(controls[opened ? 0 : Math.min(lastPosition.current, controls.length - 1)])
      }
      return
    }
    if (changed && !selectedGame) document.querySelector('.hub-page')?.scrollTo(0, 0)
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
        document.querySelector<HTMLElement>('.hub-nav-item.active'))
    } else {
      const controls = controlsIn(document)
      focusControl(controls[Math.min(lastPosition.current, controls.length - 1)])
    }
  })

  function closeKeyboard(value?: string) {
    setKeyboard(null)
    if (keyboard === 'profile') {
      if (value !== undefined) setProfileName(value)
      pendingFocus.current = '[data-entry="profile"]'
    } else if (value !== undefined) {
      setLibrarySearch(value)
      setLibraryFilter('all')
      navigateTo('library')
      pendingFocus.current = '.library-all-section .hub-game-card, .library-all-section .empty-state button'
    } else pendingFocus.current = '[data-entry="search"]'
  }

  const handleController = useEffectEvent((command: ControllerCommand) => {
    const dialog = document.querySelector('[role="dialog"]')
    if (command === 'back') {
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
        pendingFocus.current = '.hub-nav-item.active'
        if (!prior && activeView === 'home') {
          pendingFocus.current = null
          focusControl(document.querySelector('.hub-nav-item.active'))
        }
      }
      return
    }
    if (command === 'menu') {
      if (!dialog) {
        setSettingsTab('account')
        navigateTo('settings')
        pendingFocus.current = '.settings-tab.active'
      }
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
        requestId.current++
        setLoadingDetails(false)
        setKeyboard(control.dataset.entry === 'profile' ? 'profile' : 'search')
      } else control.click()
      return
    }
    moveFocus(controls, command)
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
        ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right',
        Escape: 'back', Backspace: 'back',
      }
      if (!map[event.key]) return
      event.preventDefault()
      if (input) focusControl(document.querySelector('.hub-nav-item.active'))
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
    gameId: number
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
        setSelectedGame(game)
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
    if (startingInstalls.includes(gameId)) return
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
    const source = game?.sources.find(item => item.install_state === 'installed')
    setShowUninstallConfirm(false)
    if (!game || !source || uninstallingGameId !== null) return
    setIssue(null)
    setUninstallingGameId(game.id)
    setActionState('uninstalling')
    try {
      const result = await window.launcher.uninstallGame(game.id, source.source_id)
      if (!result.success) throw new Error(result.error)
      await waitForRemoval(() => window.launcher.checkRemoval(game.id, source.source_id))
      const [details, library] = await Promise.all([
        window.launcher.getGameDetails(game.id),
        window.launcher.getGames(),
      ])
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
    gameId: number
  ) {
    if (launchInFlight.current || runtimeStatus !== 'stopped') return
    launchInFlight.current = true
    pendingSession.current = null
    setIssue(null)
    setRuntimeStatus('launching')
    setActionState('launching')
    try {
      const result = await window.launcher.launchGame(gameId)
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
  async function openArtworkPicker() {
    const game =
      selectedGameRef.current

    if (!game) {
      return
    }

    const id = ++artworkRequest.current
    setArtworkLoading(true)
    setArtworkPickerOpen(true)
    try {
      const result: ArtworkResult = await window.launcher.getArtworkOptions(game.id)
      if (id === artworkRequest.current) setArtworkOptions(result.artwork ?? [])
    } catch {
      if (id === artworkRequest.current) setArtworkOptions([])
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
  const lastPlayedGame = lastPlayedGames[0] ?? null
  const featuredGame =
    [...games].sort((left, right) =>
      Number(Boolean(right.hero_image)) - Number(Boolean(left.hero_image))
    )[0] ?? null
  const continueGames = lastPlayedGames.length > 0
    ? lastPlayedGames.slice(0, 10)
    : installedGames.length > 0
      ? installedGames.slice(0, 10)
      : games.slice(0, 10)
  const filteredGames = games
    .filter((game) => {
      if (libraryFilter === 'installed' && !game.installed) return false
      if (libraryFilter === 'not-installed' && game.installed) return false
      if (libraryFilter === 'steam' && !hasStore(game, 'steam')) return false
      if (libraryFilter === 'epic' && !hasStore(game, 'epic')) return false
      if (libraryFilter === 'ea' && !hasStore(game, 'ea')) return false
      if (libraryFilter === 'gog' && !hasStore(game, 'gog')) return false
      return game.title.toLowerCase().includes(librarySearch.trim().toLowerCase())
    })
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
    { id: 'account' as const, label: 'Account', icon: UserRound },
    { id: 'settings' as const, label: 'Settings', icon: Settings },
  ]

  function renderSidebar() {
    const providers = [
      { store: 'steam', label: 'Steam', count: steamGames.length },
      { store: 'epic', label: 'Epic Games', count: epicGames.length },
      { store: 'ea', label: 'EA', count: eaGames.length },
      { store: 'gog', label: 'GOG', count: gogGames.length },
    ]

    return (
      <aside className="hub-sidebar">
        <button
          className="hub-brand"
          data-controller-focus
          onClick={() => navigateTo('home')}
          aria-label="FinalForm home"
        >
          <span className="hub-brand-mark"><img src={logoMark} alt="" /></span>
          <span>FinalForm</span>
        </button>

        <nav className="hub-nav" aria-label="Main navigation">
          {navigationItems.map((item) => {
            const Icon = item.icon
            return (
              <button
                key={item.id}
                className={activeView === item.id ? 'hub-nav-item active' : 'hub-nav-item'}
                data-controller-focus
                aria-current={activeView === item.id ? 'page' : undefined}
                onClick={() => navigateTo(item.id)}
              >
                <Icon size={18} />
                <span>{item.label}</span>
                {item.id === 'downloads' && activeDownloads.length > 0 && (
                  <span className="nav-live-dot" />
                )}
              </button>
            )
          })}
        </nav>

        <div className="hub-sidebar-divider" />
        <p className="sidebar-label">Connected libraries</p>
        <div className="provider-nav">
          {providers.map((provider) => (
            <button
              key={provider.store}
              className="provider-nav-item"
              data-controller-focus
              onClick={() => {
                setLibraryFilter(provider.store as LibraryFilter)
                navigateTo('library')
              }}
            >
              <span className={`provider-mark ${provider.store}`}>
                <PlatformLogo store={provider.store as StoreId} />
              </span>
              <span>{provider.label}</span>
              <span className="provider-count">{provider.count}</span>
            </button>
          ))}
        </div>

        <div className="hub-sidebar-spacer" />
        <div className="sidebar-controller-hint">
          <Gamepad2 size={16} />
          <span role="status">{controllerLabel}</span>
        </div>
      </aside>
    )
  }

  function renderTopbar() {
    const viewTitle = navigationItems.find((item) => item.id === activeView)?.label ?? 'Library'

    return (
      <>
        {keyboard && <ControllerKeyboard field={keyboard}
          initial={keyboard === 'search' ? librarySearch : profileName} onClose={closeKeyboard} />}
        <header className="hub-topbar">
          <div className="topbar-heading">
            <span className="topbar-kicker">FinalForm</span>
            <h1>{viewTitle}</h1>
          </div>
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
            <kbd>{controllerReady ? 'Select' : '/'}</kbd>
          </label>
          <div className="topbar-actions">
            <button
              className="icon-button"
              data-controller-focus
              title="Notifications"
              aria-label="Notifications"
              onClick={() => setLibraryMessage('You are all caught up.')}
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
            <button
              className="profile-button"
              data-controller-focus
              onClick={() => navigateTo('account')}
            >
              <span className="profile-avatar"><UserRound size={17} /></span>
              <span>{profileName || 'Player'}</span>
              <ChevronDown size={14} />
            </button>
          </div>
        </header>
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
    }
  }

  /*
   * GAME DETAILS
   */
  if (selectedGame) {
    const installedSource =
      selectedGame.sources.find(
        (source) =>
          source.install_state ===
          'installed'
      )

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
        {renderSidebar()}
        <div className="hub-stage">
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

        <div
          className="game-hero"
          style={
            selectedGame.hero_image
              ? {
                  backgroundImage:
                    `url("${selectedGame.hero_image}")`,
                }
              : undefined
          }
        >
          <div className="game-hero-overlay">
            <div className="game-hero-content">
              <div className="game-hero-cover">
                {selectedGame.cover_image
                  ? <img src={selectedGame.cover_image} alt={`${selectedGame.title} cover`} />
                  : <span className="art-placeholder">{selectedGame.title}</span>}
              </div>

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
                  {installedSource && <span className="platform-pill ready"><CircleCheck size={13} /> Installed</span>}
                </div>

                <p className="description">
                  {selectedGame.description ||
                    'No description available.'}
                </p>

                <dl className="game-stats">
                  <div><dt>Last played</dt><dd>{formatLastPlayed(selectedGame.last_played_at)}</dd></div>
                  <div><dt>Play time</dt><dd>{formatPlaytime(selectedGame.total_play_seconds)}</dd></div>
                  <div><dt>Launches</dt><dd>{selectedGame.session_count}</dd></div>
                </dl>
              </div>
            </div>
          </div>
        </div>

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
                handlePlay(
                  selectedGame.id
                )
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
                ? failedTask ? `Retry ${storeLabel(failedTask.store)} install` : 'Install'
                : runtimeStatus ===
                    'launching'
                  ? 'Launching...'
                  : runtimeStatus ===
                      'running'
                    ? '● Running'
                    : 'Play'}
          </button>

          {gameTasks.map(task => <InstallProgress key={task.source_id} task={task} />)}
          {isInstalling && downloadWarning && <p role="status">Checking download status again…</p>}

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
        </div>

        {isUninstalling && <p role="status">{installedSource?.store === 'ea'
          ? 'Finish uninstalling in the EA app.' : 'Checking for removal…'}</p>}
        {recovery && !isInstalling && !isUninstalling && (
          <div className="recovery-card" role="alert">
            <TriangleAlert size={18} /><span>{recovery.message}</span>
            {recovery.services && <button className="download-action" onClick={openServices}>Services</button>}
            {failedTask && <button className="download-action" onClick={() => navigateTo('downloads')}>Downloads</button>}
          </div>
        )}

        {selectedGame.compatibility?.verdict === 'blocked' && (
          <div className="compat-notice" role="note">
            <TriangleAlert size={20} />
            <div>
              <strong>May not run on Linux</strong>
              <p>{selectedGame.compatibility.reason}</p>
              <small>
                Community data from {selectedGame.compatibility.source === 'protondb' ? 'ProtonDB' : 'Are We Anti-Cheat Yet'}. You can still try to install it.
              </small>
            </div>
          </div>
        )}

        <div className="details-body">
          <section className="details-card about-card">
            <h2>About this game</h2>
            <p>{selectedGame.description || 'No description available.'}</p>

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
                {installSizeBytes !== null && (
                  <div>
                    <dt>Install size</dt>
                    <dd>{formatBytes(installSizeBytes)}</dd>
                  </div>
                )}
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
                    This will start the {preferredStoreName(selectedGame) === 'Legendary' ? 'Epic' : preferredStoreName(selectedGame)} installation for this game.
                    You can keep the launcher open and watch progress here.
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
                    Uninstall {selectedGame.title}?
                  </h2>
                  <p>
                    This will remove the game from this device.
                    You will still own it in your Steam library.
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
                  No alternate artwork
                  found.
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

  function renderGameCard(game: Game, compact = false, section = 'grid') {
    return (
      <button
        key={game.id}
        className={compact ? 'hub-game-card compact' : 'hub-game-card'}
        data-origin={`${section}-${game.id}`}
        data-controller-focus
        onClick={() => openGame(game.id)}
        aria-label={`Open ${game.title}`}
      >
        <span className="hub-game-art">
          {game.cover_image
            ? <img src={game.cover_image} alt={`${game.title} cover`} loading="lazy" />
            : <span className="art-placeholder">{game.title}</span>}
          <span className="game-platform-badges" aria-label={`Available on ${game.stores}`}>
            {game.stores.split(',').filter(Boolean).map((store) => (
              <span className={`game-platform-badge ${store}`} key={store} title={storeLabel(store)}>
                <PlatformLogo store={store as StoreId} />
              </span>
            ))}
          </span>
          {game.compat_verdict === 'blocked' && (
            <span
              className="game-compat-badge"
              title={game.compat_reason ?? 'May not run on Linux'}
              role="img"
              aria-label={`May not run on Linux. ${game.compat_reason ?? ''}`}
            >
              <TriangleAlert size={14} />
            </span>
          )}
          <span className={game.installed ? 'game-state installed' : 'game-state'}>
            {game.installed ? <CircleCheck size={14} /> : <ArrowDownToLine size={14} />}
          </span>
        </span>
        <span className="hub-game-title">{game.title}</span>
        <span className="hub-game-subtitle">
          {game.stores.split(',').filter(Boolean).map((store) => store === 'epic' ? 'Epic' : storeLabel(store)).join(' · ') || 'Library'}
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
            <button className="primary-action" data-origin="hero-action" data-controller-focus onClick={() => openGame(game.id)}>
              {game.installed ? <Play size={17} fill="currentColor" /> : <ArrowDownToLine size={17} />}
              {game.installed ? 'Play' : 'View game'}
            </button>
            {showStoreCallToAction && (
              <button className="quiet-action" data-controller-focus onClick={() => navigateTo('store')}>
                <Store size={17} /> Explore stores
              </button>
            )}
          </div>
        </div>
        <button
          className="featured-open" data-origin="hero-open"
          data-controller-focus
          onClick={() => openGame(game.id)}
          aria-label={`View ${game.title}`}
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
      { id: 'not-installed', label: 'Not installed', count: games.length - installedGames.length },
      { id: 'steam', label: 'Steam', count: steamGames.length },
      { id: 'epic', label: 'Epic Games', count: epicGames.length },
      { id: 'ea', label: 'EA', count: eaGames.length },
      { id: 'gog', label: 'GOG', count: gogGames.length },
    ]

    return (
      <div className="library-toolbar">
        <div className="filter-tabs" role="group" aria-label="Filter games">
          {filters.map((filter) => (
            <button
              key={filter.id}
              className={libraryFilter === filter.id ? 'filter-tab active' : 'filter-tab'}
              data-controller-focus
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
            <button className={sortBy === 'recent' ? 'sort-button active' : 'sort-button'} data-controller-focus aria-label="Sort by recently added" onClick={() => setSortBy('recent')}><Clock3 size={15} /></button>
            <button className={sortBy === 'title' ? 'sort-button active' : 'sort-button'} data-controller-focus aria-label="Sort by title" onClick={() => setSortBy('title')}><List size={15} /></button>
            <button className={sortBy === 'installed' ? 'sort-button active' : 'sort-button'} data-controller-focus aria-label="Sort installed games first" onClick={() => setSortBy('installed')}><CircleCheck size={15} /></button>
          </div>
        </div>
      </div>
    )
  }

  function renderLibraryGrid() {
    return (
      <section className="hub-section library-all-section">
        <div className="section-heading all-games-heading">
          <h2>All games <span className="section-total">{filteredGames.length}</span></h2>
          {librarySearch && <button className="text-action" data-controller-focus onClick={() => setLibrarySearch('')}>Clear search</button>}
        </div>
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
            <p>Try another filter or search term.</p>
            <button className="quiet-action" data-controller-focus onClick={() => { setLibraryFilter('all'); setLibrarySearch('') }}>Show all games</button>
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
      <article className="service-card" key={store}>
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

  function renderMediaView() {
    return (
      <>
        <section className="store-intro media-intro">
          <div>
            <span className="eyebrow"><Tv size={14} /> Media</span>
            <h2>Watch and listen</h2>
            <p>Open each service in its own fullscreen app window.</p>
          </div>
        </section>
        <section className="hub-section media-services-section">
          <div className="section-heading">
            <h2>Streaming services</h2>
            <span>Fullscreen apps</span>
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
        <section className="jellyfin-panel">
          <div className="jellyfin-heading">
            <span className="jellyfin-mark"><Film size={20} /></span>
            <div><h2>Jellyfin</h2><p>{jellyfinPlayerStatus?.installed ? 'Jellyfin Desktop installed' : 'Native desktop app'}</p></div>
          </div>
          <p className="jellyfin-description">Choose or connect to your server in Jellyfin Desktop.</p>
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
        {mediaMessage && <p className="media-message" role="status">{mediaMessage}</p>}
      </>
    )
  }

  function renderSocialView() {
    return (
      <>
        <section className="store-intro media-intro">
          <div>
            <span className="eyebrow"><UsersRound size={14} /> Social</span>
            <h2>Friends and voice</h2>
            <p>Use Discord’s desktop app for messages and voice while your games run.</p>
          </div>
        </section>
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
        {socialMessage && <p className="media-message" role="status">{socialMessage}</p>}
      </>
    )
  }

  function renderSettingsView() {
    const tabs: { id: SettingsTab; label: string; icon: typeof UserRound }[] = [
      { id: 'account', label: 'Account', icon: UserRound },
      { id: 'services', label: 'Connected services', icon: Link2 },
      { id: 'controller', label: 'Controller', icon: Gamepad2 },
      { id: 'interface', label: 'Interface', icon: Monitor },
      { id: 'downloads', label: 'Downloads', icon: Download },
      { id: 'game', label: 'Game settings', icon: SlidersHorizontal },
      { id: 'system', label: 'System', icon: HardDrive },
    ]
    const activeTab = tabs.find((tab) => tab.id === settingsTab) ?? tabs[0]
    const ActiveIcon = activeTab.icon

    return (
      <div className="settings-view">
        <div className="settings-tabs" role="tablist" aria-label="Settings sections">
          {tabs.map((tab) => {
            const Icon = tab.icon
            return (
              <button
                key={tab.id}
                role="tab"
                aria-selected={settingsTab === tab.id}
                className={settingsTab === tab.id ? 'settings-tab active' : 'settings-tab'}
                data-controller-focus
                onClick={() => setSettingsTab(tab.id)}
              ><Icon size={16} /><span>{tab.label}</span></button>
            )
          })}
        </div>
        <section className="settings-content">
          <div className="settings-title-row">
            <div><span className="eyebrow">Preferences</span><h2><ActiveIcon size={21} />{activeTab.label}</h2></div>
          </div>
          {settingsTab === 'account' && (
            <div className="settings-panel account-panel">
              <div className="profile-summary">
                <span className="large-avatar"><UserRound size={27} /></span>
                <div><h3>{profileName || 'Player'}</h3><p>Local FinalForm profile</p></div>
              </div>
              <label className="form-field"><span>Display name</span><input data-entry="profile" value={profileName} maxLength={32} onChange={(event) => setProfileName(event.target.value)} /></label>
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
                  <p>{controllerReady ? 'D-pad moves · Select opens or types · Back returns · Secondary cycles controls · Menu opens Settings.'
                    : controllerStatus === 'denied' ? 'Check joystick permissions for your Linux user. Retrying automatically.'
                    : controllerStatus === 'unsupported' ? 'No matching button layout. Connect a supported DualSense controller.'
                    : 'Connect a controller to resume navigation. FinalForm checks automatically.'}</p>
                </div>
                <span className={controllerReady ? 'enabled-pill' : 'setting-value'}>
                  {controllerReady && <CircleCheck size={14} />}{controllerLabel}
                </span>
              </div>
              <div className="setting-row"><span className="setting-icon"><Keyboard size={18} /></span><div><strong>Keyboard navigation</strong><p>Arrow keys move focus; Enter selects; Escape goes back.</p></div><span className="enabled-pill"><CircleCheck size={14} /> Enabled</span></div>
            </div>
          )}
          {settingsTab === 'interface' && (
            <div className="settings-panel">
              <div className="setting-row"><span className="setting-icon"><Grid2X2 size={18} /></span><div><strong>Compact library</strong><p>Reduce card spacing to show more games at once.</p></div><button className={compactMode ? 'toggle-switch on' : 'toggle-switch'} role="switch" aria-checked={compactMode} data-controller-focus onClick={() => setCompactMode(!compactMode)}><span /></button></div>
              <div className="setting-row"><span className="setting-icon"><Monitor size={18} /></span><div><strong>Display mode</strong><p>Designed for desktop and TV-sized displays.</p></div><span className="setting-value">Automatic</span></div>
            </div>
          )}
          {settingsTab === 'downloads' && (
            <div className="settings-panel">
              <div className="setting-row"><span className="setting-icon"><HardDrive size={18} /></span><div><strong>Install location</strong><p>Epic installs use Legendary’s configured game directory.</p></div><span className="setting-value">Provider managed</span></div>
              <div className="setting-row"><span className="setting-icon"><ArrowDownToLine size={18} /></span><div><strong>Active downloads</strong><p>{activeDownloads.length ? `${activeDownloads.length} active` : 'No active downloads.'}</p></div><button className="quiet-action" data-controller-focus onClick={() => navigateTo('downloads')}>View downloads <ChevronRight size={15} /></button></div>
            </div>
          )}
          {settingsTab === 'game' && (
            <div className="settings-panel">
              <div className="setting-row"><span className="setting-icon"><SlidersHorizontal size={18} /></span><div><strong>Default library order</strong><p>Choose how the library is organized.</p></div><div className="segmented-control"><button data-controller-focus className={sortBy === 'recent' ? 'selected' : ''} onClick={() => setSortBy('recent')}>Recent</button><button data-controller-focus className={sortBy === 'title' ? 'selected' : ''} onClick={() => setSortBy('title')}>Title</button></div></div>
            </div>
          )}
          {settingsTab === 'system' && (
            <div className="settings-panel">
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

  const hubClassName = compactMode ? 'hub-layout compact-mode' : 'hub-layout'
  return (
    <div className={hubClassName}>
      {renderSidebar()}
      <div className="hub-stage">
        {renderTopbar()}
        <main className="hub-page">
          {activeView === 'home' && (
            <>
              {renderFeaturedGame(
                true,
                lastPlayedGame ?? featuredGame,
                lastPlayedGame ? 'Continue playing' : 'From your library'
              )}
              {renderGameRail('Continue playing', continueGames)}
              {renderGameRail('Recently added', [...games].sort((left, right) => right.id - left.id).slice(0, 10), 'sparkles')}
            </>
          )}

          {activeView === 'library' && (
            <>
              {renderFeaturedGame()}
              {renderGameRail('Continue playing', continueGames)}
              {renderLibraryGrid()}
            </>
          )}

          {activeView === 'store' && (
            <>
              <section className="store-intro">
                <div><span className="eyebrow"><Store size={14} /> Storefront preview</span><h2>Discover across your libraries</h2><p>Browse the games linked to your connected stores.</p></div>
                <button className="quiet-action" data-controller-focus onClick={() => navigateTo('account')}>Manage stores <ChevronRight size={16} /></button>
              </section>
              {renderFeaturedGame()}
              <div className="store-provider-heading"><h2>From Steam</h2><span>{steamGames.length} titles</span></div>
              <div className="hub-game-grid">{steamGames.slice(0, 12).map((game) => renderGameCard(game))}</div>
              <div className="store-provider-heading"><h2>From Epic Games</h2><span>{epicGames.length} titles</span></div>
              <div className="hub-game-grid">{epicGames.slice(0, 12).map((game) => renderGameCard(game))}</div>
            </>
          )}

          {activeView === 'media' && renderMediaView()}

          {activeView === 'social' && renderSocialView()}

          {activeView === 'downloads' && (
            <>
              <section className="downloads-summary">
                <div>
                  <span className="eyebrow">Install manager</span>
                  <h2>{downloadWarning ? 'Refreshing downloads…' : activeDownloads.length ? 'Downloads in progress' : downloadTasks.some(task => task.state === 'failed' || task.state === 'cancelled') ? 'Tasks need attention' : 'All caught up'}</h2>
                  <p>{downloadWarning ? 'Last known status shown. FinalForm will retry automatically.' : downloadTasks.length > 0 ? `${downloadTasks.length} current or recent task${downloadTasks.length === 1 ? '' : 's'}` : 'New installs and their status will appear here.'}</p>
                </div>
                <span className="download-summary-icon"><ArrowDownToLine size={23} /></span>
              </section>

              {downloadTasks.length > 0 && (
                <section className="download-task-list" aria-label="Download tasks">
                  <div className="section-heading"><h2>Current and recent</h2><span>{downloadTasks.length} tasks</span></div>
                  {downloadTasks.map((task) => {
                    const active = isActiveDownload(task)
                    const failed = task.state === 'failed'
                    const cancelled = task.state === 'cancelled'
                    const failure = failed ? recoveryFor(task.error, 'install') : null

                    return (
                      <article className={`download-task ${failed ? 'failed' : ''} ${cancelled ? 'cancelled' : ''}`} key={task.source_id}>
                        <div className="download-task-art">
                          {task.cover_image && <img src={task.cover_image} alt="" />}
                        </div>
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
                            <button className="download-action danger" data-controller-focus onClick={() => updateTask(task, 'cancel')}>Cancel</button>
                          )}
                          {active && task.external && (
                            <button className="download-action subtle" data-controller-focus onClick={() => updateTask(task, 'dismiss')}>Stop tracking</button>
                          )}
                          {active && task.store === 'steam' && !task.external && (
                            <span className="steam-cancel-note">Cancel in Steam</span>
                          )}
                          {failure?.services && <button className="download-action" data-controller-focus onClick={openServices}>Services</button>}
                          {(failed || cancelled) && (
                            <>
                              <button className="download-action" data-controller-focus disabled={startingInstalls.includes(task.game_id)} onClick={() => handleInstall(task.game_id, task.source_id)}>Retry</button>
                              <button className="download-action subtle" data-controller-focus onClick={() => updateTask(task, 'dismiss')}>Dismiss</button>
                            </>
                          )}
                        </div>
                      </article>
                    )
                  })}
                </section>
              )}
              <div className="section-heading"><h2><ArrowDownToLine size={18} /> Ready to install</h2><span>{games.length - installedGames.length}</span></div>
              <div className="hub-game-grid">{games.filter((game) => !game.installed).slice(0, 18).map((game) => renderGameCard(game))}</div>
              {games.length === installedGames.length && <div className="empty-state"><CircleCheck size={25} /><h3>Everything is installed</h3><p>New installs will appear here.</p></div>}
            </>
          )}

          {activeView === 'account' && (
            <>
              <section className="account-hero"><span className="large-avatar"><UserRound size={29} /></span><div><span className="eyebrow">Local profile</span><h2>{profileName || 'Player'}</h2><p>{games.length} games across connected libraries</p></div><button className="quiet-action" data-controller-focus onClick={() => navigateTo('settings')}>Account settings <ChevronRight size={16} /></button></section>
              <div className="section-heading"><h2>Connected store fronts</h2><button className="text-action" data-controller-focus onClick={() => { setSettingsTab('services'); navigateTo('settings') }}>Manage</button></div>
              <div className="service-grid">{renderProviderCard('steam')}{renderProviderCard('epic')}{renderProviderCard('ea')}{renderProviderCard('gog')}</div>
              {renderMoreStores()}
              <div className="account-library-summary"><div><strong>{games.length}</strong><span>Imported games</span></div><div><strong>{installedGames.length}</strong><span>Installed here</span></div><div><strong>{steamGames.length + epicGames.length + eaGames.length + gogGames.length}</strong><span>Store listings</span></div></div>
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