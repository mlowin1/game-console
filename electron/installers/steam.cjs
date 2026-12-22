const {
  spawn,
} = require('child_process')

function runSteamUri(uri) {
  try {
    console.log(
      `Opening Steam URI: ${uri}`
    )

    const child = spawn(
      'steam',
      [
        '-silent',
        uri,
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
        resolve({ success: true, uri })
      })
    })
  } catch (error) {
    console.error(
      `Failed to open Steam URI ${uri}:`,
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

async function installSteamGame(appId) {
  if (!appId) {
    return {
      success: false,
      error: 'Missing Steam AppID',
    }
  }

  const installTarget =
    `steam://install/${appId}`

  console.log(
    `Requesting Steam install: ${installTarget}`
  )

  return {
    ...await runSteamUri(installTarget),
    appId,
    installTarget,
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
    ...await runSteamUri(uninstallTarget),
    appId,
    uninstallTarget,
  }
}

module.exports = {
  installSteamGame,
  uninstallSteamGame,
}