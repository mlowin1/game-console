import { nextIndex, controlIndex } from '../src/navigation.ts'
// Run after npm run build. Only expose the built client and test harness on loopback.
import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { execFile } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'

const chrome = process.env.CHROME_BIN || (process.platform === 'darwin'
  ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : 'google-chrome')
const profile = await mkdtemp(join(tmpdir(), 'ff-controller-'))
const html = readFileSync('dist/index.html', 'utf8').replace('<head>', '<head><script src="/audit.js"></script>')
const server = createServer((req, res) => {
  const url = req.url
  if (url === '/') return res.end(html)
  if (url === '/panel') return res.end(html.replace('/audit.js', '/panel.js'))
  if (url === '/panel.js') {
    res.setHeader('Content-Type', 'text/javascript')
    return res.end(readFileSync('tests/overlay-ui.js'))
  }
  const file = url === '/audit.js' ? 'tests/controller-ui.js'
    : /^\/assets\/[a-zA-Z0-9_.-]+$/.test(url) ? 'dist' + url : null
  if (!file) return res.writeHead(404).end()
  res.setHeader('Content-Type', file.endsWith('.css') ? 'text/css' : file.endsWith('.js') ? 'text/javascript' : 'image/png')
  res.end(url === '/audit.js' ? nextIndex.toString() + '\n' + controlIndex.toString() + '\n' + readFileSync(file, 'utf8') : readFileSync(file))
})
try {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  for (const size of ['1280,720', '1920,1080', '504,698']) {
    const { stdout } = await promisify(execFile)(chrome, [
      '--headless', '--disable-gpu', '--disable-background-networking', '--no-first-run',
      '--user-data-dir=' + profile, '--window-size=' + size, '--virtual-time-budget=30000',
      '--dump-dom', 'http://127.0.0.1:' + server.address().port + (size === '504,698' ? '/panel' : '/'),
    ], { timeout: 45000, maxBuffer: 4 * 1024 * 1024 })
    const result = stdout.match(/<title>(.*?)<\/title>/s)?.[1]
    if (!result?.startsWith('PASS')) throw new Error(size + ' ' + result)
    console.log(size, result)
  }
} finally {
  server.close()
  await rm(profile, { recursive: true, force: true })
}
