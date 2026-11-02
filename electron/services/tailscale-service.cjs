const { execFile } = require('node:child_process')
const { spawn } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const AUTH_URL_PATTERN = /https:\/\/login\.tailscale\.com\/[^\s"'<>]+/i
const INSTALLER_URL = 'https://tailscale.com/install.sh'
const MAX_INSTALLER_BYTES = 1024 * 1024

function createTailscaleService({
  execFileImpl = execFile,
  spawnProcess = spawn,
  fetchImpl = globalThis.fetch,
  openExternal = async () => {},
  platform = process.platform,
} = {}) {
  let installing = false
  let installMessage = null
  let installPromise = null

  function withInstallState(status) {
    return { ...status, installing, installMessage }
  }

  function run(args, timeout = 10000) {
    return new Promise((resolve, reject) => {
      execFileImpl('tailscale', args, {
        timeout,
        maxBuffer: 1024 * 1024,
        windowsHide: true,
      }, (error, stdout = '', stderr = '') => {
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

  function runPrivileged(args, timeout = 120000) {
    return new Promise((resolve, reject) => {
      execFileImpl('/usr/bin/pkexec', ['/usr/bin/tailscale', ...args], {
        timeout,
        maxBuffer: 1024 * 1024,
        windowsHide: true,
      }, (error, stdout = '', stderr = '') => {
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

  function parseStatus(stdout) {
    const data = JSON.parse(stdout)
    const self = data.Self ?? {}
    const connected = data.BackendState === 'Running' && self.Online === true
    return {
      installed: true,
      connected,
      backendState: data.BackendState ?? 'Unknown',
      tailnet: data.CurrentTailnet?.Name ?? null,
      deviceName: self.HostName ?? self.DNSName?.replace(/\.$/, '') ?? null,
      message: connected
        ? null
        : data.BackendState === 'NeedsLogin'
          ? 'Sign in to Tailscale to connect this device to your tailnet.'
          : 'Tailscale is installed but not connected.',
    }
  }

  async function getStatus() {
    if (platform !== 'linux') {
      return withInstallState({
        installed: false,
        connected: false,
        backendState: 'Unsupported',
        tailnet: null,
        deviceName: null,
        message: 'Tailscale controls are currently available on Linux.',
      })
    }

    try {
      const { stdout } = await run(['status', '--json'])
      return withInstallState(parseStatus(stdout))
    } catch (error) {
      if (error.code === 'ENOENT') {
        return withInstallState({
          installed: false,
          connected: false,
          backendState: 'Missing',
          tailnet: null,
          deviceName: null,
          message: 'Install Tailscale to connect this console to your tailnet.',
        })
      }

      let parsed
      try {
        parsed = parseStatus(error.stdout)
      } catch {}
      if (parsed) return withInstallState(parsed)

      return withInstallState({
        installed: true,
        connected: false,
        backendState: 'Unavailable',
        tailnet: null,
        deviceName: null,
        message: 'Tailscale is installed, but its service is not responding. Check that tailscaled is running and accessible.',
      })
    }
  }

  async function runInstaller(scriptPath) {
    return new Promise((resolve, reject) => {
      let child
      let output = ''
      try {
        child = spawnProcess('/usr/bin/pkexec', ['/bin/sh', scriptPath], {
          stdio: ['ignore', 'pipe', 'pipe'],
          windowsHide: true,
        })
      } catch (error) {
        reject(error)
        return
      }

      const capture = (chunk) => {
        output = `${output}${chunk}`.slice(-4000)
      }
      child.stdout?.on('data', capture)
      child.stderr?.on('data', capture)
      child.once('error', reject)
      child.once('close', (code, signal) => {
        if (code === 0) {
          resolve()
          return
        }

        const error = new Error(
          code === 126
            ? 'Installation was cancelled before authorization.'
            : output.trim() || `The installer exited with ${signal ? `signal ${signal}` : `code ${code}`}.`
        )
        error.code = code
        reject(error)
      })
    })
  }

  async function performInstall() {
    if (platform !== 'linux') throw new Error('Tailscale installation is currently supported on Linux.')
    if (typeof fetchImpl !== 'function') throw new Error('This runtime cannot download the Tailscale installer.')

    installMessage = 'Downloading the official Tailscale installer…'
    const response = await fetchImpl(INSTALLER_URL, {
      redirect: 'follow',
      signal: AbortSignal.timeout(30000),
    })
    const finalUrl = new URL(response.url || INSTALLER_URL)
    if (!response.ok) throw new Error(`Tailscale installer download failed (HTTP ${response.status}).`)
    if (finalUrl.protocol !== 'https:' || finalUrl.hostname !== 'tailscale.com') {
      throw new Error('The Tailscale installer redirected to an untrusted host.')
    }

    const declaredLength = Number(response.headers?.get?.('content-length'))
    if (Number.isFinite(declaredLength) && declaredLength > MAX_INSTALLER_BYTES) {
      throw new Error('The downloaded Tailscale installer was too large.')
    }

    let installerBytes
    if (response.body?.getReader) {
      const reader = response.body.getReader()
      const chunks = []
      let totalBytes = 0
      try {
        while (true) {
          const { done, value } = await reader.read()
          if (done) break
          totalBytes += value.byteLength
          if (totalBytes > MAX_INSTALLER_BYTES) {
            await reader.cancel()
            throw new Error('The downloaded Tailscale installer was too large.')
          }
          chunks.push(Buffer.from(value))
        }
      } finally {
        reader.releaseLock()
      }
      installerBytes = Buffer.concat(chunks, totalBytes)
    } else {
      installerBytes = Buffer.from(await response.arrayBuffer())
    }
    if (
      installerBytes.length === 0 ||
      installerBytes.length > MAX_INSTALLER_BYTES ||
      !installerBytes.toString('utf8', 0, 256).startsWith('#!')
    ) {
      throw new Error('The downloaded Tailscale installer was invalid.')
    }

    const installerDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'finalform-tailscale-'))
    const installerPath = path.join(installerDirectory, 'install.sh')
    try {
      fs.writeFileSync(installerPath, installerBytes, { mode: 0o600 })
      installMessage = 'Waiting for administrator approval…'
      await runInstaller(installerPath)
    } finally {
      fs.rmSync(installerDirectory, { recursive: true, force: true })
    }
  }

  async function install() {
    if (installPromise) return getStatus()

    installing = true
    installPromise = performInstall()
    try {
      await installPromise
      installMessage = 'Tailscale installed. Checking its service…'
    } catch (error) {
      installing = false
      installPromise = null
      installMessage = null
      return { ...(await getStatus()), message: error.message }
    }

    installing = false
    installPromise = null
    installMessage = null
    const status = await getStatus()
    if (!status.installed) {
      return { ...status, message: 'Tailscale installed, but its command is not available yet. Restart FinalForm and check again.' }
    }
    return status
  }

  function extractAuthUrl(output) {
    const match = AUTH_URL_PATTERN.exec(output)
    if (!match) return null
    return match[0].replace(/[),.;]+$/, '')
  }

  async function connect() {
    const current = await getStatus()
    if (!current.installed) return current
    if (current.connected) return current

    try {
      const { stdout, stderr } = await runPrivileged(['up'])
      const authUrl = extractAuthUrl(`${stdout}\n${stderr}`)
      if (authUrl) {
        await openExternal(authUrl)
        return {
          ...current,
          authUrl,
          message: 'Complete Tailscale sign-in in your browser. This console will update when connected.',
        }
      }
      return await getStatus()
    } catch (error) {
      const authUrl = extractAuthUrl(`${error.stdout ?? ''}\n${error.stderr ?? ''}\n${error.message}`)
      if (authUrl) {
        await openExternal(authUrl)
        return {
          ...current,
          authUrl,
          message: 'Complete Tailscale sign-in in your browser. This console will update when connected.',
        }
      }
      return {
        ...current,
        message: error.code === 'ETIMEDOUT'
          ? 'Tailscale did not respond in time. Check that tailscaled is running.'
          : `Could not connect to Tailscale: ${error.stderr?.trim() || error.message}`,
      }
    }
  }

  async function disconnect() {
    const current = await getStatus()
    if (!current.installed || !current.connected) return current

    try {
      await runPrivileged(['down'])
      return await getStatus()
    } catch (error) {
      return {
        ...current,
        message: `Could not disconnect from Tailscale: ${error.stderr?.trim() || error.message}`,
      }
    }
  }

  return { connect, disconnect, getStatus, install }
}

module.exports = { createTailscaleService }
