const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const { DatabaseSync } = require('node:sqlite')
const { scanStorage } = require('../electron/services/storage.cjs')

test('storage groups drives and sorts owned installs, retaining unknown sizes', async t => {
  const home = await fs.mkdtemp(path.join(os.tmpdir(), 'storage-'))
  t.after(() => fs.rm(home, { recursive: true, force: true }))
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  db.exec(`
    CREATE TABLE installations(game_source_id,install_path,install_state);
    CREATE TABLE game_sources(id,game_id,owned,store);
    CREATE TABLE games(id,title);
    INSERT INTO games VALUES (1,'Example');
  `)
  for (const [id, name] of ['small', 'large folder', 'missing', 'unowned', 'removed'].entries()) {
    const folder = path.join(home, name)
    db.prepare("INSERT INTO game_sources VALUES(?,1,?,'steam')").run(id, Number(id !== 3))
    db.prepare('INSERT INTO installations VALUES(?,?,?)').run(id, folder, id === 4 ? 'not_installed' : 'installed')
    if (id < 2) {
      await fs.mkdir(folder)
      await fs.writeFile(path.join(folder, 'data'), Buffer.alloc(id ? 1048576 : 1024, 5))
    }
  }
  const report = await scanStorage(db, home)
  assert.equal(report.drives.length, 1)
  assert.ok(report.drives[0].total >= report.drives[0].available)
  assert.deepEqual(report.games.map(g => g.sourceId), [1,0,2])
  assert.ok(report.games[0].bytes > 0)
  assert.equal(report.games[2].bytes, null)
})
