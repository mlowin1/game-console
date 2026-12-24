const { readFile } = require('node:fs/promises')
const { execFile } = require('node:child_process')
const detectVirt = require('node:util').promisify(execFile)

// Probe once at startup. Some desktop sessions cannot read DMI or run systemd tools.
async function detectVMware(run = detectVirt, read = readFile) {
  try {
    const { stdout } = await run('systemd-detect-virt', ['--vm'], { timeout: 1500 })
    if (stdout.trim() === 'vmware') return true
  } catch { /* Bare metal also returns a nonzero exit code. */ }
  for (const key of ['sys_vendor', 'product_name']) {
    try {
      if (/vmware/i.test(await read('/sys/class/dmi/id/' + key, 'utf8'))) return true
    } catch { /* Try the other identifier. */ }
  }
  return false
}

// Only count consecutive idle time reported by a responsive, focused renderer.
const intervals = [0, 15, 30, 60, 120]

function createPowerPolicy({ db, busy, focused, suspend, blocker, vmware = false, now = Date.now }) {
  const stored = Number(db.prepare("SELECT value FROM app_settings WHERE key='idle_sleep_minutes'").get()?.value)
  let minutes = !vmware && intervals.includes(stored) ? stored : 0
  let last = now()
  let previous = last
  let warning = false
  let pending = false
  let paused = false
  let generation = 0
  let handle
  let failed = false

  function reset() {
    last = previous = now()
    warning = false
    generation++
  }

  function configure(value) {
    if (value !== undefined) {
      if (vmware) throw Error('Automatic sleep is disabled in VMware')
      if (!intervals.includes(value)) throw Error('Unsupported sleep timer')
      db.prepare("INSERT OR REPLACE INTO app_settings(key,value) VALUES ('idle_sleep_minutes',?)").run(String(value))
      minutes = value
      failed = false
      reset()
    }
    return { minutes, failed, vmware }
  }

  function protect() {
    const working = busy()
    if (working) reset()
    if (working && handle === undefined) handle = blocker.start('prevent-app-suspension')
    if (!working) release()
  }

  function release() {
    if (handle !== undefined) blocker.stop(handle)
    handle = undefined
  }

  async function poll() {
    const time = now()
    // Never catch up on missed ticks after an OS sleep, renderer stall or clock jump.
    if (pending || paused || !minutes || failed || !focused() ||
        time - previous > 8000 || time < previous) {
      reset()
      return 0
    }
    previous = time
    const remaining = minutes * 60000 - (time - last)
    if (remaining > 60000) return 0
    if (busy()) { reset(); return 0 }
    if (remaining > 0) {
      warning = true
      return Math.ceil(remaining / 1000)
    }
    if (!warning) { reset(); return 0 }
    const ticket = generation
    const valid = () => ticket === generation && focused() && !paused
    pending = true
    try {
      await suspend(valid)
    } catch {
      if (valid() && !busy()) failed = true
    } finally {
      pending = false
      reset()
    }
    return failed ? -1 : 0
  }

  return { configure, reset, poll, protect, release,
    pause() { paused = true; reset(); release() },
    resume() { paused = false; reset() },
    warning: () => warning }
}
module.exports = { createPowerPolicy, detectVMware }
