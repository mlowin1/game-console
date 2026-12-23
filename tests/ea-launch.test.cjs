const test = require('node:test')
const assert = require('node:assert/strict')
const app = require('../electron/integrations/ea/ea-app.cjs')
const { launchEa, requestEaInstall } = require('../electron/services/ea-service.cjs')

test('EA launches Galaxy of Heroes by content ID and opens the library for downloads', async t => {
  const links = []
  t.mock.method(app, 'openEaApp', async link => {
    links.push(link)
    return { success: false, error: 'Test only' }
  })
  await launchEa('195217|SWGoH.exe')
  await requestEaInstall('195217')
  await launchEa('123|other.exe')
  assert.deepEqual(links, [
    'origin2://game/launch?offerIds=195217&autoDownload=0',
    'origin2://library/open',
    'origin2://game/launch?offerIds=123&autoDownload=0',
  ])
})
