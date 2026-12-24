const { execFile } = require('node:child_process')
const { promisify } = require('node:util')
const fs = require('node:fs/promises')
const exec = promisify(execFile)
const sink = '@DEFAULT_AUDIO_SINK@'
const source = '@DEFAULT_AUDIO_SOURCE@'
const modes = ['balanced', 'power-saver', 'performance']

async function command(file, args) {
  const { stdout } = await exec(file, args, {
    timeout: file === 'gdbus' ? 65000 : 5000, env: { ...process.env, LC_ALL: 'C' }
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

function parseOutputs(text, detail, input = false) {
  const current = detail.match(/^\s*id (\d+),/m)?.[1]
  const section = input
    ? text.split('Sources:')[1]?.split(/Filters:|Streams:|Video/)[0] || ''
    : text.split('Sinks:')[1]?.split('Sources:')[0] || ''
  const outputs = [...section.matchAll(/^.*?(\*?)\s*(\d+)\.\s+(.+?)(?:\s+\[vol:.*)?\s*$/gm)]
    .map(([, star, id, label]) => ({ id, label, active: current ? current === id : !!star }))
  // WirePlumber can put split controller speakers under Filters, outside Sinks.
  const description = detail.match(/node\.description = "([^"]+)"/)?.[1]
  for (const [, id, label, type] of text.matchAll(/(\d+)\.\s+(.+?)\s+\[Audio\/(Sink|Source)\]/g)) {
    if (type !== (input ? 'Source' : 'Sink')) continue
    if (!outputs.some(out => out.id === id)) outputs.push({ id, label, active: id === current })
  }
  if (current && description && !outputs.some(out => out.active)) {
    outputs.push({ id: current, label: description, active: true })
  }
  return outputs
}

function createQuickSettings({ busy, vmware = false }, run = command, readBattery = battery) {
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

  const methods = { suspend: 'Suspend', reboot: 'Reboot', poweroff: 'PowerOff' }
  const login = ['--system', 'call', 'org.freedesktop.login1',
    '/org/freedesktop/login1', 'org.freedesktop.login1.Manager']
  const permitted = async method => !(vmware && method === 'Suspend') &&
    (await read('busctl', ...login, 'Can' + method)).trim() === 's "yes"'
  async function capabilities() {
    return Object.fromEntries(await Promise.all(Object.entries(methods).map(async ([key, method]) =>
      [key, await permitted(method)])))
  }
  let dispatching = false
  async function apply(action, value, allowed = () => true) {
    if (action === 'volume' && Number.isInteger(value) && value >= 0 && value <= 100) {
      await run('wpctl', ['set-volume', sink, value + '%'])
    } else if (action === 'mute') {
      await run('wpctl', ['set-mute', sink, 'toggle'])
    } else if (action === 'output' && (await snapshot()).outputs.some(out => out.id === value)) {
      await run('wpctl', ['set-default', value])
    } else if (action === 'mode' && modes.includes(value) && (await snapshot()).modes.includes(value)) {
      await run('powerprofilesctl', ['set', value])
    } else if (action === 'power' && ['suspend', 'reboot', 'poweroff'].includes(value)) {
      if (vmware && value === 'suspend') throw Error('Sleep is disabled in VMware')
      if (busy()) throw Error('Finish games and transfers before using power controls.')
      if (dispatching) throw Error('Power request already in progress')
      dispatching = true
      try {
        const method = methods[value]
        if (!await permitted(method)) throw Error('Power permission unavailable')
        if (!allowed()) throw Error('Power request cancelled')
        if (busy()) throw Error('Finish games and transfers before using power controls.')
        // The controller dialog is the confirmation. Never open an agent or retry.
        await run('busctl', [...login, method, 'b', 'false'])
      } finally { dispatching = false }
    } else throw new Error('Unavailable setting')
    return snapshot()
  }
  async function audio(action, value) {
    if (action === 'input') {
      if (!(await audio('read')).inputs.some(item => item.id === value)) throw Error('Invalid input')
      await run('wpctl', ['set-default', value])
    } else if (action === 'gain' && Number.isInteger(value) && value >= 0 && value <= 100) {
      await run('wpctl', ['set-volume', source, value + '%'])
    } else if (action === 'micMute') {
      await run('wpctl', ['set-mute', source, 'toggle'])
    } else if (['output', 'volume', 'mute'].includes(action)) {
      await apply(action, value)
    } else if (action !== 'read') throw Error('Invalid audio control')
    const [status, devices, detail, level] = await Promise.all([snapshot(), read('wpctl', 'status'),
      read('wpctl', 'inspect', source), read('wpctl', 'get-volume', source)])
    const inputs = parseOutputs(devices, detail, true)
    await Promise.all(inputs.filter(item => item.label.startsWith('alsa_input.')).map(async item => {
      const info = item.active ? detail : await read('wpctl', 'inspect', item.id)
      item.label = info.match(/node\.description = "([^"]+)"/)?.[1] || item.label
    }))
    const gain = level.match(/Volume:\s*([\d.]+)/)
    return { ...status, inputs, gain: gain ? Math.round(Number(gain[1]) * 100) : null,
      micMuted: level.includes('MUTED') }
  }
  return { snapshot, apply, audio, capabilities }
}

module.exports = { createQuickSettings }
