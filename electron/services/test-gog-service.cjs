const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const test = require('node:test')

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'finalform-gog-test-'))
process.env.LAUNCHER_DB_PATH = path.join(dir, 'test.db')
process.env.FINALFORM_GOG_GAMES = path.join(dir, 'games')

const { getDatabase } = require('../database/db.cjs')
const gog = require('../integrations/gog/gog.cjs')
const { getGogInstallStatus, syncGog } = require('./gog-service.cjs')

const INFO = JSON.stringify({
  gameId: '1207658924',
  name: 'Unreal Gold',
  playTasks: [
    { isPrimary: false, path: 'Help.exe' },
    { isPrimary: true, path: 'System\\UnrealGold.exe', arguments: '-windowed "a b"', workingDir: 'System' },
  ],
})

function installGame(folder, info = INFO, id = '1207658924') {
  const installPath = path.join(process.env.FINALFORM_GOG_GAMES, folder)
  fs.mkdirSync(installPath, { recursive: true })
  fs.writeFileSync(path.join(installPath, `goggame-${id}.info`), info)
  return installPath
}

test('extracts the auth code only from GOG’s login redirect', () => {
  assert.equal(gog.extractAuthCode('https://embed.gog.com/on_login_success?origin=client&code=abc123'), 'abc123')
  assert.equal(gog.extractAuthCode('https://evil.example/on_login_success?code=abc123'), null)
  assert.equal(gog.extractAuthCode('http://embed.gog.com/on_login_success?code=abc123'), null)
  assert.equal(gog.extractAuthCode('https://embed.gog.com/other?code=abc123'), null)
  assert.equal(gog.extractAuthCode('not a url'), null)
})

test('parses game info and picks the primary play task', () => {
  const info = gog.parseGameInfo(INFO)
  assert.equal(info.id, '1207658924')
  assert.equal(info.task.path, 'System/UnrealGold.exe')
  assert.equal(info.task.workingDir, 'System')
  assert.equal(gog.parseGameInfo('{bad'), null)
})

test('scans installed games and detects the platform', () => {
  installGame('Unreal Gold')
  installGame('Native Game', JSON.stringify({ gameId: '42', name: 'Native', playTasks: [{ isPrimary: true, path: 'start.sh' }] }), '42')
  const games = gog.scanInstalledGames().sort((a, b) => a.id.localeCompare(b.id))
  assert.deepEqual(games.map((game) => [game.id, game.platform]), [['1207658924', 'windows'], ['42', 'linux']])
})

test('parses gogdl download progress', () => {
  const output = '= Progress: 12.50 1048576/8388608, Running for: 00:00:01\n= Progress: 25.00 2097152/8388608, Running'
  assert.deepEqual(gog.parseProgress(output), { progress: 25, downloadedBytes: 2097152, totalBytes: 8388608 })
  assert.equal(gog.parseProgress('nothing'), null)
})

test('lists owned games across pages', async () => {
  const pages = {
    1: { totalPages: 2, products: [{ id: 1, title: 'One', worksOn: { Windows: true, Linux: true } }] },
    2: { totalPages: 2, products: [{ id: 2, title: 'Two', worksOn: { Windows: true } }, { id: 3, title: '' }] },
  }
  const games = await gog.listOwnedGames('token', { getJsonImpl: async (url) => pages[new URL(url).searchParams.get('page')] })
  assert.deepEqual(games.map((game) => [game.id, gog.preferredPlatform(game.platforms)]), [['1', 'linux'], ['2', 'windows']])
})

test('only uninstalls folders inside the GOG games directory', () => {
  const installPath = installGame('Remove Me', JSON.stringify({ gameId: '7', name: 'Seven' }), '7')
  assert.equal(gog.uninstallGame(dir).success, false)
  assert.equal(gog.uninstallGame(process.env.FINALFORM_GOG_GAMES).success, false)
  assert.equal(gog.uninstallGame(installPath).success, true)
  assert.equal(fs.existsSync(installPath), false)
})

test('builds a direct launch command for native games', () => {
  const installPath = installGame('Native Launch', JSON.stringify({ gameId: '9', name: 'Nine', playTasks: [{ isPrimary: true, path: 'start.sh', arguments: '--fullscreen' }] }), '9')
  fs.writeFileSync(path.join(installPath, 'start.sh'), '#!/bin/sh\n')
  const game = gog.scanInstalledGames().find((entry) => entry.id === '9')
  const command = gog.buildLaunchCommand(game)
  assert.equal(command.command, path.join(installPath, 'start.sh'))
  assert.deepEqual(command.args, ['--fullscreen'])
  assert.match(gog.buildLaunchCommand({ ...game, task: { ...game.task, path: 'missing.sh' } }).error, /not found/)
})

test('detects a running game by its install path, including Windows-style paths', () => {
  const installPath = '/home/user/Games/GOG/Game'
  assert.equal(gog.isGameRunning(installPath, 1, () => [{ pid: 5, line: 'z:/home/user/games/gog/game/game.exe' }]), true)
  assert.equal(gog.isGameRunning(installPath, 5, () => [{ pid: 5, line: '/home/user/games/gog/game/run' }]), false)
})

test('sync imports owned games, removes stale demo entries and tracks installs', async () => {
  const db = getDatabase()
  const seeded = db.prepare("SELECT COUNT(*) AS n FROM game_sources WHERE store = 'gog'").get().n

  const owned = [
    { id: '1207658924', title: 'Unreal Gold', platforms: { windows: true, linux: false } },
    { id: '555', title: 'Not Installed', platforms: { windows: true, linux: true } },
  ]
  const run = () => syncGog({
    getCredentials: async () => ({ access_token: 'token' }),
    listOwnedGames: async () => owned,
  })

  const result = await run()
  assert.equal(result.found, 2)
  assert.equal(result.installed, 1)
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM game_sources WHERE store = 'gog'").get().n, 2)
  assert.ok(seeded >= 0)

  const row = db.prepare(`
    SELECT i.install_state, i.launch_target FROM installations i
    JOIN game_sources gs ON gs.id = i.game_source_id WHERE gs.store_game_id = '555'
  `).get()
  assert.deepEqual({ ...row }, { install_state: 'not_installed', launch_target: 'linux' })
  assert.equal(getGogInstallStatus('1207658924').state, 'installed')
  assert.equal(getGogInstallStatus('555').state, 'not_installed')

  owned.pop()
  await run()
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM game_sources WHERE store = 'gog' AND store_game_id = '555'").get().n, 0)
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM games WHERE title = 'Not Installed'").get().n, 0)
})

test('sync fails clearly when signed out', async () => {
  await assert.rejects(syncGog({ getCredentials: async () => null }), /not connected/)
})
