const { spawn } = require('child_process')
const fs = require('fs')

function launchNative(target, lifecycle = {}, args = [], prefix) {
  if (!target) {
    throw new Error('Native launch target is missing')
  }

  if (!fs.existsSync(target)) {
    throw new Error(`Launch target does not exist: ${target}`)
  }

  const child = spawn(...require('../services/performance.cjs').wrapLaunch(target, args, prefix), {
    detached: true,
    stdio: 'ignore',
  })

  return new Promise((resolve) => {
    child.once('error', (error) => {
      lifecycle.onFailed?.()
      resolve({ success: false, error: error.message })
    })
    child.once('spawn', () => {
      child.unref()
      lifecycle.onStarted?.()
      resolve({ success: true })
    })
    child.once('exit', (code) => {
      if (code === 0) lifecycle.onExited?.()
      else lifecycle.onFailed?.()
    })
  })
}

module.exports = { launchNative }
