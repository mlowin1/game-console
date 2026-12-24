const fs = require('fs')
const path = require('path')
const VDF = require('@node-steam/vdf')

function toNumber(value) {
  const number = Number(value ?? 0)

  return Number.isFinite(number)
    ? number
    : 0
}

function parseManifest(manifestPath) {
  const contents =
    fs.readFileSync(
      manifestPath,
      'utf8'
    )

  const parsed =
    VDF.parse(contents)

  const app =
    parsed.AppState

  if (!app) {
    throw new Error(
      `Invalid Steam manifest: ${manifestPath}`
    )
  }

  // Steam combines flags. A paused patch (518) still has an installed
  // build. A partial first download must never become playable.
  const flags = toNumber(app.StateFlags)
  const installedBuild = toNumber(app.buildid)
  const targetBuild = toNumber(app.TargetBuildID)
  const updatePending = (flags & 6) === 6 && !(flags & (32 | 128 | 2048)) &&
    installedBuild > 0 && targetBuild > 0 && targetBuild !== installedBuild
  return {
    // A transferred build can be present while Steam requests a repair.
    needsVerification: installedBuild > 0 && (flags & 4) !== 0 && (flags & (32 | 128)) !== 0,
    scheduledAt: toNumber(app.ScheduledAutoUpdate),
    targetBuild: String(targetBuild),
    updatePending,
    updatePaused: updatePending && Boolean(flags & 512),
    appId:
      String(app.appid),

    name:
      app.name,

    installDir:
      app.installdir,

    stateFlags:
      toNumber(
        app.StateFlags
      ),

    sizeOnDisk:
      toNumber(
        app.SizeOnDisk
      ),

    /*
     * Steam records these while an app
     * is downloading/updating.
     */
    bytesToDownload:
      toNumber(
        app.BytesToDownload
      ),

    bytesDownloaded:
      toNumber(
        app.BytesDownloaded
      ),

    bytesToStage:
      toNumber(
        app.BytesToStage
      ),

    bytesStaged:
      toNumber(
        app.BytesStaged
      ),

    updateResult:
      toNumber(
        app.UpdateResult
      ),

    lastUpdated:
      toNumber(
        app.LastUpdated
      ),

    manifestPath,
  }
}

function findManifests(
  steamAppsPath
) {
  if (
    !fs.existsSync(
      steamAppsPath
    )
  ) {
    return []
  }

  return fs
    .readdirSync(
      steamAppsPath
    )
    .filter((file) =>
      /^appmanifest_\d+\.acf$/.test(
        file
      )
    )
    .map((file) =>
      path.join(
        steamAppsPath,
        file
      )
    )
}

function parseLibraryFolders(
  libraryFoldersPath
) {
  if (
    !fs.existsSync(
      libraryFoldersPath
    )
  ) {
    return []
  }

  const contents =
    fs.readFileSync(
      libraryFoldersPath,
      'utf8'
    )

  const parsed =
    VDF.parse(contents)

  const folders =
    parsed.libraryfolders

  if (!folders) {
    return []
  }

  return Object.values(
    folders
  )
    .filter(
      (folder) =>
        folder &&
        typeof folder ===
          'object' &&
        folder.path
    )
    .map(
      (folder) =>
        folder.path
    )
}

module.exports = {
  parseManifest,
  findManifests,
  parseLibraryFolders,
}