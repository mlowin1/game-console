const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const test = require('node:test')
const { closeActiveKiosk, closeAllKiosks, getDefaultMediaProfileRoot, getJellyfinPlayerStatus, getSpotifyStatus, installJellyfinDesktop, installSpotify, openJellyfin, openStreamingService, validateJellyfinUrl } = require('./media-service.cjs')
const { createTailscaleService } = require('./tailscale-service.cjs')

function createFirefoxProcess() {
  const child = new EventEmitter()
  child.pid = 1234
  child.exitCode = null
  child.killed = false
  child.unref = () => {}
  child.kill = () => {
    child.killed = true
    child.exitCode = 0
    child.emit('exit', 0)
    return true
  }
  queueMicrotask(() => child.emit('spawn'))
  return child
}

test('Firefox Snap kiosk profiles use its writable common data directory', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'finalform-firefox-home-'))
  const snapCommonPath = path.join(home, 'snap', 'firefox', 'common')
  fs.mkdirSync(snapCommonPath, { recursive: true })
  try {
    assert.equal(
      getDefaultMediaProfileRoot({ home, platform: 'linux', snapCommonPath }),
      path.join(snapCommonPath, '.mozilla', 'finalform-media-profiles')
    )
    assert.equal(
      getDefaultMediaProfileRoot({
        home,
        platform: 'linux',
        snapCommonPath: path.join(home, 'missing-snap'),
        userDataPath: path.join(home, 'data'),
      }),
      path.join(home, 'data', 'media-profiles')
    )
  } finally {
    fs.rmSync(home, { recursive: true, force: true })
  }
})

test('streaming services launch in Firefox kiosk with isolated persistent profiles', async () => {
  const profileRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'finalform-media-'))
  const calls = []
  const spawnProcess = (command, args, options) => {
    calls.push({ command, args, options })
    return createFirefoxProcess()
  }

  try {
    const results = await Promise.all([
      openStreamingService('netflix', { profileRoot, spawnProcess }),
      openStreamingService('youtube', { profileRoot, spawnProcess }),
    ])

    assert.deepEqual(results.map((result) => result.player), ['kiosk', 'kiosk'])
    assert.deepEqual(calls.map(({ command, args }) => [command, args.at(-1)]), [
      ['firefox', 'https://www.netflix.com'],
      ['firefox', 'https://www.youtube.com'],
    ])
    assert.ok(calls.every(({ args }) => args.includes('--kiosk') && args.includes('--new-instance')))
    assert.notEqual(calls[0].args[calls[0].args.indexOf('--profile') + 1], calls[1].args[calls[1].args.indexOf('--profile') + 1])
    assert.ok(calls.every(({ options }) => options.detached === true))
    const terminated = []
    const terminate = (child) => terminated.push(child)
    assert.equal(closeActiveKiosk(terminate), true)
    assert.equal(terminated.length, 1)
    assert.equal(closeActiveKiosk(), false)
    assert.equal(closeAllKiosks(() => {}), 1)
    await assert.rejects(() => openStreamingService('arbitrary', { profileRoot, spawnProcess }), /Unknown streaming service/)
  } finally {
    fs.rmSync(profileRoot, { recursive: true, force: true })
  }
})

test('all Firefox kiosk processes close during FinalForm shutdown', async () => {
  const profileRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'finalform-media-shutdown-'))
  const children = []
  const spawnProcess = () => {
    const child = createFirefoxProcess()
    children.push(child)
    return child
  }

  try {
    await openStreamingService('netflix', { profileRoot, spawnProcess })
    await openStreamingService('youtube', { profileRoot, spawnProcess })
    const terminated = []
    assert.equal(closeAllKiosks((child) => terminated.push(child)), 2)
    assert.deepEqual(terminated, children)
    assert.equal(closeAllKiosks(() => assert.fail('no kiosk processes should remain')), 0)
  } finally {
    fs.rmSync(profileRoot, { recursive: true, force: true })
  }
})

test('Spotify launches the installed Linux desktop app when available', async () => {
  const child = new EventEmitter()
  child.unref = () => {}
  const resultPromise = openStreamingService('spotify', {
    BrowserWindow: () => assert.fail('Spotify desktop app should be preferred'),
    findExecutableImpl: (command) => command === 'spotify' ? '/usr/bin/spotify' : null,
    spawnProcess: (command, args) => {
      assert.equal(command, '/usr/bin/spotify')
      assert.deepEqual(args, [])
      queueMicrotask(() => child.emit('spawn'))
      return child
    },
  })
  assert.equal((await resultPromise).player, 'desktop')
})

