const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createQuickSettings } = require('../electron/services/quick-settings.cjs')

function fixture(busy = false) {
  const writes = []
  const service = createQuickSettings({ busy: () => busy }, async (file, args) => {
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
  const result = await createQuickSettings({ busy: () => false }, unavailable, unavailable).snapshot()
  assert.equal(result.volume, null)
  assert.deepEqual(result.outputs, [])
  assert.deepEqual(result.modes, [])
  assert.equal(result.battery, null)
})

test('controller speaker in Filters is selected without including its microphone', async () => {
  const service = createQuickSettings({ busy: () => false }, async (_, args) => {
    if (args[0] === 'status') return 'Filters:\n * 74. alsa_output.speaker [Audio/Sink]\n * 97. mic [Audio/Source]'
    if (args[0] === 'inspect') return 'id 74, type PipeWire:Interface:Node\n * node.description = "Controller speaker"'
    return ''
  }, async () => null)
  assert.deepEqual((await service.snapshot()).outputs, [{ id: '74', label: 'Controller speaker', active: true }])
})

test('sleep and shutdown use noninteractive logind and never retry', async () => {
  const calls = []
  const quick = createQuickSettings({ busy: () => false }, async (file, args) => {
    if (file !== 'busctl') return ''
    if (args.at(-1).startsWith('Can')) return 's "yes"'
    calls.push(args.slice(-3))
    if (args.includes('PowerOff')) throw Error('Cancelled')
    return ''
  }, async () => null)
  await quick.apply('power', 'suspend')
  await assert.rejects(quick.apply('power', 'poweroff'), /Cancelled/)
  assert.deepEqual(calls, [['Suspend', 'b', 'false'], ['PowerOff', 'b', 'false']])
})

test('restart requires noninteractive permission and dispatches once', async () => {
  const calls = []
  let permission = 's "challenge"'
  const service = createQuickSettings({ busy: () => false }, async (file, args) => {
    if (file === 'busctl' && args.at(-1) === 'CanReboot') return permission
    if (['busctl', 'systemctl', 'gdbus'].includes(file)) calls.push([file, ...args.slice(-3)])
    return ''
  }, async () => null)
  await assert.rejects(service.apply('power', 'reboot'), /permission/)
  assert.deepEqual(calls, [])
  permission = 's "yes"'
  await service.apply('power', 'reboot')
  assert.deepEqual(calls, [['busctl', 'Reboot', 'b', 'false']])
})

test('audio isolates split microphones and rejects speaker IDs as inputs', async () => {
  const writes = []
  const quick = createQuickSettings({ busy: () => false }, async (file, args) => {
    if (file !== 'wpctl') return ''
    if (args[0] === 'status') return 'Sinks:\n 54. Speakers\nSources:\n 55. Mic\nFilters:\n 77. Pad [Audio/Sink]\n * 78. Pad mic [Audio/Source]\nStreams:\n 91. Browser'
    if (args[0] === 'inspect') return args[1].includes('SOURCE') ? 'id 78, active' : 'id 54, active'
    if (args[0] === 'get-volume') return args[1].includes('SOURCE') ? 'Volume: 0.55 [MUTED]' : 'Volume: 0.90'
    writes.push(args)
    return ''
  }, async () => null)
  const status = await quick.audio('read')
  assert.deepEqual(status.inputs.map(row => row.id), ['55', '78'])
  assert.equal(status.inputs[1].active, true)
  assert.equal(status.gain, 55)
  assert.equal(status.micMuted, true)
  assert.equal(status.volume, 90)
  await assert.rejects(quick.audio('input', '77'))
  await assert.rejects(quick.audio('gain', 101))
  await assert.rejects(quick.audio('power', 'reboot'))
  await quick.audio('input', '55')
  await quick.audio('gain', 50)
  await quick.audio('micMute')
  assert.deepEqual(writes, [['set-default', '55'], ['set-volume', '@DEFAULT_AUDIO_SOURCE@', '50%'],
    ['set-mute', '@DEFAULT_AUDIO_SOURCE@', 'toggle']])
})

test('new activity cancels a power request while Linux is checking permission', async () => {
  let allowed = true
  const calls = []
  const quick = createQuickSettings({ busy: () => false }, async (file, args) => {
    calls.push(args.at(-1))
    allowed = false
    return 's "yes"'
  })
  await assert.rejects(quick.apply('power', 'suspend', () => allowed), /cancelled/)
  assert.deepEqual(calls, ['CanSuspend'])
})

test('VMware rejects direct sleep requests even when Linux grants every capability', async () => {
  const calls = []
  const quick = createQuickSettings({ busy: () => false, vmware: true }, async (_, args) => {
    calls.push(args.at(-1))
    return 's "yes"'
  })
  assert.deepEqual(await quick.capabilities(), { suspend: false, reboot: true, poweroff: true })
  await assert.rejects(quick.apply('power', 'suspend'), /VMware/)
  assert.deepEqual(calls, ['CanReboot', 'CanPowerOff'])
})
