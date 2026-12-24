function epicLaunchEnv(appId, env = process.env) {
  const software = (env.FINALFORM_EPIC_SOFTWARE_RENDER_IDS || '').split(',')
    .some(id => id.trim() === String(appId))
  if (!software) return env
  const result = { ...env, LIBGL_ALWAYS_SOFTWARE: '1' }
  // Wine's software renderer can lose its fullscreen surface under nested Xwayland.
  if (env.FINALFORM_SESSION === 'weston' && /^:[0-9]+(\.[0-9]+)?$/.test(env.FINALFORM_PREVIEW_DISPLAY)) {
    result.DISPLAY = env.FINALFORM_PREVIEW_DISPLAY
    delete result.WAYLAND_DISPLAY
    if (env.FINALFORM_PREVIEW_AUTHORITY) result.XAUTHORITY = env.FINALFORM_PREVIEW_AUTHORITY
    else delete result.XAUTHORITY
  }
  return result
}
module.exports = { epicLaunchEnv }