test('Spotify status detects the installed Snap package', async () => {
  let snapInstalled = false
  const statusBefore = await getSpotifyStatus({
    findExecutableImpl: (command) => command === 'snap' ? '/usr/bin/snap' : null,
    execFileImpl: (command, args, _options, callback) => {
      assert.equal(command, '/usr/bin/snap')
      assert.deepEqual(args, ['list', 'spotify'])
      callback(snapInstalled ? null : new Error('spotify not installed'), '', '')
    },
  })
  assert.equal(statusBefore.installed, false)

  snapInstalled = true
  const installed = await getSpotifyStatus({
    findExecutableImpl: (command) => command === 'snap' ? '/usr/bin/snap' : null,
    execFileImpl: (_command, _args, _options, callback) => callback(null, '', ''),
  })
  assert.equal(installed.installed, true)
})

test('Spotify installer uses the official Snap package through PolicyKit', async () => {
  let installed = false
  const calls = []
  const result = await installSpotify({
    findExecutableImpl: (command) => command === 'snap' ? '/usr/bin/snap' : null,
    execFileImpl: (command, args, _options, callback) => {
      calls.push({ command, args })
      if (command === '/usr/bin/snap') {
        callback(installed ? null : new Error('spotify not installed'), '', '')
        return
      }
      assert.equal(command, '/usr/bin/pkexec')
      assert.deepEqual(args, ['/usr/bin/snap', 'install', 'spotify'])
      installed = true
      callback(null, '', '')
    },
  })

  assert.equal(result.installed, true)
  assert.deepEqual(calls.map((call) => call.command), [
    '/usr/bin/snap', '/usr/bin/pkexec', '/usr/bin/snap',
  ])
})

test('Spotify installer reports cancelled PolicyKit authorization', async () => {
  await assert.rejects(() => installSpotify({
    findExecutableImpl: (command) => command === 'snap' ? '/usr/bin/snap' : null,
    execFileImpl: (_command, args, _options, callback) => {
      if (args[0] === 'list') {
        callback(new Error('spotify not installed'), '', '')
        return
      }
      callback(Object.assign(new Error('cancelled'), { code: 126 }), '', '')
    },
  }), /Spotify installation was cancelled/)
})

test('Jellyfin URLs reject unsafe protocols and credentials, and require an installed desktop client', async () => {
  assert.equal(validateJellyfinUrl('http://media.local:8096/'), 'http://media.local:8096')
  assert.throws(() => validateJellyfinUrl('file:///etc/passwd'), /HTTP or HTTPS/)
  assert.throws(() => validateJellyfinUrl('https://user:pass@media.local'), /without embedded credentials/)
    await assert.rejects(() => openJellyfin('http://media.local:8096', {
      findExecutableImpl: () => null,
      execFileImpl: (_command, _args, _options, callback) => callback(Object.assign(new Error('missing flatpak'), { code: 'ENOENT' }), '', ''),
    }), /Install Jellyfin Desktop/)
})

test('Jellyfin launches the desktop player when available', async () => {
  const child = new EventEmitter()
  child.unref = () => {}
  const resultPromise = openJellyfin('https://media.example', {
    findExecutableImpl: () => '/usr/bin/jellyfinmediaplayer',
    spawnProcess: (command, args) => {
      assert.equal(command, '/usr/bin/jellyfinmediaplayer')
      assert.deepEqual(args, ['https://media.example'])
      queueMicrotask(() => child.emit('spawn'))
      return child
    },
  })
  assert.equal((await resultPromise).player, 'desktop')
})

test('Jellyfin launches the installed Flatpak desktop client', async () => {
  const child = new EventEmitter()
  child.unref = () => {}
  const calls = []
  const resultPromise = openJellyfin('http://the-atlas:8096', {
    findExecutableImpl: (command) => command === 'flatpak' ? '/usr/bin/flatpak' : null,
    execFileImpl: (command, args, _options, callback) => {
      calls.push({ command, args })
      callback(null, '', '')
    },
    spawnProcess: (command, args) => {
      calls.push({ command, args })
      assert.equal(command, '/usr/bin/flatpak')
      assert.deepEqual(args, ['run', 'org.jellyfin.JellyfinDesktop'])
      queueMicrotask(() => child.emit('spawn'))
      return child
    },
  })

  assert.equal((await resultPromise).player, 'flatpak')
  assert.equal(calls[0].args[0], 'info')
})

test('Jellyfin accepts an address without an options object', async () => {
  await assert.rejects(() => openJellyfin('not a url'), /valid Jellyfin server address/)
})

