const fs = require('node:fs/promises')
const net = require('node:net')
const exec = require('node:util').promisify(require('node:child_process').execFile)

async function read(file) {
  try { return (await fs.readFile(file, 'utf8')).trim() } catch { return '' }
}
async function entries(dir) {
  try { return await fs.readdir(dir) } catch { return [] }
}

function ticks(stat) {
  const values = stat.split('\n')[0].trim().split(/\s+/).slice(1, 9).map(Number)
  if (values.length < 5 || !values.every(Number.isFinite)) return null
  return { total: values.reduce((a,b) => a+b, 0), idle: values[3] + values[4] }
}
function memory(info) {
  const total = Number(info.match(/^MemTotal:\s+(\d+)/m)?.[1])
  const available = Number(info.match(/^MemAvailable:\s+(\d+)/m)?.[1])
  if (!(total > 0 && available >= 0 && available <= total)) return null
  return { used: (total-available)/1048576, total: total/1048576 }
}
function highest(values, max) {
  const valid = values.filter(v => v !== '' && v != null && Number(v) >= 0 && Number(v) <= max)
  return valid.length ? Math.max(...valid) : null
}

async function sensors() {
  const cpu = [], gpu = [], busy = []
  const root = '/sys/class/hwmon'
  await Promise.all((await entries(root)).filter(dir => /^hwmon\d+$/.test(dir)).map(async dir => {
    const base = root + '/' + dir
    const name = await read(base + '/name')
    const list = /^(coretemp|k10temp|zenpower|cpu_thermal|x86_pkg_temp)$/.test(name) ? cpu
      : /^(amdgpu|nouveau|i915|xe|nvidia)$/.test(name) ? gpu : null
    if (!list) return
    const files = (await entries(base)).filter(f => /^temp\d+_input$/.test(f))
    for (const raw of await Promise.all(files.map(f => read(base + '/' + f))))
      if (Number(raw) > 0) list.push(Number(raw)/1000)
  }))
  for (const card of (await entries('/sys/class/drm')).filter(c => /^card\d+$/.test(c)))
    busy.push(await read('/sys/class/drm/' + card + '/device/gpu_busy_percent'))
  if ((await entries('/proc/driver/nvidia/gpus')).length) {
    try {
      const { stdout } = await exec('/usr/bin/nvidia-smi',
        ['--query-gpu=utilization.gpu,temperature.gpu','--format=csv,noheader,nounits'], { timeout: 800 })
      for (const line of stdout.trim().split('\n')) {
        const [load, temp] = line.split(/,\s*/)
        busy.push(load)
        gpu.push(temp)
      }
    } catch { /* Sensor access varies by driver. */ }
  }
  return { cpuTemp: highest(cpu, 150), gpuTemp: highest(gpu, 150), gpu: highest(busy, 100) }
}

function createMonitor({ readFile = read, hardware = sensors } = {}) {
  let last
  return async () => {
    const [stat, info, metrics] = await Promise.all([readFile('/proc/stat'), readFile('/proc/meminfo'), hardware()])
    const next = ticks(stat)
    let cpu = null
    if (last && next && next.total > last.total && next.idle >= last.idle)
      cpu = Math.max(0, Math.round(100 * (1 - (next.idle-last.idle)/(next.total-last.total))))
    last = next
    return { ...metrics, cpu, ram: memory(info) }
  }
}

// Only contact this edition's MangoHud abstract Linux socket. No renderer-supplied addresses.
function toggleHud(name) {
  if (!/^finalform-\d+-\d+$/.test(name)) return Promise.resolve(false)
  return new Promise(resolve => {
    const socket = net.createConnection({ path: '\0' + name })
    let greeting = ''
    const timer = setTimeout(() => done(false), 1200)
    function done(ok) {
      clearTimeout(timer)
      socket.destroy()
      resolve(ok)
    }
    socket.on('error', () => done(false))
    socket.on('data', chunk => {
      greeting += chunk
      if (greeting.length > 2048) return done(false)
      if (greeting.startsWith(':MangoHudControlVersion=1;')) {
        socket.removeAllListeners('data')
        socket.write(':hud;', error => done(!error))
      }
    })
  })
}

module.exports = { createMonitor, toggleHud }
