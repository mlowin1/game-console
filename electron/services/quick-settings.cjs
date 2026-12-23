const { execFile } = require('node:child_process')
const { promisify } = require('node:util')
const fs = require('node:fs/promises')
const exec = promisify(execFile)
const sink = '@DEFAULT_AUDIO_SINK@'
const modes = ['balanced', 'power-saver', 'performance']

async function command(file, args) {
  const { stdout } = await exec(file, args, {
    timeout: 5000, env: { ...process.env, LC_ALL: 'C' }
  })
  return stdout.trim()
}

async function battery() {
  const root = '/sys/class/power_supply'
  const device = (await fs.readdir(root)).find(name => name.startsWith('ps-controller-battery-'))
  if (!device) return null
  const level = Number(await fs.readFile(root + '/' + device + '/capacity', 'utf8'))
  return Number.isFinite(level) ? level : null
}

function parseOutputs(text, detail) {
  const current = detail.match(/^\s*id (\d+),/m)?.[1]
  const section = text.split('Sinks:')[1]?.split('Sources:')[0] || ''
  const outputs = [...section.matchAll(/^.*?(\*?)\s*(\d+)\.\s+(.+?)(?:\s+\[vol:.*)?\s*$/gm)]
    .map(([, star, id, label]) => ({ id, label, active: current ? current === id : !!star }))
  // WirePlumber can put split controller speakers under Filters, outside Sinks.
  const description = detail.match(/node\.description = "([^"]+)"/)?.[1]
  for (const [, id, label] of text.matchAll(/(\d+)\.\s+(.+?)\s+\[Audio\/Sink\]/g)) {
    if (!outputs.some(out => out.id === id)) outputs.push({ id, label, active: id === current })
  }
  if (current && description && !outputs.some(out => out.active)) {
    outputs.push({ id: current, label: description, active: true })
  }
  return outputs
}

function createQuickSettings(busy, run = command, readBattery = battery) {
  const read = (file, ...args) => run(file, args).catch(() => '')
  async function snapshot() {
    const [volume, devices, detail, network, mode, available, level] = await Promise.all([
      read('wpctl', 'get-volume', sink), read('wpctl', 'status'), read('wpctl', 'inspect', sink),
      read('nmcli', '-t', '-f', 'TYPE,STATE', 'device'), read('powerprofilesctl', 'get'),
      read('powerprofilesctl', 'list'), readBattery().catch(() => null)
    ])
    const value = volume.match(/Volume:\s*([\d.]+)/)
    const outputs = parseOutputs(devices, detail)
    await Promise.all(outputs.filter(out => out.label.startsWith('alsa_output.')).map(async out => {
      const info = out.active ? detail : await read('wpctl', 'inspect', out.id)
      out.label = info.match(/node\.description = "([^"]+)"/)?.[1] || out.label
    }))
    return {
      volume: value ? Math.round(Number(value[1]) * 100) : null,
      muted: volume.includes('MUTED'),
      outputs,
      network: network.split('\n').filter(line => /:connected$/.test(line))
        .map(line => line.split(':')[0]).filter(type => type !== 'loopback'),
      mode, modes: modes.filter(name => available.includes(name + ':')), battery: level
    }
  }

  async function apply(action, value) {
    if (action === 'volume' && Number.isInteger(value) && value >= 0 && value <= 100) {
      await run('wpctl', ['set-volume', sink, value + '%'])
    } else if (action === 'mute') {
      await run('wpctl', ['set-mute', sink, 'toggle'])
    } else if (action === 'output' && (await snapshot()).outputs.some(out => out.id === value)) {
      await run('wpctl', ['set-default', value])
    } else if (action === 'mode' && modes.includes(value) && (await snapshot()).modes.includes(value)) {
      await run('powerprofilesctl', ['set', value])
    } else if (action === 'power' && ['suspend', 'reboot', 'poweroff'].includes(value)) {
      if (busy()) throw new Error('Finish games and transfers before using power controls.')
      await run('systemctl', ['--no-ask-password', value])
    } else throw new Error('Unavailable setting')
    return snapshot()
  }
  return { snapshot, apply }
}

module.exports = { createQuickSettings }
