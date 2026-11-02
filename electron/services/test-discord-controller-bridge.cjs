const assert = require('node:assert/strict')
const test = require('node:test')
const { createDiscordControllerBridge } = require('./discord-controller-bridge.cjs')

function setup({ focused = false, running = true } = {}) {
  const pressed = []
  let menu = 0
  const bridge = createDiscordControllerBridge({
    isLauncherFocused: () => focused,
    isDiscordRunningImpl: async () => running,
    injector: { press: (key) => pressed.push(key), stop() {} },
    onMenu: () => { menu += 1 },
  })
  return { bridge, pressed, menuCount: () => menu }
}

test('maps controller commands to keys while Discord has focus', async () => {
  const { bridge, pressed } = setup()
  for (const command of ['up', 'down', 'left', 'right', 'select', 'back']) {
    assert.equal(await bridge.handleCommand(command), true)
  }
  assert.deepEqual(pressed, ['shift+tab', 'tab', 'shift+tab', 'tab', 'enter', 'escape'])
})

test('menu returns to the launcher', async () => {
  const { bridge, pressed, menuCount } = setup()
  assert.equal(await bridge.handleCommand('menu'), true)
  assert.equal(menuCount(), 1)
  assert.deepEqual(pressed, [])
})

test('ignores commands when launcher is focused or Discord is not running', async () => {
  for (const options of [{ focused: true }, { running: false }]) {
    const { bridge, pressed } = setup(options)
    assert.equal(await bridge.handleCommand('select'), false)
    assert.deepEqual(pressed, [])
  }
})
