const {
  spawn,
} = require('child_process')

function runSteam(...args) {
  const visible = args[0] === 'steam://open/downloads' ||
    args[0] === 'steam://store' || args[0].startsWith('steam://store/')
  try {
    const child = spawn(
      'steam',
      [
        ...(visible ? [] : ['-silent']),
        ...args,
      ],
      {
        detached: true,
        stdio: 'ignore',
      }
    )

    return new Promise(resolve => {
      child.once('error', error => resolve({
        success: false,
        error: error.code === 'ENOENT' ? 'Steam is unavailable. Check the Steam client installation.' : error.message,
      }))
      child.once('spawn', () => {
        child.unref()
        resolve({ success: true })
      })
    })
  } catch (error) {
    console.error(
      'Failed to start Steam:',
      error
    )

    return {
      success: false,
      error:
        error instanceof Error
          ? error.message
          : 'Unknown Steam error',
    }
  }
}

function moveSteamGame(appId, slot) {
  if (!/^[1-9]\d*$/.test(appId) || !/^\d+$/.test(slot)) throw Error('Invalid Steam move')
  return runSteam('+app_move', String(appId), String(slot))
}

async function installSteamGame(appId, slot) {
  if (slot !== undefined && !/^\d+$/.test(slot)) throw Error('Invalid Steam library')
  const id = String(appId)
  if (!/^[1-9][0-9]*$/.test(id) || Number(id) > 0xffffffff) {
    return { success: false, error: 'Invalid Steam AppID' }
  }

  // The install URI opens Steam's location and shortcut wizard even with
  // -silent. Queue directly and let the manifest confirm download progress.
  return {
    ...await runSteam('+app_install', id, ...(slot === undefined ? [] : [String(slot)])),
    appId,
  }
}

async function uninstallSteamGame(appId) {
  if (!appId) {
    return {
      success: false,
      error: 'Missing Steam AppID',
    }
  }

  const uninstallTarget =
    `steam://uninstall/${appId}`

  console.log(
    `Requesting Steam uninstall: ${uninstallTarget}`
  )

  return {
    ...await runSteam(uninstallTarget),
    uri: uninstallTarget,
    appId,
    uninstallTarget,
  }
}

module.exports = {
  addSteamLibrary: root => runSteam('+library_folder_add', root),
  verifySteamGame: id => {
    if (!/^[1-9]\d*$/.test(id)) throw Error('Invalid Steam game')
    return runSteam('steam://validate/' + id)
  },
  moveSteamGame,
  openStore: id => {
    if (id === undefined) return runSteam('steam://store')
    if (!Number.isSafeInteger(id) || id <= 0 || id > 0xffffffff) throw Error('Invalid Steam ID')
    return runSteam('steam://store/' + id)
  },
  openSteamSettings: () => runSteam('steam://open/settings'),
  openSteamDownloads: () => runSteam('steam://open/downloads'),
  installSteamGame,
  uninstallSteamGame,
}