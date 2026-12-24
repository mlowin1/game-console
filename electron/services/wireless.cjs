const { execFile } = require('node:child_process')
const path = require('node:path')

const actions = ['read', 'scan', 'on', 'off', 'connect', 'disconnect', 'pair', 'forget']
let writing = false

async function wireless(request, execute = execFile) {
  const { kind, action, id = '', password = '' } = request || {}
  if (!['wifi', 'bluetooth'].includes(kind) || !actions.includes(action) ||
      typeof id !== 'string' || id.length > 512 ||
      typeof password !== 'string' || password.length > 64 || password.includes('\0') ||
      (password && (kind !== 'wifi' || action !== 'connect')) ||
      (action === 'pair' && kind !== 'bluetooth') ||
      Boolean(id) !== ['pair', 'connect', 'disconnect', 'forget'].includes(action)) {
    throw Error('Invalid wireless request')
  }
  if (writing) return { error: 'Another wireless action is in progress. Refresh shortly.' }
  const write = action !== 'read'
  if (write) writing = true
  try {
    return await new Promise(resolve => {
      const child = execute('python3', [path.join(__dirname, 'wireless.py')],
        { timeout: action === 'pair' ? 65000 : 35000, maxBuffer: 512 * 1024 },
        (error, stdout) => {
          if (!error) {
            try { return resolve(JSON.parse(stdout)) } catch { /* generic error below */ }
          }
          resolve({ error: 'Wireless service unavailable. Check Linux services and try again.' })
        })
      child.stdin.on('error', () => {})
      child.stdin.end(JSON.stringify({ kind, action, id, password }))
    })
  } finally { if (write) writing = false }
}
module.exports = { wireless }
