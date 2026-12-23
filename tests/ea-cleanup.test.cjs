const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const { registeredCleanup } = require('../electron/integrations/ea/ea-app.cjs')
test('EA cleanup requires the same game and exact registered arguments', t => {
  const prefix = fs.mkdtempSync(fs.realpathSync('/tmp') + '/ea-cleanup-')
  t.after(() => fs.rmSync(prefix, { recursive: true }))
  const drive = prefix + '/drive_c'
  const game = drive + '/Program Files/EA Games/SWGoH'
  const dir = drive + '/Program Files/Common Files/EAInstaller/SWGoH'
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(dir + '/Cleanup.exe', '')
  const header = '[Software\\\\CurrentVersion\\\\Uninstall\\\\Game]'
  const location = '"InstallLocation"=' + JSON.stringify('C:\\Program Files\\EA Games\\SWGoH\\')
  const command = '"UninstallString"=' + JSON.stringify('"C:\\Program Files\\Common Files\\EAInstaller\\SWGoH\\Cleanup.exe" uninstall_game -autologging')
  const write = (...lines) => fs.writeFileSync(prefix + '/system.reg', lines.join('\n'))
  write(header, location, command)
  assert.equal(registeredCleanup(game, prefix), dir + '/Cleanup.exe')
  assert.equal(registeredCleanup(game + '2', prefix), null)
  write(header, location, header, command)
  assert.equal(registeredCleanup(game, prefix), null)
  write(header, location, command + ' extra')
  assert.equal(registeredCleanup(game, prefix), null)
})
