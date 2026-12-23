const { spawn } = require('node:child_process')
const path = require('node:path')

const rows = ['1234567890', 'qwertyuiop', 'asdfghjkl;', "zxcvbnm,./", "-=[]\\'0123"]
const shifted = ['!@#$%^&*()', 'QWERTYUIOP', 'ASDFGHJKL:', 'ZXCVBNM<>?', '_+{}|"0123']
const actions = ['Shift', 'Space', 'Delete', 'Done']
const keys = [2,3,4,5,6,7,8,9,10,11,16,17,18,19,20,21,22,23,24,25,
  30,31,32,33,34,35,36,37,38,39,44,45,46,47,48,49,50,51,52,53,12,13,26,27,43,40]
const directions = { left: -1, right: 1, up: -10, down: 10 }

function overlay() {
  const { BrowserWindow, screen } = require('electron')
  const area = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea
  const width = Math.min(Math.max(760, Math.round(area.width * .68)), area.width)
  const win = new BrowserWindow({
    show: false, frame: false, focusable: false, alwaysOnTop: true, skipTaskbar: true,
    resizable: false, width, height: 48, backgroundColor: '#101b2a',
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
  })
  win.setIgnoreMouseEvents(true)
  let ready = false
  let latest
  function render(model) {
    latest = model
    if (!ready || win.isDestroyed()) return
    const height = model.labels ? Math.min(Math.round(area.height * .46), 540) : 48
    win.setBounds({ x: area.x + Math.floor((area.width - width) / 2),
      y: area.y + area.height - height, width, height })
    void win.webContents.executeJavaScript('paint(' + JSON.stringify(model) + ')').catch(() => {})
    if (!win.isVisible()) win.showInactive()
  }
  win.webContents.once('did-finish-load', () => { ready = true; render(latest) })
  const html = '<style>body{margin:0;background:linear-gradient(135deg,#142647,#10122f);color:white;font:clamp(12px,1.45vw,22px) system-ui;text-align:center}' +
    'header{line-height:48px;color:#d6e7ff}main{display:grid;grid-template-columns:repeat(10,1fr);grid-template-rows:repeat(5,1fr);height:calc(100vh - 64px);gap:.8vw;padding:0 1.5vw}' +
    'div,b{display:grid;place-items:center;background:#21385b;border-radius:.85vw;border:1px solid #99bdff30;font-size:2vw}main :nth-child(n+47){font-size:1.45vw}' +
    'b{color:#03162c;background:#79ecff;box-shadow:0 0 0 2px #79ecff,0 0 16px #905bff}</style>' +
    '<header></header><main></main><script>function paint(m){document.querySelector("header").textContent=m.hint;' +
    'document.querySelector("main").replaceChildren(...(m.labels||[]).map((label,i)=>{const el=document.createElement(i===m.index?"b":"div");el.textContent=label;return el}))}</script>'
  void win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html)).catch(() => {})
  return { render, close: () => { if (!win.isDestroyed()) win.destroy() } }
}

function createExternalControls({ show = overlay, start = () => spawn('python3',
  [path.join(__dirname, 'uinput-keys.py'), '--pointer'], { stdio: ['pipe', 'pipe', 'inherit'] }) } = {}) {
  let session
  function stop() {
    if (!session) return
    const old = session
    session = null
    clearInterval(old.timer)
    old.child.stdin.end()
    old.view.close()
  }
  function paint(s) {
    if (!s.ready) return s.view.render({ hint: 'Starting controller mouse…' })
    if (!s.keyboard) return s.view.render({ hint: 'Left stick  Move    ·    Right stick  Scroll    ·    △  Keyboard    ·    Options  Return' })
    s.view.render({ hint: '✕ Type  ·  □ Delete  ·  L1 Space  ·  R1 Enter  ·  ○ Close  ·  US layout',
      labels: [...(s.shift ? shifted : rows).join('').slice(0, 46), ...actions], index: s.index })
  }
  function activate() {
    const child = start()
    const s = session = { child, view: show(), keyboard: false, index: 10, shift: false, axes: {}, scroll: 0 }
    const fail = () => {
      if (session !== s || s.failed) return
      s.failed = true
      s.ready = false
      s.view.render({ hint: 'Controller mouse unavailable. Check /dev/uinput access. Options to return.' })
    }
    child.once('error', fail)
    child.once('exit', fail)
    child.stdin.on('error', fail)
    child.stdout.once('data', () => {
      if (session === s && !s.failed) { s.ready = true; paint(s) }
    })
    paint(s)
    s.timer = setInterval(() => {
      if (!s.ready || s.keyboard || child.stdin.writableNeedDrain) return
      const speed = v => Math.sign(v) * Math.ceil(15 * v * v)
      const x = speed(s.axes[0] || 0), y = speed(s.axes[1] || 0)
      s.scroll -= (s.axes[4] || 0) * 0.2
      const wheel = Math.trunc(s.scroll)
      s.scroll -= wheel
      if (x || y || wheel) child.stdin.write('move ' + [x,y,wheel].join(' ') + '\n')
    }, 16)
  }
  function axis(n, v) {
    if (!session || ![0,1,4].includes(n)) return false
    session.axes[n] = session.keyboard ? 0 : Math.sign(v) * Math.min(1, Math.max(0, Math.abs(v) - 8500) / 24267)
    return true
  }
  function command(key) {
    if (key === 'external') { if (session) stop(); else activate(); return true }
    const s = session
    if (!s) return false
    if (!s.ready) return true
    const send = value => s.child.stdin.write(value + '\n')
    if (key === 'menu' || (s.keyboard && key === 'back')) {
      s.keyboard = !s.keyboard
      s.axes = {}
      s.scroll = 0
    } else if (s.keyboard) {
      if (key in directions) s.index = (s.index + directions[key] + 50) % 50
      if (key === 'select') {
        if (s.index === 46) s.shift = !s.shift
        else if (s.index === 47) send('space')
        else if (s.index === 48) send('delete')
        else if (s.index === 49) s.keyboard = false
        else send((s.shift ? 'shift+' : '') + 'code' + keys[s.index])
      }
      if (key === 'secondary') send('delete')
      if (key === 'topbar') send('space')
      if (key === 'enter') { send('enter'); s.keyboard = false }
    } else {
      const mapped = { select: 'click', back: 'escape', secondary: 'rightclick',
        enter: 'enter', left: 'shift+tab', up: 'shift+tab', right: 'tab', down: 'tab' }[key]
      if (mapped) send(mapped)
      return true
    }
    paint(s)
    return true
  }
  return { stop, axis, command, active: () => Boolean(session),
    keyboardOpen: () => Boolean(session?.keyboard) }
}

// Focus can move before or after the child reports a successful launch.
// Consume each launch once and discard stale completions after returning.
function createAutoMouse({ focused, available, activate, now = Date.now }) {
  let generation = 0
  let deadline = null
  function cancel() {
    generation++
    deadline = null
  }
  function blur() {
    if (deadline === null || focused()) return
    const valid = now() <= deadline
    cancel()
    if (valid && available()) activate()
  }
  async function open(launch, accepts = result => result?.success !== false) {
    const current = generation
    const started = now()
    const eligible = focused()
    const result = await launch()
    if (eligible && current === generation && accepts(result)) {
      deadline = started + 15000
      blur()
    }
    return result
  }
  return { open, blur, cancel }
}

module.exports = { createExternalControls, createAutoMouse }