test('Jellyfin status detects an installed Flatpak client', async () => {
  const status = await getJellyfinPlayerStatus({
    findExecutableImpl: (command) => command === 'flatpak' ? '/usr/bin/flatpak' : null,
    execFileImpl: (_command, args, _options, callback) => {
      assert.deepEqual(args, ['info', 'org.jellyfin.JellyfinDesktop'])
      callback(null, '', '')
    },
  })
  assert.deepEqual(status, {
    installed: true,
    player: 'flatpak',
    installing: false,
    installMessage: null,
  })
})

test('Jellyfin installer sets up Flatpak, adds Flathub, then installs the official app per-user', async () => {
  const commands = []
  let flatpakInstalled = false
  let jellyfinInstalled = false
  const findExecutableImpl = (command) => command === 'flatpak' && flatpakInstalled ? '/usr/bin/flatpak' : null
  const result = await installJellyfinDesktop({
    findExecutableImpl,
    execFileImpl: (command, args, _options, callback) => {
      commands.push({ command, args })
      if (command === '/usr/bin/pkexec') {
        assert.deepEqual(args, ['/usr/bin/apt-get', 'install', '--yes', '--no-install-recommends', 'flatpak'])
        flatpakInstalled = true
        callback(null, '', '')
        return
      }
      if (args[0] === 'remote-add') {
        assert.deepEqual(args, ['remote-add', '--user', '--if-not-exists', 'flathub', 'https://dl.flathub.org/repo/flathub.flatpakrepo'])
        callback(null, '', '')
        return
      }
      if (args[0] === 'install') {
        assert.deepEqual(args, ['install', '--user', '--noninteractive', '--assumeyes', 'flathub', 'org.jellyfin.JellyfinDesktop'])
        jellyfinInstalled = true
        callback(null, '', '')
        return
      }
      assert.deepEqual(args, ['info', 'org.jellyfin.JellyfinDesktop'])
      callback(jellyfinInstalled ? null : new Error('not installed'), '', '')
    },
  })

  assert.equal(result.installed, true)
  assert.equal(result.player, 'flatpak')
  assert.deepEqual(commands.map((call) => call.command), [
    '/usr/bin/pkexec', '/usr/bin/flatpak', '/usr/bin/flatpak', '/usr/bin/flatpak',
  ])
})

test('Jellyfin installer reports cancelled Flatpak system setup', async () => {
  await assert.rejects(() => installJellyfinDesktop({
    findExecutableImpl: () => null,
    execFileImpl: (_command, _args, _options, callback) => {
      callback(Object.assign(new Error('cancelled'), { code: 126 }), '', '')
    },
  }), /Flatpak installation was cancelled/)
})

