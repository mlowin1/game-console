const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const test = require('node:test')
const { AccountLinkService } = require('./account-link-service.cjs')

function createSafeStorage(backend = 'gnome_libsecret') {
  return {
    isEncryptionAvailable: () => true,
    getSelectedStorageBackend: () => backend,
    encryptString: (value) => Buffer.from(`encrypted:${value}`),
    decryptString: (value) => value.toString().replace(/^encrypted:/, ''),
  }
}

function response(body, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => body }
}

test('link flow keeps device code private and persists only encrypted refresh token', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'finalform-account-'))
  const tokenPath = path.join(directory, 'credential.json')
  let now = 100000
  let approved = false
  const requests = []
  const service = new AccountLinkService({
    safeStorage: createSafeStorage(),
    tokenPath,
    now: () => now,
    openExternal: async (url) => requests.push({ opened: url }),
    fetchImpl: async (url, options) => {
      const body = options.body ? JSON.parse(options.body) : null
      requests.push({ url, body })
      if (url.endsWith('/device/authorize')) {
        return response({
          device_code: 'private-device-secret',
          user_code: 'ABCD-EFGH',
          verification_uri_complete: 'http://localhost:3001/verify?user_code=ABCD-EFGH',
          expires_in: 600,
          interval: 5,
        })
      }
      if (url.endsWith('/device/token') && body.grant_type === 'urn:ietf:params:oauth:grant-type:device_code') {
        if (!approved) return response({ error: 'authorization_pending' }, 400)
        return response({ access_token: 'access-one', expires_in: 900, refresh_token: 'refresh-one' })
      }
      if (url.endsWith('/device/token') && body.grant_type === 'refresh_token') {
        assert.equal(body.refresh_token, 'refresh-one')
        return response({ access_token: 'access-two', expires_in: 900, refresh_token: 'refresh-two' })
      }
      if (url.endsWith('/device/me')) {
        return response({ user: { id: 'user-1', email: 'player@example.com', display_name: 'Player', email_verified: true } })
      }
      if (url.endsWith('/device/revoke')) return response({ revoked: true })
      throw new Error(`Unexpected request: ${url}`)
    },
  })

  try {
    const started = await service.beginLink()
    assert.equal(started.status, 'pending')
    assert.equal(started.userCode, 'ABCD-EFGH')
    assert.equal('deviceCode' in started, false)
    assert.ok(requests.some((request) => request.opened?.includes('ABCD-EFGH')))

    now += 5000
    assert.equal((await service.getStatus()).status, 'pending')
    approved = true
    now += 5000
    const linked = await service.getStatus()
    assert.equal(linked.status, 'linked')
    assert.equal(linked.user.email, 'player@example.com')

    const saved = fs.readFileSync(tokenPath, 'utf8')
    assert.ok(!saved.includes('refresh-one'))
    assert.equal(JSON.parse(saved).version, 1)

    let refreshCalls = 0
    const restarted = new AccountLinkService({
      safeStorage: createSafeStorage(),
      tokenPath,
      now: () => now,
      fetchImpl: async (url, options) => {
        const body = options.body ? JSON.parse(options.body) : null
        if (url.endsWith('/device/token')) {
          refreshCalls += 1
          assert.equal(body.refresh_token, 'refresh-one')
          return response({ access_token: 'access-two', expires_in: 900, refresh_token: 'refresh-two' })
        }
        if (url.endsWith('/device/me')) {
          return response({ user: { id: 'user-1', email: 'player@example.com', display_name: 'Player', email_verified: true } })
        }
        if (url.endsWith('/device/revoke')) return response({ revoked: true })
        throw new Error(`Unexpected request: ${url}`)
      },
    })
    const statuses = await Promise.all([restarted.getStatus(), restarted.getStatus()])
    assert.deepEqual(statuses.map((status) => status.status), ['linked', 'linked'])
    assert.equal(refreshCalls, 1)
    assert.ok(!fs.readFileSync(tokenPath, 'utf8').includes('refresh-two'))
    assert.equal((await restarted.unlink()).remoteRevoked, true)
    assert.equal(fs.existsSync(tokenPath), false)
  } finally {
    fs.rmSync(directory, { recursive: true, force: true })
  }
})

test('Linux account linking refuses insecure storage backends', async () => {
  const service = new AccountLinkService({
    safeStorage: createSafeStorage('basic_text'),
    tokenPath: '/tmp/finalform-unused-credential',
    fetchImpl: async () => { throw new Error('must not fetch') },
  })

  await assert.rejects(() => service.beginLink(), /supported Linux credential store/)
})
