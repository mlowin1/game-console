const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

test('a partial Steam manifest survives library sync without becoming playable', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ff-manifest-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  process.env.LAUNCHER_DB_PATH = path.join(root, 'fixture.db')
  const { getDatabase } = require('../electron/database/db.cjs')
  const db = getDatabase()
  t.after(() => db.close())
  const { importSteamLibrary } = require('../electron/integrations/steam/importer.cjs')
  const service = require('../electron/services/steam-service.cjs')
  t.mock.method(service, 'findSteamRoot', () => root)
  const { getDownloadTasks } = require('../electron/services/game-install-service.cjs')
  fs.mkdirSync(path.join(root, 'steamapps'))
  function manifest(flags) {
    fs.writeFileSync(path.join(root, 'steamapps', 'appmanifest_123.acf'), `"AppState"
{
  "appid" "123"
  "name" "Fixture"
  "installdir" "Fixture"
  "StateFlags" "${flags}"
  "buildid" "100"
  "TargetBuildID" "101"
  "BytesDownloaded" "512"
  "BytesToDownload" "2048"
}`)
  }
  manifest(1024)
  importSteamLibrary(root)
  const [task] = await getDownloadTasks()
  assert.equal(task.progress, 25)
  assert.equal(task.phase, 'Downloading')
  importSteamLibrary(root)
  assert.notEqual(db.prepare('SELECT install_state FROM installations').get().install_state, 'installed')
  manifest(4)
  assert.equal((await getDownloadTasks())[0].state, 'installed')
  const row = db.prepare('SELECT * FROM installations').get()
  assert.equal(row.launch_target, 'steam://rungameid/123')
  assert.equal(row.install_path, path.join(root, 'steamapps/common/Fixture'))
  const { getSteamUpdates } = require('../electron/services/steam-install-status-service.cjs')
  assert.deepEqual(getSteamUpdates().updates, [])
  manifest(518)
  importSteamLibrary(root)
  assert.deepEqual(await getDownloadTasks(), [])
  assert.deepEqual(getSteamUpdates().updates, [{ id: 1, title: 'Fixture', appId: '123', targetBuild: '101', active: false,
    paused: true, downloadedBytes: 512, totalBytes: 2048 }])
  db.exec('UPDATE game_sources SET owned = 0')
  assert.deepEqual(getSteamUpdates().updates, [])
})
