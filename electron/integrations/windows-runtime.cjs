const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

function findExecutable(command) {
  for (const directory of String(process.env.PATH || '').split(path.delimiter)) {
    if (!directory) continue
    const candidate = path.join(directory, command)
    try {
      fs.accessSync(candidate, fs.constants.X_OK)
      return candidate
    } catch {}
  }
  return null
}

function getSteamRoot() {
  return path.join(os.homedir(), '.local', 'share', 'Steam')
}

// Steam's Proton is preferred over stock Wine because it ships the extra
// components many Windows launchers and games need.
function findProton() {
  if (process.env.FINALFORM_EA_PROTON) return process.env.FINALFORM_EA_PROTON
  const roots = [
    path.join(getSteamRoot(), 'steamapps', 'common'),
    path.join(os.homedir(), '.steam', 'steam', 'steamapps', 'common'),
  ]
  for (const root of roots) {
    let names = []
    try { names = fs.readdirSync(root) } catch { continue }
    const name = names.find((entry) => entry === 'Proton - Experimental') ||
      names.filter((entry) => /^Proton /.test(entry)).sort().pop()
    if (name && fs.existsSync(path.join(root, name, 'proton'))) return path.join(root, name, 'proton')
  }
  return null
}

// Builds the command line for running a Windows executable with a dedicated prefix.
function buildWindowsCommand(executable, args, compatDataPath) {
  const proton = findProton()
  if (proton) {
    return {
      command: proton,
      args: ['run', executable, ...args],
      env: {
        STEAM_COMPAT_DATA_PATH: compatDataPath,
        STEAM_COMPAT_CLIENT_INSTALL_PATH: getSteamRoot(),
      },
    }
  }

  const wine = findExecutable('wine')
  if (wine) {
    return {
      command: wine,
      args: [executable, ...args],
      env: { WINEPREFIX: path.join(compatDataPath, 'pfx'), WINEDEBUG: process.env.WINEDEBUG || '-all' },
    }
  }

  return null
}

module.exports = {
  buildWindowsCommand,
  findExecutable,
  findProton,
  getSteamRoot,
}
