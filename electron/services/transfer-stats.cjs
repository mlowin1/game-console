const { performance } = require('node:perf_hooks')
const clock = () => performance.now()
const windowMs = 15000

// Legendary and gogdl both emit a block ending in a raw and a decompressed
// rate. Consume each raw reading once, even across split writes.
function collectStats(operation, chunk, now = clock()) {
  const text = ((operation.statsTail || '') + chunk.toString()).slice(-8192)
  const match = [...text.matchAll(/Download\s*-\s*(\d+(?:\.\d+)?) MiB\/s \(raw\)/g)].at(-1)
  if (!match) {
    operation.statsTail = text
    return
  }
  const block = text.slice(0, match.index)
  const eta = [...block.matchAll(/ETA:\s*(\d+):([0-5]\d):([0-5]\d)/g)].at(-1)
  const amount = [...block.matchAll(/Downloaded:\s*(\d+(?:\.\d+)?) MiB/g)].at(-1)
  operation.statsTail = text.slice(match.index + match[0].length)
  operation.measuredAt = now
  operation.rate = Math.round(Number(match[1]) * 1048576)
  operation.seconds = eta ? Number(eta[1]) * 3600 + Number(eta[2]) * 60 + Number(eta[3]) : 0
  if (amount) operation.received = Math.round(Number(amount[1]) * 1048576)
}

function operationStats(op, now = clock()) {
  if (!op || op.finished || !Number.isFinite(op.measuredAt) || now - op.measuredAt >= windowMs ||
      !Number.isFinite(op.rate) || op.rate <= 0) return {}
  return { bytesPerSecond: op.rate, etaSeconds: Number.isFinite(op.seconds) && op.seconds > 0 ? op.seconds : undefined }
}

// Steam manifests provide byte counters, sometimes unchanged across polls.
// Estimate over recent samples only. A new build, reset or pause starts fresh.
function createSampler(now = clock) {
  const history = new Map()
  return function sample(rows) {
    const time = now()
    const active = new Set()
    const result = rows.map(row => {
      const { downloadedBytes: done, totalBytes: total } = row
      if (row.store && row.store !== 'steam') return row
      if (!(row.state === 'Updating' || (row.state === 'downloading' && row.phase === 'Downloading')) ||
          row.unavailable || row.paused || (row.stateFlags & 512) ||
          !Number.isFinite(done) || !Number.isFinite(total) || done < 0 || done >= total) return row
      const key = JSON.stringify([row.source_id, row.appId, row.targetBuild, total])
      active.add(key)
      const samples = history.get(key) || []
      if (done < samples.at(-1)?.done) samples.length = 0
      while (samples.length && time - samples[0].time > windowMs) samples.shift()
      if (!samples.length || time - samples.at(-1).time >= 500) samples.push({ time, done })
      history.set(key, samples)
      const elapsed = time - samples[0].time
      const delta = done - samples[0].done
      if (elapsed < 2000 || delta <= 0) return row
      const rate = delta * 1000 / elapsed
      return { ...row, bytesPerSecond: rate, etaSeconds: Math.ceil((total - done) / rate) }
    })
    for (const key of history.keys()) if (!active.has(key)) history.delete(key)
    return result
  }
}
module.exports = { collectStats, operationStats, createSampler }
