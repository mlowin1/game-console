const { appDisplay } = require('./app-display.cjs')
const { execFile, spawn } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const DISCORD_DOWNLOAD_URL = 'https://discord.com/api/downloads/distributions/app/installers/latest?channel=stable&platform=linux&arch=x64'
const DISCORD_PACKAGE_HOST = 'stable.dl2.discordapp.net'
const MAX_PACKAGE_BYTES = 100 * 1024 * 1024
let installPromise = null
let installMessage = null

function findExecutable(command, searchPath = process.env.PATH) {
  for (const directory of String(searchPath || '').split(path.delimiter)) {
    if (!directory) continue
    const candidate = path.join(directory, command)
    try {
      fs.accessSync(candidate, fs.constants.X_OK)
      return candidate
    } catch {}
  }
  return null
}

function execFileResult(execFileImpl, command, args, timeout = 15000) {
  return new Promise((resolve, reject) => {
    execFileImpl(command, args, { timeout, maxBuffer: 8 * 1024 * 1024 }, (error, stdout = '', stderr = '') => {
      if (error) {
        error.stdout = stdout
        error.stderr = stderr
        reject(error)
        return
      }
      resolve({ stdout, stderr })
    })
  })
}

function getDiscordStatus({ findExecutableImpl = findExecutable } = {}) {
  return {
    installed: Boolean(findExecutableImpl('discord')),
    installing: Boolean(installPromise),
    installMessage,
  }
}

async function performDiscordInstall({
  fetchImpl = globalThis.fetch,
  execFileImpl = execFile,
  findExecutableImpl = findExecutable,
  platform = process.platform,
  architecture = process.arch,
} = {}) {
  if (platform !== 'linux') throw new Error('Discord installation is currently supported on Linux.')
  if (architecture !== 'x64') throw new Error('The official Discord Linux package is currently available for x86_64.')
  if (findExecutableImpl('discord')) return { installed: true, alreadyInstalled: true }
  if (typeof fetchImpl !== 'function') throw new Error('This runtime cannot download Discord.')

  installMessage = 'Downloading Discord from its official site…'
  const response = await fetchImpl(DISCORD_DOWNLOAD_URL, {
    redirect: 'follow',
    signal: AbortSignal.timeout(60000),
  })
  const finalUrl = new URL(response.url || DISCORD_DOWNLOAD_URL)
  if (!response.ok) throw new Error(`Discord download failed (HTTP ${response.status}).`)
  if (
    finalUrl.protocol !== 'https:' ||
    finalUrl.hostname !== DISCORD_PACKAGE_HOST ||
    !/^\/distro\/app\/stable\/linux\/x64\/\d+\.\d+\.\d+\/Discord\.deb$/.test(finalUrl.pathname)
  ) {
    throw new Error('Discord redirected to an unexpected package location.')
  }
  const declaredLength = Number(response.headers?.get?.('content-length'))
  if (Number.isFinite(declaredLength) && declaredLength > MAX_PACKAGE_BYTES) {
    throw new Error('The Discord package download was too large.')
  }
  const packageBytes = Buffer.from(await response.arrayBuffer())
  if (
    packageBytes.length === 0 ||
    packageBytes.length > MAX_PACKAGE_BYTES ||
    packageBytes.toString('ascii', 0, 8) !== '!<arch>\n'
  ) {
    throw new Error('The downloaded Discord package was invalid.')
  }

  const temporaryDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'finalform-discord-'))
  const packagePath = path.join(temporaryDirectory, 'discord.deb')
  try {
    fs.writeFileSync(packagePath, packageBytes, { mode: 0o600 })
    installMessage = 'Verifying the Discord package…'
    const { stdout } = await execFileResult(execFileImpl, 'dpkg-deb', [
      '-f', packagePath, 'Package', 'Version', 'Architecture',
    ])
    const metadata = Object.fromEntries(stdout.trim().split(/\r?\n/).map((line) => {
      const separator = line.indexOf(':')
      return separator < 0 ? ['', ''] : [line.slice(0, separator), line.slice(separator + 1).trim()]
    }))
    if (
      metadata.Package !== 'discord' ||
      !/^\d+\.\d+\.\d+$/.test(metadata.Version || '') ||
      metadata.Architecture !== 'amd64'
    ) {
      throw new Error('The downloaded file was not an expected Discord Linux package.')
    }

    installMessage = 'Waiting for administrator authorization…'
    try {
      await execFileResult(execFileImpl, '/usr/bin/pkexec', [
        '/usr/bin/apt-get', 'install', '--yes', '--no-install-recommends', packagePath,
      ], 600000)
    } catch (error) {
      if (error.code === 126) throw new Error('Discord installation was cancelled before authorization.')
      throw new Error('Ubuntu could not install Discord. Check the system package manager and try again.')
    }
  } finally {
    fs.rmSync(temporaryDirectory, { recursive: true, force: true })
  }

  installMessage = 'Checking Discord installation…'
  if (!findExecutableImpl('discord')) {
    throw new Error('Discord installed, but its command is not available yet. Restart FinalForm and check again.')
  }
  return { installed: true, alreadyInstalled: false }
}

function installDiscord(options) {
  if (installPromise) return installPromise
  installPromise = performDiscordInstall(options).finally(() => {
    installPromise = null
    installMessage = null
  })
  return installPromise
}

function launchDiscord({ spawnProcess = spawn, findExecutableImpl = findExecutable } = {}) {
  const executable = findExecutableImpl('discord')
  if (!executable) throw new Error('Install Discord to connect with friends.')

  return new Promise((resolve, reject) => {
    let child
    try {
      child = spawnProcess(executable, appDisplay().electron, {
        env: appDisplay().env,
        detached: true,
        stdio: 'ignore',
      })
    } catch (error) {
      reject(error)
      return
    }
    let settled = false
    child.once('error', (error) => {
      if (settled) return
      settled = true
      reject(error)
    })
    child.once('spawn', () => {
      if (settled) return
      settled = true
      child.unref()
      resolve({ launched: true })
    })
  })
}

module.exports = {
  DISCORD_DOWNLOAD_URL,
  getDiscordStatus,
  installDiscord,
  launchDiscord,
}
