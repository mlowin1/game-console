const test = require('node:test')
const assert = require('node:assert/strict')
const { collectStats, operationStats, createSampler } = require('../electron/services/transfer-stats.cjs')

test('Epic and GOG use network bytes and raw speed regardless of chunk boundaries', () => {
  for (const marker of ['-', '=']) {
    const op = {}
    const log = marker + ' Progress: 25.00 2097152/8388608, Running for: 00:00:01, ETA: 01:02:03\n' +
      marker + ' Downloaded: 1.50 MiB, Written: 2.00 MiB\n + Download\t- 1.25 MiB/s (raw) / 8.00 MiB/s (decompressed)'
    for (const char of log) collectStats(op,char,0)
    assert.equal(op.received,1572864)
    assert.deepEqual(operationStats(op,1), {bytesPerSecond:1310720,etaSeconds:3723})
    collectStats(op,'Disk - 1.00 MiB/s (write)',10000)
    assert.deepEqual(operationStats(op,15000),{})
    collectStats(op,'Download - 0.00 MiB/s (raw)',16000)
    assert.deepEqual(operationStats(op,16001),{})
  }
})

test('Steam speed is isolated per game and clears on reset, stall or staging', () => {
  let time = 0
  const sample = createSampler(() => time)
  const row = (source_id,downloadedBytes) => ({source_id,store:'steam',state:'downloading',phase:'Downloading',downloadedBytes,totalBytes:10000})
  assert.equal(sample([row(1,500),row(2,1000)])[0].bytesPerSecond,undefined)
  time = 2500
  const [a,b] = sample([row(1,3000),row(2,6000)])
  assert.equal(a.bytesPerSecond,1000)
  assert.equal(a.etaSeconds,7)
  assert.equal(b.bytesPerSecond,2000)
  time = 5000
  assert.equal(sample([row(1,100),{...row(2,7000),phase:'Staging files'}])[0].bytesPerSecond,undefined)
  time = 8000
  assert.equal(sample([row(1,3100),row(2,8000)])[1].bytesPerSecond,undefined)
  time = 24000
  assert.equal(sample([row(1,3100)])[0].etaSeconds,undefined)
})

test('Steam updates restart sampling after pauses and build changes', () => {
  let now = 0
  const sample = createSampler(() => now)
  const update = (done, more = {}) => {
    now += 4000
    return sample([{ appId:'42',targetBuild:'9',state:'Updating',downloadedBytes:done,totalBytes:1000,...more }])[0]
  }
  update(0)
  assert.equal(update(400).etaSeconds,6)
  assert.equal(update(450,{paused:true}).bytesPerSecond,undefined)
  assert.equal(update(500).bytesPerSecond,undefined)
  assert.equal(update(600,{targetBuild:'10'}).bytesPerSecond,undefined)
})
