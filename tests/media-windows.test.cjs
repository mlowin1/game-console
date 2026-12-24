const { test } = require('node:test')
const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const { createMediaWindows } = require('../electron/services/media-windows.cjs')
const { STREAMING_SERVICES } = require('../electron/services/media-service.cjs')

test('every browser tile reuses its own window after returning to FinalForm', async () => {
  const windows = []
  let active
  class Window extends EventEmitter {
    constructor(options) {
      super()
      windows.push(this)
      this.partition = options.webPreferences.partition
      this.webContents = Object.assign(new EventEmitter(), {
        session: { setPermissionRequestHandler() {}, setPermissionCheckHandler() {} },
        setWindowOpenHandler() {}
      })
    }
    async loadURL(url) { this.url = url }
    show() {}
    moveTop() {}
    focus() { active = this }
    isFocused() { return active === this }
    isMinimized() { return false }
    isDestroyed() { return this.closed }
    destroy() { this.closed = true; this.emit('closed') }
  }
  const media = createMediaWindows(Window, async () => { throw Error('No browser') })
  const ids = Object.keys(STREAMING_SERVICES).filter(id => id !== 'spotify')
  for (let pass = 0; pass < 3; pass++) {
    for (const id of ids) {
      active = null
      const result = await media.open(id)
      await result.loading
      assert.equal(media.focused().partition, 'persist:media-' + id)
      assert.equal(media.focused().url, STREAMING_SERVICES[id])
    }
  }
  assert.equal(windows.length, ids.length)
  await assert.rejects(media.open('unknown'))
  media.closeAll()
  assert.ok(windows.every(win => win.closed))
})
