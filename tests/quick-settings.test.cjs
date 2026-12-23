const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createQuickSettings } = require('../electron/services/quick-settings.cjs')

function fixture(busy = false) {
  const writes = []
  const service = createQuickSettings(() => busy, async (file, args) => {
    if (file === 'nmcli') return 'ethernet:connected\nloopback:connected (externally)'
    switch (args[0]) {
      case 'get-volume': return 'Volume: 0.40 [MUTED]'
      case 'status': return 'Audio\n ├─ Sinks:\n │   *  54. Speakers [vol: 0.40]\n │      90. DualSense [vol: 1.00]\n ├─ Sources:\n │ 92. Mic'
      case 'inspect': return 'id 54, type PipeWire:Interface:Node'
      case 'get': return 'balanced'
      case 'list': return '* balanced:\n  power-saver:'
      default: writes.push([file, ...args]); return ''
    }
  }, async () => 75)
  return { service, writes }
}

test('quick controls read available output devices, network, battery and modes', async () => {
  const { service } = fixture()
  assert.deepEqual(await service.snapshot(), {
    volume: 40, muted: true, network: ['ethernet'], battery: 75,
    mode: 'balanced', modes: ['balanced', 'power-saver'],
    outputs: [{ id: '54', label: 'Speakers', active: true }, { id: '90', label: 'DualSense', active: false }]
  })
})

test('only validated devices and values can change settings', async () => {
  const { service, writes } = fixture()
  for (const [key, value] of [['volume', 101], ['output', '92'], ['mode', 'performance'], ['power', 'halt'], ['other', '']]) {
    await assert.rejects(service.apply(key, value), /Unavailable/)
  }
  await service.apply('volume', 45)
  await service.apply('output', '90')
  await service.apply('mode', 'power-saver')
  assert.deepEqual(writes, [
    ['wpctl', 'set-volume', '@DEFAULT_AUDIO_SINK@', '45%'],
    ['wpctl', 'set-default', '90'],
    ['powerprofilesctl', 'set', 'power-saver']
  ])
})

test('power actions are blocked while the console is busy', async () => {
  const { service, writes } = fixture(true)
  for (const power of ['reboot', 'poweroff', 'suspend']) {
    await assert.rejects(service.apply('power', power), /Finish games/)
  }
  assert.deepEqual(writes, [])
})

test('missing Linux utilities do not prevent opening quick settings', async () => {
  const unavailable = async () => { throw new Error('Unavailable') }
  const result = await createQuickSettings(() => false, unavailable, unavailable).snapshot()
  assert.equal(result.volume, null)
  assert.deepEqual(result.outputs, [])
  assert.deepEqual(result.modes, [])
  assert.equal(result.battery, null)
})

test('controller speaker in Filters is selected without including its microphone', async () => {
  const service = createQuickSettings(() => false, async (_, args) => {
    if (args[0] === 'status') return 'Filters:\n * 74. alsa_output.speaker [Audio/Sink]\n * 97. mic [Audio/Source]'
    if (args[0] === 'inspect') return 'id 74, type PipeWire:Interface:Node\n * node.description = "Controller speaker"'
    return ''
  }, async () => null)
  assert.deepEqual((await service.snapshot()).outputs, [{ id: '74', label: 'Controller speaker', active: true }])
})
