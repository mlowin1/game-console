const fs = require('fs')
const path = require('path')

const {
  parseManifest,
  parseLibraryFolders,
} = require(
  '../integrations/steam/parser.cjs'
)

const {
  findSteamRoot,
} = require(
  './steam-service.cjs'
)

function getSteamLibraryPaths() {
  const steamRoot =
    findSteamRoot()

  if (!steamRoot) {
    return []
  }

  const libraryFoldersPath =
    path.join(
      steamRoot,
      'steamapps',
      'libraryfolders.vdf'
    )

  const extraLibraries =
    parseLibraryFolders(
      libraryFoldersPath
    )

  return [
    ...new Set([
      steamRoot,
      ...extraLibraries,
    ]),
  ]
}

function findSteamManifest(
  appId
) {
  const libraries =
    getSteamLibraryPaths()

  for (
    const libraryPath
    of libraries
  ) {
    const manifestPath =
      path.join(
        libraryPath,
        'steamapps',
        `appmanifest_${appId}.acf`
      )

    if (
      fs.existsSync(
        manifestPath
      )
    ) {
      return {
        libraryPath,
        manifestPath,
      }
    }
  }

  return null
}

function getSteamInstallStatus(
  appId
) {
  const location =
    findSteamManifest(
      appId
    )

  if (!location) {
    return {
      state:
        'not_installed',

      appId:
        String(appId),

      progress:
        0,

      downloadedBytes:
        0,

      totalBytes:
        0,

      sizeOnDisk:
        0,
    }
  }

  const manifest =
    parseManifest(
      location.manifestPath
    )

  const totalBytes =
    manifest.bytesToDownload

  const downloadedBytes =
    manifest.bytesDownloaded

  let progress = 0

  if (totalBytes > 0) {
    progress =
      Math.min(
        100,
        Math.max(
          0,
          (
            downloadedBytes /
            totalBytes
          ) * 100
        )
      )
  }

  /*
   * A Steam app manifest can exist before
   * installation is complete.
   *
   * StateFlags 4 is Steam's common
   * fully-installed state.
   */
  const fullyInstalled =
    manifest.stateFlags === 4 || manifest.updatePending

  /*
   * If Steam has download work recorded
   * and the app isn't fully installed,
   * expose it as downloading.
   */
  const downloading =
    !fullyInstalled &&
    totalBytes > 0

  let state

  if (fullyInstalled) {
    state = 'installed'
    progress = 100
  } else if (downloading) {
    state = 'downloading'
  } else {
    state = 'installing'
  }

    const stagingProgress =
    manifest.bytesToStage > 0
        ? Math.min(
            100,
            Math.max(
            0,
            (
                manifest.bytesStaged /
                manifest.bytesToStage
            ) * 100
            )
        )
        : 0

    return {
    state,

    launchTarget: `steam://rungameid/${manifest.appId}`,
    installPath: manifest.installDir ? path.join(location.libraryPath, 'steamapps', 'common', manifest.installDir) : null,
    appId:
        manifest.appId,

    name:
        manifest.name,

    stateFlags:
        manifest.stateFlags,

    progress,

    downloadedBytes,

    totalBytes,

    stagingProgress,

    stagedBytes:
        manifest.bytesStaged,

    totalStageBytes:
        manifest.bytesToStage,

    sizeOnDisk:
        manifest.sizeOnDisk,

    libraryPath:
        location.libraryPath,

    manifestPath:
        location.manifestPath,
    }
}

// Steam manages this dependency outside the owned game catalog.
function steamworksUpdate(paths = getSteamLibraryPaths()) {
  for (const root of paths) {
    const file = path.join(root, 'steamapps', 'appmanifest_228980.acf')
    if (!fs.existsSync(file)) continue
    const app = parseManifest(file)
    const flags = app.stateFlags
    if (app.appId !== '228980' || (flags & 6) !== 6 || flags & (32 | 128 | 2048)) continue
    const active = Boolean(flags & (256 | 1024 | 0x700000))
    const scheduled = app.scheduledAt > 0 && app.scheduledAt < 1e11
    const state = flags & 512 ? 'Paused' : active ? 'Updating' : scheduled ? 'Scheduled' : 'Update pending'
    return { state, targetBuild: app.targetBuild, scheduledAt: state === 'Scheduled' ? app.scheduledAt : null }
  }
  return null
}

// Only report updates for owned copies with local manifests. Avoid
// re-reading libraryfolders.vdf for every game in a large account.
function getSteamUpdates() {
  const { getDatabase } = require('../database/db.cjs')
  const paths = getSteamLibraryPaths()
  const updates = []
  if (!paths.length) return { updates, unavailable: true }
  const sources = getDatabase().prepare(`
    SELECT g.id, g.title, s.store_game_id AS appId
    FROM games g JOIN game_sources s ON s.game_id = g.id
    JOIN installations i ON i.game_source_id = s.id
    WHERE s.store = 'steam' AND s.owned = 1 AND i.install_state = 'installed'
    ORDER BY g.title COLLATE NOCASE
  `).all()
  let unavailable = false
  for (const source of sources) {
    if (!/^\d+$/.test(source.appId)) continue
    const file = paths.map(root => path.join(root, 'steamapps', 'appmanifest_' + source.appId + '.acf'))
      .find(candidate => fs.existsSync(candidate))
    if (!file) { unavailable = true; continue }
    try {
      const app = parseManifest(file)
      if (app.appId !== source.appId) { unavailable = true; continue }
      if (!app.updatePending) continue
      updates.push({ ...source, targetBuild: app.targetBuild,
        active: !app.updatePaused && Boolean(app.stateFlags & (256 | 1024 | 0x700000)),
        paused: app.updatePaused,
        downloadedBytes: app.bytesDownloaded, totalBytes: app.bytesToDownload })
    } catch { unavailable = true }
  }
  let steamworks = null
  try { steamworks = steamworksUpdate(paths) } catch { unavailable = true }
  return { updates, unavailable, steamworks }
}

module.exports = {
  steamworksUpdate,
  getSteamUpdates,
  getSteamLibraryPaths,
  findSteamManifest,
  getSteamInstallStatus,
}