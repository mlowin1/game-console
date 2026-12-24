const test = require('node:test')
const assert = require('node:assert/strict')
const { epicLaunchEnv } = require('../electron/integrations/epic/launch-env.cjs')

test('only software Epic titles in a nested Weston preview use the host display', () => {
  const env = { FINALFORM_EPIC_SOFTWARE_RENDER_IDS: 'a, b', FINALFORM_SESSION: 'weston',
    FINALFORM_PREVIEW_DISPLAY: ':0', FINALFORM_PREVIEW_AUTHORITY: '/host',
    DISPLAY: ':2', WAYLAND_DISPLAY: 'wayland-1', XAUTHORITY: '/inner' }
  const result = epicLaunchEnv('b', env)
  assert.equal(result.DISPLAY, ':0')
  assert.equal(result.XAUTHORITY, '/host')
  assert.equal(result.WAYLAND_DISPLAY, undefined)
  assert.equal(result.LIBGL_ALWAYS_SOFTWARE, '1')
  assert.equal(env.DISPLAY, ':2')
  assert.equal(epicLaunchEnv('c', env), env)
  assert.equal(epicLaunchEnv('b', { ...env, FINALFORM_SESSION: 'gamescope' }).DISPLAY, ':2')
  assert.equal(epicLaunchEnv('b', { ...env, FINALFORM_PREVIEW_DISPLAY: undefined }).DISPLAY, ':2')
})