test('Tailscale status parses tailnet and connect opens only the Tailscale login URL', async () => {
  const opened = []
  const calls = []
    const execFileImpl = (command, args, _options, callback) => {
      calls.push({ command, args })
      if (command === 'tailscale' && args[0] === 'status') {
      callback(null, JSON.stringify({
        BackendState: 'NeedsLogin',
        Self: { Online: false, HostName: 'living-room', DNSName: 'living-room.example.ts.net.' },
        CurrentTailnet: { Name: 'example.com' },
      }), '')
      return
    }
      assert.equal(command, '/usr/bin/pkexec')
      assert.deepEqual(args, ['/usr/bin/tailscale', 'up'])
      callback(Object.assign(new Error('auth required'), { code: 1 }), '', 'To authenticate, visit: https://login.tailscale.com/a/example-flow')
  }
  const tailscale = createTailscaleService({
    execFileImpl,
    openExternal: async (url) => opened.push(url),
  })

  const status = await tailscale.getStatus()
  assert.equal(status.installed, true)
  assert.equal(status.connected, false)
  assert.equal(status.tailnet, 'example.com')
  assert.equal(status.deviceName, 'living-room')

  const connectResult = await tailscale.connect()
  assert.match(connectResult.authUrl, /^https:\/\/login\.tailscale\.com\//)
  assert.deepEqual(opened, [connectResult.authUrl])
  assert.ok(calls.some(({ command, args }) => command === '/usr/bin/pkexec' && args[1] === 'up'))
})

test('Tailscale reports a missing CLI without attempting connection', async () => {
  const calls = []
  const tailscale = createTailscaleService({
    execFileImpl: (_command, args, _options, callback) => {
      calls.push(args)
      callback(Object.assign(new Error('not found'), { code: 'ENOENT' }), '', '')
    },
  })
  const status = await tailscale.getStatus()
  assert.equal(status.installed, false)
  assert.equal(status.connected, false)
  assert.match(status.message, /Install Tailscale/)
  assert.deepEqual(calls, [['status', '--json']])
})

test('Tailscale disconnect runs down and reports the resulting status', async () => {
  let running = true
  const calls = []
  const tailscale = createTailscaleService({
    execFileImpl: (command, args, _options, callback) => {
      calls.push({ command, args })
      if (command === '/usr/bin/pkexec' && args[1] === 'down') {
        running = false
        callback(null, '', '')
        return
      }
      assert.equal(command, 'tailscale')
      callback(null, JSON.stringify({
        BackendState: running ? 'Running' : 'Stopped',
        Self: { Online: running, HostName: 'living-room' },
        CurrentTailnet: { Name: 'example.com' },
      }), '')
    },
  })

  const status = await tailscale.disconnect()
  assert.equal(status.connected, false)
    assert.deepEqual(calls, [
      { command: 'tailscale', args: ['status', '--json'] },
      { command: '/usr/bin/pkexec', args: ['/usr/bin/tailscale', 'down'] },
      { command: 'tailscale', args: ['status', '--json'] },
    ])
})

test('Tailscale install downloads the official script and runs it through PolicyKit', async () => {
  let releaseDownload
  let installerPath
  const spawnCalls = []
  const tailscale = createTailscaleService({
    fetchImpl: (url, options) => {
      assert.equal(url, 'https://tailscale.com/install.sh')
      assert.equal(options.redirect, 'follow')
      return new Promise((resolve) => { releaseDownload = resolve })
    },
    execFileImpl: (_command, args, _options, callback) => {
      if (args[0] === 'status') {
        callback(null, JSON.stringify({
          BackendState: 'NeedsLogin',
          Self: { Online: false, HostName: 'console' },
          CurrentTailnet: null,
        }), '')
        return
      }
      callback(Object.assign(new Error('not installed'), { code: 'ENOENT' }), '', '')
    },
    spawnProcess: (command, args, options) => {
      spawnCalls.push({ command, args, options })
      installerPath = args[1]
      assert.equal(command, 'pkexec')
      assert.deepEqual(args.slice(0, 1), ['/bin/sh'])
      assert.equal(options.shell, undefined)
      assert.match(fs.readFileSync(installerPath, 'utf8'), /install tailscale/)
      const child = new EventEmitter()
      child.stdout = new EventEmitter()
      child.stderr = new EventEmitter()
      queueMicrotask(() => child.emit('close', 0, null))
      return child
    },
  })

  const installPromise = tailscale.install()
  const inProgress = await tailscale.getStatus()
  assert.equal(inProgress.installing, true)
  assert.match(inProgress.installMessage, /Downloading/)

  releaseDownload({
    ok: true,
    status: 200,
    url: 'https://tailscale.com/install.sh',
    arrayBuffer: async () => Buffer.from('#!/bin/sh\necho install tailscale\n'),
  })
  const result = await installPromise
  assert.equal(result.installing, false)
  assert.equal(spawnCalls.length, 1)
  assert.equal(fs.existsSync(installerPath), false)
})

test('Tailscale installer rejects redirects outside the official host', async () => {
  let spawnCalled = false
  const tailscale = createTailscaleService({
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      url: 'https://example.invalid/install.sh',
      arrayBuffer: async () => Buffer.from('#!/bin/sh\n'),
    }),
    execFileImpl: (_command, args, _options, callback) => {
      callback(Object.assign(new Error('not installed'), { code: 'ENOENT' }), '', '')
    },
    spawnProcess: () => { spawnCalled = true },
  })

  const result = await tailscale.install()
  assert.match(result.message, /untrusted host/)
  assert.equal(spawnCalled, false)
})

test('Tailscale installer reports cancelled PolicyKit authorization', async () => {
  const tailscale = createTailscaleService({
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      url: 'https://tailscale.com/install.sh',
      arrayBuffer: async () => Buffer.from('#!/bin/sh\necho install tailscale\n'),
    }),
    execFileImpl: (_command, args, _options, callback) => {
      callback(Object.assign(new Error('not installed'), { code: 'ENOENT' }), '', '')
    },
    spawnProcess: () => {
      const child = new EventEmitter()
      queueMicrotask(() => child.emit('close', 126, null))
      return child
    },
  })

  const result = await tailscale.install()
  assert.match(result.message, /cancelled before authorization/)
  assert.equal(result.installing, false)
})
