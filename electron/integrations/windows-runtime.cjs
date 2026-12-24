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

// The Electron main process supplies the persisted choices. Standalone store
// tools can still resolve Automatic without opening a launcher database.
let manager
function useRunners(value) { manager = value }

function runner(store, override) {
  if (manager) return manager.resolve(store, override)
  return require('../services/runners.cjs').discover().defaults[store]
}

function getSteamRoot() {
  return runner('ea')?.steamRoot ?? path.join(os.homedir(), '.local', 'share', 'Steam')
}

function findProton() {
  const tool = runner('ea')
  return tool?.kind === 'proton' ? tool.file : null
}

function wineFor(store, override) {
  const tool = runner(store, override)
  if (tool?.kind !== 'wine') return null
  return store === 'epic' && !manager ? tool.wine64 || tool.file : tool.file
}

// Native GOG games bypass this path entirely.
function buildWindowsCommand(executable, args, compatDataPath, override) {
  const tool = runner('gog', override)
  if (!tool) return null
  if (tool.kind === 'proton') {
    return {
      command: tool.file,
      args: ['run', executable, ...args],
      env: {
        STEAM_COMPAT_DATA_PATH: compatDataPath,
        STEAM_COMPAT_CLIENT_INSTALL_PATH: tool.steamRoot,
      },
    }
  }
  return {
    command: tool.file,
    args: [executable, ...args],
    env: { WINEPREFIX: path.join(compatDataPath, 'pfx'), WINEDEBUG: process.env.WINEDEBUG || '-all' },
  }
}

module.exports = { buildWindowsCommand, findExecutable, findProton, getSteamRoot, wineFor, useRunners }
