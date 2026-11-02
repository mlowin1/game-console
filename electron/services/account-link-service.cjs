const fs = require('node:fs')
const path = require('node:path')

const DEVICE_GRANT = 'urn:ietf:params:oauth:grant-type:device_code'
const CLIENT_ID = 'finalform-linux'
const SECURE_BACKENDS = new Set([
  'gnome_libsecret',
  'kwallet',
  'kwallet5',
  'kwallet6',
])

class AccountLinkService {
  constructor({
    safeStorage,
    tokenPath,
    accountUrl = process.env.FINALFORM_ACCOUNT_URL || 'http://localhost:3001',
    fetchImpl = globalThis.fetch,
    openExternal = async () => {},
    platform = process.platform,
    now = () => Date.now(),
  }) {
    if (!safeStorage || !tokenPath || typeof fetchImpl !== 'function') {
      throw new Error('Account linking is not configured.')
    }

    const parsedUrl = new URL(accountUrl)
    const localHosts = new Set(['localhost', '127.0.0.1', '[::1]'])
    if (
      !['http:', 'https:'].includes(parsedUrl.protocol) ||
      (parsedUrl.protocol !== 'https:' && !localHosts.has(parsedUrl.hostname)) ||
      parsedUrl.username ||
      parsedUrl.password
    ) {
      throw new Error('The account service URL must use HTTPS.')
    }

    this.safeStorage = safeStorage
    this.tokenPath = tokenPath
    this.apiOrigin = parsedUrl.origin
    this.fetchImpl = fetchImpl
    this.openExternal = openExternal
    this.platform = platform
    this.now = now
    this.pending = null
    this.accessToken = null
    this.accessExpiresAt = 0
    this.linkedUser = null
    this.statusPromise = null
  }

  assertSecureStorage() {
    if (!this.safeStorage.isEncryptionAvailable()) {
      throw new Error('The system credential store is unavailable. Account linking is disabled.')
    }

    if (
      this.platform === 'linux' &&
      !SECURE_BACKENDS.has(this.safeStorage.getSelectedStorageBackend())
    ) {
      throw new Error('Set up GNOME Keyring, KWallet, or another supported Linux credential store to link an account.')
    }
  }

