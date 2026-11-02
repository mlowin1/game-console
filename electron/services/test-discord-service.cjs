const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const fs = require('node:fs')
const test = require('node:test')
const { installDiscord, launchDiscord } = require('./discord-service.cjs')

const downloadUrl = 'https://discord.com/api/downloads/distributions/app/installers/latest?channel=stable&platform=linux&arch=x64'
const packageUrl = 'https://stable.dl2.discordapp.net/distro/app/stable/linux/x64/1.0.168/Discord.deb'
const packageBytes = Buffer.from('!<arch>\nmock-discord-package')

function packageResponse(url = packageUrl, bytes = packageBytes) {
  return {
    ok: true,
    status: 200,
    url,
    headers: { get: () => String(bytes.length) },
    arrayBuffer: async () => bytes,
  }
}

test('Discord installer validates official package and uses PolicyKit apt install', async () => {
  let installed = false
  let packagePath
  const calls = []
  const result = await installDiscord({
    isInstalled: undefined,
    findExecutableImpl: (command) => command === 'discord' && installed ? '/usr/bin/discord' : null,
    fetchImpl: async (url, options) => {
      assert.equal(url, downloadUrl)
      assert.equal(options.redirect, 'follow')
      return packageResponse()
    },
    execFileImpl: (command, args, _options, callback) => {
      calls.push({ command, args })
      if (command === 'dpkg-deb') {
        packagePath = args[1]
        assert.deepEqual(fs.readFileSync(packagePath), packageBytes)
        callback(null, 'Package: discord\nVersion: 1.0.168\nArchitecture: amd64\n', '')
        return
      }
      assert.equal(command, '/usr/bin/pkexec')
      assert.equal(args[0], '/usr/bin/apt-get')
      assert.equal(args[1], 'install')
      assert.equal(args.at(-1), packagePath)
      installed = true
      callback(null, '', '')
    },
  })

  assert.deepEqual(result, { installed: true, alreadyInstalled: false })
  assert.deepEqual(calls.map((call) => call.command), ['dpkg-deb', '/usr/bin/pkexec'])
  assert.equal(fs.existsSync(packagePath), false)
})

test('Discord installer rejects redirects outside Discord before authorization', async () => {
  let privileged = false
  await assert.rejects(() => installDiscord({
    findExecutableImpl: () => null,
    fetchImpl: async () => packageResponse('https://untrusted.example/Discord.deb'),
    execFileImpl: (_command, _args, _options, callback) => {
      privileged = true
      callback(null, '', '')
    },
  }), /unexpected package location/)
  assert.equal(privileged, false)
})

test('Discord installer reports cancelled authorization', async () => {
  await assert.rejects(() => installDiscord({
    findExecutableImpl: () => null,
    fetchImpl: async () => packageResponse(),
    execFileImpl: (command, _args, _options, callback) => {
      if (command === 'dpkg-deb') {
        callback(null, 'Package: discord\nVersion: 1.0.168\nArchitecture: amd64\n', '')
        return
      }
      callback(Object.assign(new Error('cancelled'), { code: 126 }), '', '')
    },
  }), /cancelled before authorization/)
})

test('Discord native launcher starts the installed desktop client', async () => {
  const child = new EventEmitter()
  child.unref = () => {}
  const launched = launchDiscord({
    findExecutableImpl: (command) => command === 'discord' ? '/usr/bin/discord' : null,
    spawnProcess: (command, args) => {
      assert.equal(command, '/usr/bin/discord')
      assert.deepEqual(args, [])
      queueMicrotask(() => child.emit('spawn'))
      return child
    },
  })
  assert.deepEqual(await launched, { launched: true })
  assert.throws(() => launchDiscord({ findExecutableImpl: () => null }), /Install Discord/)
})
