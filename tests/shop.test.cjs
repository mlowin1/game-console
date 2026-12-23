const test = require('node:test')
const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const { createShop } = require('../electron/services/shop.cjs')

class Window extends EventEmitter {
  constructor(options) {
    super()
    this.options = options
    this.webContents = Object.assign(new EventEmitter(), {
      session: { setPermissionRequestHandler() {}, setPermissionCheckHandler() {} },
      setWindowOpenHandler() {}
    })
    Window.last = this
  }
  show() {}
  focus() {}
  isFocused() { return true }
  isDestroyed() { return !!this.destroyed }
  destroy() { this.destroyed = true; this.emit('closed') }
  async loadURL(url) { this.url = url }
}

test('store buttons open isolated HTTPS windows and return cleanly', async () => {
  const shop = createShop(Window)
  assert.throws(() => shop.open('https://example.org'), /Unknown/)
  for (const [store, host] of Object.entries({
    steam: 'store.steampowered.com', epic: 'store.epicgames.com', gog: 'www.gog.com', ea: 'www.ea.com'
  })) {
    await shop.open(store).loading
    const win = Window.last
    assert.equal(new URL(win.url).hostname, host)
    assert.equal(win.options.webPreferences.partition, 'persist:shop-' + store)
    assert.equal(win.options.webPreferences.sandbox, true)
    assert.equal(shop.focused(), true)
    assert.equal(shop.close(), true)
    assert.equal(shop.focused(), false)
  }
})

test('failed loads close the window and surface the error to the launcher', async () => {
  class Offline extends Window {
    async loadURL() { throw new Error('Offline') }
  }
  const shop = createShop(Offline)
  await assert.rejects(shop.open('steam').loading, /Offline/)
  assert.equal(shop.focused(), false)
})
