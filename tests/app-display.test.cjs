const test = require('node:test')
const assert = require('node:assert/strict')
const { appDisplay } = require('../electron/services/app-display.cjs')

test('only child apps use X11 on a mixed desktop', () => {
  const env = { DISPLAY: ':0', WAYLAND_DISPLAY: 'wayland-0' }
  const launch = appDisplay(env)
  assert.equal(env.WAYLAND_DISPLAY, 'wayland-0')
  assert.equal(launch.env.WAYLAND_DISPLAY, undefined)
  assert.equal(launch.env.QT_QPA_PLATFORM, 'xcb')
  assert.deepEqual(launch.electron, ['--ozone-platform=x11'])
  assert.ok(launch.flatpak.includes('--nosocket=wayland'))
  assert.ok(launch.flatpak.includes('--socket=x11'))
})

test('Wayland-only desktops retain their native environment', () => {
  const env = { WAYLAND_DISPLAY: 'wayland-0' }
  assert.deepEqual(appDisplay(env), { env, electron: [], flatpak: [] })
})