  async request(endpoint, { method = 'GET', body, accessToken } = {}) {
    let response
    try {
      response = await this.fetchImpl(`${this.apiOrigin}/api/v1${endpoint}`, {
        method,
        headers: {
          ...(body ? { 'content-type': 'application/json' } : {}),
          ...(accessToken ? { authorization: `Bearer ${accessToken}` } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
        signal: AbortSignal.timeout(10000),
      })
    } catch (error) {
      throw new Error(`Account service unavailable: ${error.message}`)
    }

    let result
    try {
      result = await response.json()
    } catch {
      throw new Error('The account service returned an invalid response.')
    }

    if (!response.ok) {
      const error = new Error(result.error_description || result.error || 'Account request failed.')
      error.code = result.error
      error.interval = result.interval
      throw error
    }

    return result
  }

  readRefreshToken() {
    if (!fs.existsSync(this.tokenPath)) return null

    this.assertSecureStorage()
    const stored = JSON.parse(fs.readFileSync(this.tokenPath, 'utf8'))
    if (stored.version !== 1 || typeof stored.token !== 'string') {
      throw new Error('The saved account credential is invalid.')
    }

    return this.safeStorage.decryptString(Buffer.from(stored.token, 'base64'))
  }

  saveRefreshToken(refreshToken) {
    this.assertSecureStorage()
    const encrypted = this.safeStorage.encryptString(refreshToken).toString('base64')
    const directory = path.dirname(this.tokenPath)
    fs.mkdirSync(directory, { recursive: true, mode: 0o700 })
    const temporaryPath = `${this.tokenPath}.${process.pid}.tmp`

    try {
      fs.writeFileSync(temporaryPath, JSON.stringify({ version: 1, token: encrypted }), {
        encoding: 'utf8',
        mode: 0o600,
      })
      fs.renameSync(temporaryPath, this.tokenPath)
      fs.chmodSync(this.tokenPath, 0o600)
    } catch (error) {
      try {
        fs.unlinkSync(temporaryPath)
      } catch {}
      throw error
    }
  }

  removeRefreshToken() {
    try {
      fs.unlinkSync(this.tokenPath)
    } catch (error) {
      if (error.code !== 'ENOENT') throw error
    }
  }

  pendingStatus(message) {
    if (!this.pending) return { status: 'unlinked' }
    return {
      status: 'pending',
      userCode: this.pending.userCode,
      verificationUrl: this.pending.verificationUrl,
      expiresAt: this.pending.expiresAt,
      message: message || this.pending.message || null,
    }
  }

  async beginLink() {
    this.assertSecureStorage()
    if (this.pending && this.pending.expiresAt > this.now()) {
      return this.pendingStatus()
    }

    const authorization = await this.request('/device/authorize', {
      method: 'POST',
      body: { client_id: CLIENT_ID },
    })
    const verificationUrl = new URL(authorization.verification_uri_complete)
    if (verificationUrl.origin !== this.apiOrigin || verificationUrl.pathname !== '/verify') {
      throw new Error('The account service returned an invalid verification URL.')
    }
    if (
      typeof authorization.device_code !== 'string' ||
      typeof authorization.user_code !== 'string' ||
      !Number.isFinite(authorization.expires_in) ||
      !Number.isFinite(authorization.interval)
    ) {
      throw new Error('The account service returned invalid device authorization data.')
    }

    const createdAt = this.now()
    this.pending = {
      deviceCode: authorization.device_code,
      userCode: authorization.user_code,
      verificationUrl: verificationUrl.toString(),
      expiresAt: createdAt + authorization.expires_in * 1000,
      interval: Math.max(authorization.interval, 1),
      nextPollAt: createdAt + Math.max(authorization.interval, 1) * 1000,
      message: null,
    }

    try {
      await this.openExternal(this.pending.verificationUrl)
    } catch {
      this.pending.message = 'Could not open your browser. Open the account website and enter this code.'
    }

    return this.pendingStatus()
  }

  async openVerificationPage() {
    if (!this.pending || this.pending.expiresAt <= this.now()) {
      throw new Error('There is no active account-linking request.')
    }

    await this.openExternal(this.pending.verificationUrl)
    return { success: true }
  }

  async pollPending() {
    const pending = this.pending
    pending.nextPollAt = this.now() + pending.interval * 1000

    try {
      const tokens = await this.request('/device/token', {
        method: 'POST',
        body: {
          grant_type: DEVICE_GRANT,
          client_id: CLIENT_ID,
          device_code: pending.deviceCode,
        },
      })

      if (typeof tokens.access_token !== 'string' || typeof tokens.refresh_token !== 'string') {
        throw new Error('The account service returned invalid credentials.')
      }

      try {
        this.saveRefreshToken(tokens.refresh_token)
      } catch (error) {
        await this.revokeBestEffort(tokens.refresh_token)
        this.pending = null
        throw new Error(`Secure credential storage failed; the account was not linked. ${error.message}`)
      }

      this.pending = null
      this.accessToken = tokens.access_token
      this.accessExpiresAt = this.now() + tokens.expires_in * 1000
      this.linkedUser = null
      return await this.getLinkedStatus()
    } catch (error) {
      if (error.code === 'authorization_pending') return this.pendingStatus()
      if (error.code === 'slow_down') {
        pending.interval = Math.max(Number(error.interval) || pending.interval + 5, pending.interval + 5)
        pending.nextPollAt = this.now() + pending.interval * 1000
        return this.pendingStatus()
      }
      if (error.code === 'access_denied' || error.code === 'expired_token' || error.code === 'invalid_grant') {
        this.pending = null
        return {
          status: 'unlinked',
          message: error.code === 'access_denied'
            ? 'The account connection was denied.'
            : 'The account-linking code expired. Start again to connect your account.',
        }
      }
      if (this.pending) {
        return this.pendingStatus(error.message)
      }
      throw error
    }
  }

  getStatus() {
    if (this.statusPromise) return this.statusPromise

    this.statusPromise = this.resolveStatus().finally(() => {
      this.statusPromise = null
    })
    return this.statusPromise
  }

  async resolveStatus() {
    if (this.pending) {
      if (this.pending.expiresAt <= this.now()) {
        this.pending = null
        return { status: 'unlinked', message: 'The account-linking code expired. Start again to connect your account.' }
      }
      if (this.now() >= this.pending.nextPollAt) return this.pollPending()
      return this.pendingStatus()
    }

    return this.getLinkedStatus()
  }

  async getLinkedStatus() {
    let refreshToken
    try {
      refreshToken = this.readRefreshToken()
    } catch (error) {
      return { status: 'error', message: error.message }
    }
    if (!refreshToken) return { status: 'unlinked' }

    try {
      if (!this.accessToken || this.accessExpiresAt <= this.now() + 30000) {
        const tokens = await this.request('/device/token', {
          method: 'POST',
          body: { grant_type: 'refresh_token', client_id: CLIENT_ID, refresh_token: refreshToken },
        })
        if (typeof tokens.access_token !== 'string' || typeof tokens.refresh_token !== 'string') {
          throw new Error('The account service returned invalid credentials.')
        }
        try {
          this.saveRefreshToken(tokens.refresh_token)
        } catch (error) {
          await this.revokeBestEffort(tokens.refresh_token)
          this.removeRefreshToken()
          this.accessToken = null
          this.linkedUser = null
          throw new Error(`Secure credential storage failed; sign in again to link this account. ${error.message}`)
        }
        this.accessToken = tokens.access_token
        this.accessExpiresAt = this.now() + tokens.expires_in * 1000
        this.linkedUser = null
      }

      if (!this.linkedUser) {
        const result = await this.request('/device/me', { accessToken: this.accessToken })
        this.linkedUser = result.user
      }

      return { status: 'linked', user: this.linkedUser }
    } catch (error) {
      if (error.code === 'invalid_grant' || error.code === 'invalid_token') {
        this.removeRefreshToken()
        this.accessToken = null
        this.accessExpiresAt = 0
        this.linkedUser = null
        return { status: 'unlinked', message: 'Your account session expired. Connect your account again.' }
      }
      return { status: 'error', message: error.message }
    }
  }

  async revokeBestEffort(token) {
    try {
      await this.request('/device/revoke', { method: 'POST', body: { token } })
    } catch {}
  }

  cancelLink() {
    this.pending = null
    return { status: 'unlinked' }
  }

  async unlink() {
    let refreshToken = null
    try {
      refreshToken = this.readRefreshToken()
    } catch {}

    const revokeToken = this.accessToken || refreshToken
    let remoteRevoked = false
    if (revokeToken) {
      try {
        await this.request('/device/revoke', { method: 'POST', body: { token: revokeToken } })
        remoteRevoked = true
      } catch {}
    }

    this.removeRefreshToken()
    this.pending = null
    this.accessToken = null
    this.accessExpiresAt = 0
    this.linkedUser = null
    return { status: 'unlinked', remoteRevoked }
  }
}

module.exports = { AccountLinkService }
