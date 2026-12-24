const { spawn } = require('node:child_process')
const { createInterface } = require('node:readline')
const path = require('node:path')

function createDisplay(start = spawn) {
  let pending
  function request(action, id) {
    if (action === 'keep' || action === 'revert') {
      if (!pending?.ready || pending.id !== id) throw Error('Display preview expired')
      pending.ready = false
      pending.child.stdin.end(action + '\n')
      return pending.done
    }
    if (action === 'read' && pending?.ready) return pending.done
    if (pending) throw Error('Display change already in progress')
    const preview = action === 'preview'
    if ((!preview && action !== 'read') ||
        (preview && (typeof id !== 'string' || !id || id.length > 128 || id.includes('\0')))) {
      throw Error('Invalid display action')
    }
    const child = start('python3', [path.join(__dirname, 'display.py'), ...(preview ? [id] : [])],
      { stdio: ['pipe', 'pipe', 'ignore'] })
    let first, finish
    const result = new Promise(resolve => { first = resolve })
    const done = new Promise(resolve => { finish = resolve })
    const job = { child, id, done, ready: false }
    if (preview) pending = job
    child.stdin.on('error', () => {})
    let last
    createInterface({ input: child.stdout }).on('line', line => {
      try {
        const data = JSON.parse(line)
        if (data.pending) {
          job.ready = true
          first(data)
        } else last = data
      } catch { child.stdin.end() }
    })
    child.on('error', () => {})
    child.once('close', () => {
      if (pending === job) pending = null
      const value = last || { error: 'Could not read display settings.' }
      first(value)
      finish(value)
    })
    return result
  }
  return { request }
}
module.exports = { createDisplay }
