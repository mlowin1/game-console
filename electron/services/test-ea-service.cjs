const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const test = require('node:test')

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'finalform-ea-test-'))
process.env.LAUNCHER_DB_PATH = path.join(dir, 'test.db')

const { getDatabase } = require('../database/db.cjs')
const { parseInstallerData, scanInstalledGames } = require('../integrations/ea/ea-app.cjs')
const { setEaPlayEnabled, syncEa, getEaInstallStatus } = require('./ea-service.cjs')

const XML = `<DiPManifest version="4.0"><contentIDs><contentID>71587</contentID></contentIDs>
<gameTitles><gameTitle locale="de_DE">Titanfall Zwei</gameTitle><gameTitle locale="en_US">Titanfall 2</gameTitle></gameTitles>
<runtime><launcher><filePath>[HKEY_LOCAL_MACHINE\\SOFTWARE\\X]\\Titanfall2.exe</filePath></launcher></runtime></DiPManifest>`

test('parses installerdata.xml', () => {
  assert.deepEqual(parseInstallerData(XML), { contentIds: ['71587'], title: 'Titanfall 2', executable: 'Titanfall2.exe' })
  assert.equal(parseInstallerData('<nothing/>'), null)
})

function makePrefix() {
  const prefix = fs.mkdtempSync(path.join(dir, 'prefix-'))
  const installer = path.join(prefix, 'drive_c', 'Program Files', 'EA Games', 'Titanfall2', '__Installer')
  fs.mkdirSync(installer, { recursive: true })
  fs.writeFileSync(path.join(installer, 'installerdata.xml'), XML)
  return prefix
}

test('scans installed games from a prefix', () => {
  const games = scanInstalledGames(makePrefix())
  assert.equal(games.length, 1)
  assert.equal(games[0].title, 'Titanfall 2')
})

test('sync imports installed games and honours the EA Play toggle', () => {
  const prefix = makePrefix()
  const scan = () => scanInstalledGames(prefix)
  const db = getDatabase()

  let result = syncEa({ scanInstalledGames: scan })
  assert.equal(result.installed, 1)
  const owned = () => db.prepare("SELECT COUNT(*) AS n FROM game_sources WHERE store = 'ea' AND owned = 1").get().n
  assert.equal(owned(), 1)

  setEaPlayEnabled(true)
  result = syncEa({ scanInstalledGames: scan })
  assert.ok(owned() > 1)
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM games WHERE title = 'Titanfall 2'").get().n, 1)

  setEaPlayEnabled(false)
  syncEa({ scanInstalledGames: scan })
  assert.equal(owned(), 1)
  assert.equal(getEaInstallStatus('playlist:unravel').state, 'not_installed')
})
