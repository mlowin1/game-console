const { test } = require('node:test')
const assert = require('node:assert/strict')
const { DatabaseSync } = require('node:sqlite')
const { parseOwnedGames } = require('../electron/services/steam-owned-games-service.cjs')

// Use Node SQLite so tests can run with the native module built for Electron.
class MemoryDatabase extends DatabaseSync {
  pragma(sql) { this.exec('PRAGMA ' + sql) }
  transaction(fn) {
    return () => {
      this.exec('BEGIN')
      try {
        const result = fn()
        this.exec('COMMIT')
        return result
      } catch (error) {
        this.exec('ROLLBACK')
        throw error
      }
    }
  }
}
process.env.LAUNCHER_DB_PATH = ':memory:'
const native = require.resolve('better-sqlite3')
require.cache[native] = { exports: MemoryDatabase, loaded: true }
const detector = require.resolve('../electron/integrations/steam/detector.cjs')
require.cache[detector] = { loaded: true, exports: {
  scanSteamInstallation: () => ({ games: [{
    appId: '1091500', name: 'Cyberpunk 2077', stateFlags: 4,
    installPath: '/local/game', launchTarget: 'steam://rungameid/1091500',
  }] }),
} }
const { getDatabase } = require('../electron/database/db.cjs')
const { getGames, getGameDetails } = require('../electron/database/games.cjs')
const { seedDatabase, retireDemoSources } = require('../electron/database/seed.cjs')
const { importOwnedSteamGames } = require('../electron/integrations/steam/owned-library-importer.cjs')
const { importSteamLibrary } = require('../electron/integrations/steam/importer.cjs')

test('incomplete, empty and duplicate account lists cannot revoke ownership', () => {
  const game = { appid: 42 }
  for (const games of [[], [game], [game, game], [game, {}]]) {
    assert.throws(() => parseOwnedGames({ game_count: 2, games }))
  }
  assert.throws(() => parseOwnedGames({}))
})

test('account ownership survives local scans and preserves other stores and library history', () => {
  const db = getDatabase()
  seedDatabase()
  db.exec("INSERT INTO game_sources(game_id,store,store_game_id,owned) VALUES(1,'gog','1423049311',1)")
  retireDemoSources()
  const games = parseOwnedGames({ game_count: 1, games: [{ appid: 42, name: 'Real' }] })
  importOwnedSteamGames(games)
  importSteamLibrary('/local')
  importOwnedSteamGames([])
  assert.deepEqual(getGames().map(g => g.title), ['Cyberpunk 2077', 'Real'])
  assert.equal(getGames()[0].installed, 0)
  assert.deepEqual(getGameDetails(1).sources.map(s => s.store), ['gog'])
  importOwnedSteamGames([...games, { appId: '1091500', name: 'Cyberpunk 2077' }])
  assert.equal(getGames()[0].installed, 1)
  assert.equal(getGameDetails(1).sources.length, 2)
})

test('EA imports local base games once without treating them as installed or importing DLC', () => {
  const { parseEaLibrary, syncEa } = require('../electron/services/ea-service.cjs')
  const log = ['getGameStatusV2) offerId=[A] slug=[skate]',
    'requestLicenseRefresh) offerId=[A]',
    'sendInstallStatus) signal to SPA: [{"offerId":"A","isBaseGame":true,"masterTitleId":16382151,"gameStatus":{"externalSource":"EA"}}]',
    'sendInstallStatus) signal to SPA: [{'].join('\n')
  assert.deepEqual(parseEaLibrary(log.replace('true','false')), [])
  assert.deepEqual(parseEaLibrary(log.replace('requestLicenseRefresh','lookup')), [])
  const library = parseEaLibrary(log)
  const sync = () => syncEa({ scanInstalledGames: () => [], library })
  assert.equal(sync().added, 1)
  assert.equal(sync().added, 0)
  assert.equal(getGames().find(game => game.title === 'skate.').installed, 0)
})
