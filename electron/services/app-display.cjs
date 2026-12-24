// Match the launcher's X11 window activation path without changing the user's desktop.
function appDisplay(env = process.env) {
  if (!env.DISPLAY) return { env, electron: [], flatpak: [] }
  const child = { ...env, QT_QPA_PLATFORM: 'xcb', GDK_BACKEND: 'x11', ELECTRON_OZONE_PLATFORM_HINT: 'x11' }
  delete child.WAYLAND_DISPLAY
  return {
    env: child,
    electron: ['--ozone-platform=x11'],
    flatpak: ['--nosocket=wayland', '--socket=x11', '--env=QT_QPA_PLATFORM=xcb', '--env=GDK_BACKEND=x11']
  }
}
module.exports = { appDisplay }
