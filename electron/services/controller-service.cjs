const fs = require('node:fs')
const path = require('node:path')
const { getControllerMapping } = require('../controllers/mappings.cjs')

const INPUT = '/dev/input'
const BY_ID = path.join(INPUT, 'by-id')
const DISCOVERY_INTERVAL = 1000
const REPEAT_DELAY = 300
const REPEAT_INTERVAL = 110

// Prefer stable names. Bluetooth and VM devices may only have a jsN node.
function discoverControllers(io = fs) {
  const devices = new Map()
  let denied = false
  function read(fn, fallback) {
    try {
      return fn()
    } catch (error) {
      if (['EACCES', 'EPERM'].includes(error.code)) denied = true
      return fallback
    }
  }
  function add(file, name) {
    const real = read(() => io.realpathSync(file), null)
    if (!real || !/^js\d+$/.test(path.basename(real))) return
    const mapping = getControllerMapping(name)
    if (!devices.has(real) || devices.get(real).mapping.id === 'generic') {
      devices.set(real, { file, mapping })
    }
  }
  for (const name of read(() => io.readdirSync(BY_ID), [])) {
    if (name.endsWith('-joystick') && !name.endsWith('-event-joystick')) {
      add(path.join(BY_ID, name), name)
    }
  }
  for (const node of read(() => io.readdirSync(INPUT), [])) {
    if (!/^js\d+$/.test(node)) continue
    const name = read(() => io.readFileSync('/sys/class/input/' + node + '/device/name', 'utf8'), '')
    add(path.join(INPUT, node), name)
  }
  const supported = [...devices.values()].filter(d => d.mapping.id !== 'generic')
  return { supported, status: denied ? 'denied' : devices.size ? 'unsupported' : 'disconnected' }
}

function findController() {
  return discoverControllers().supported[0]?.file ?? null
}

function createInput(mapping, emit, onAxis) {
  const buttons = new Set()
  const held = new Map()
  const repeats = new Map()
  const blocked = new Set()
  const axes = new Map([
    [mapping.axes.leftStickX, ['left', 'right', 16000, 8000]],
    [mapping.axes.leftStickY, ['up', 'down', 16000, 8000]],
    [mapping.axes.rightStickY, ['scrollUp', 'scrollDown', 12000, 8000]],
    [mapping.axes.dpadX, ['left', 'right', 1, 0]],
    [mapping.axes.dpadY, ['up', 'down', 1, 0]],
  ])
  let remainder = Buffer.alloc(0)

  function release(axis) {
    const direction = held.get(axis)
    held.delete(axis)
    if (!direction || [...held.values()].includes(direction)) return
    clearTimeout(repeats.get(direction))
    repeats.delete(direction)
  }

  function handleAxis(axis, value, initial) {
    if (!initial && onAxis?.(axis, value)) {
      release(axis)
      return
    }
    const config = axes.get(axis)
    if (!config) return
    const [negative, positive, threshold, neutral] = config
    if (Math.abs(value) <= neutral) {
      blocked.delete(axis)
      release(axis)
      return
    }
    if (initial) {
      release(axis)
      blocked.add(axis)
    }
    if (blocked.has(axis) || Math.abs(value) < threshold) return
    const direction = value < 0 ? negative : positive
    if (held.get(axis) === direction) return
    release(axis)
    held.set(axis, direction)
    if (repeats.has(direction)) return
    function repeat() {
      repeats.set(direction, setTimeout(repeat, REPEAT_INTERVAL))
      emit(direction)
    }
    repeats.set(direction, setTimeout(repeat, REPEAT_DELAY))
    emit(direction)
  }

  return {
    reset() {
      for (const axis of held.keys()) {
        blocked.add(axis)
        release(axis)
      }
    },
    data(chunk) {
      const bytes = remainder.length ? Buffer.concat([remainder, chunk]) : chunk
      let i = 0
      for (; i + 8 <= bytes.length; i += 8) {
        const value = bytes.readInt16LE(i + 4)
        const initial = Boolean(bytes[i + 6] & 0x80)
        const type = bytes[i + 6] & 0x7f
        const number = bytes[i + 7]
        if (type === 2) handleAxis(number, value, initial)
        if (type === 1) {
          if (!value) buttons.delete(number)
          else if (value === 1 && !buttons.has(number)) {
            buttons.add(number)
            const command = mapping.buttons[number]
            if (!initial && command) {
              const chord = mapping.id === 'dualsense' && number === 9 && buttons.has(8)
              emit(command, number, chord)
            }
          }
        }
      }
      remainder = bytes.subarray(i)
    },
  }
}

function startController({
  onCommand, onAxis, onConnected, onDisconnected, onStatus,
  discover = discoverControllers,
  open = file => fs.createReadStream(file, { highWaterMark: 64 }),
} = {}) {
  let active = null
  let stopped = false
  let status = null
  let lastFailure = null

  function report(next) {
    if (status === next) return
    status = next
    onStatus?.(next)
  }

  function scan() {
    if (stopped || active) return
    const { supported, status: fallback } = discover()
    const device = supported.find(d => d.file !== lastFailure) ?? supported[0]
    if (!device) {
      report(fallback)
      return
    }
    const { file, mapping } = device
    const session = { file, connected: false }
    active = session
    const input = createInput(mapping, (command, button, chord) => {
      if (active === session && session.connected) onCommand?.(command, button, chord)
    }, onAxis)
    session.reset = input.reset
    function disconnect(error) {
      if (active !== session) return
      active = null
      input.reset()
      session.stream?.destroy()
      lastFailure = file
      const denied = ['EACCES', 'EPERM'].includes(error?.code)
      report(denied ? 'denied' : 'disconnected')
      if (session.connected) onDisconnected?.()
    }
    try {
      const stream = open(file)
      session.stream = stream
      stream.once('open', () => {
        if (active !== session) return
        session.connected = true
        lastFailure = null
        report('connected')
        onConnected?.(file)
      })
      stream.on('data', chunk => {
        if (active === session && session.connected) input.data(chunk)
      })
      stream.on('error', disconnect)
      stream.once('end', disconnect)
      stream.once('close', disconnect)
    } catch (error) {
      disconnect(error)
    }
  }

  scan()
  const timer = setInterval(scan, DISCOVERY_INTERVAL)
  return {
    stop() {
      stopped = true
      clearInterval(timer)
      const previous = active
      active = null
      previous?.reset()
      previous?.stream?.destroy()
      status = 'disconnected'
    },
    reconnect() {
      if (stopped) return
      const previous = active
      active = null
      previous?.reset()
      previous?.stream?.destroy()
      lastFailure = null
      report('searching')
      scan()
    },
    resetInput() { active?.reset() },
    getStatus() { return status ?? 'searching' },
    getConnectedDevice() { return active?.connected ? active.file : null },
  }
}

module.exports = { findController, startController, discoverControllers }
