const { test } = require('node:test')
const assert = require('node:assert/strict')
const { spawnSync } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')

test('rejects unsafe SSH destination before connecting', () => {
  const result = spawnSync(process.execPath, ['scripts/console.mjs', 'check'], {
    env: { ...process.env, FINALFORM_HOST: '-oProxyCommand=invalid' }, encoding: 'utf8',
  })
  assert.equal(result.status, 1)
  assert.match(result.stderr, /Set FINALFORM_HOST/)
})

test('remote update, rollback and failed startup recovery', { skip: process.platform === 'win32' }, t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ff-test-'))
  t.after(() => fs.rmSync(home, { recursive: true, force: true }))
  const root = path.join(home, '.local/share/finalform-test')
  const link = name => fs.readlinkSync(path.join(root, name))
  // Stub external Linux services. Exercise the actual release and marker logic.
  const script = `
    check() { :; }
    flock() { :; }
    sleep() { :; }
    journalctl() { :; }
    systemctl() {
      if [[ "$2" == show-environment ]]; then
        echo WAYLAND_DISPLAY=wayland-0
        if [[ -f "$HOME/xwayland" ]]; then echo DISPLAY=:0; fi
      fi
    }
    npm() {
      mkdir -p node_modules/electron/dist
      touch node_modules/electron/dist/electron
      chmod +x node_modules/electron/dist/electron
    }
    node() { :; }
    systemd-run() {
      local dir token
      for arg in "$@"; do
        case "$arg" in
          --working-directory=*) dir=\${arg#*=} ;;
          --setenv=FINALFORM_RELEASE=*) token=\${arg#*RELEASE=} ;;
        esac
      done
      echo "$*" > "$HOME/arguments"
      echo "$dir" >> "$HOME/starts"
      if [[ ! -f "$dir/broken" ]]; then echo "$token" > "$dir/.ready"; fi
    }
  ` + fs.readFileSync('scripts/remote.sh', 'utf8').replace('check() {', 'unused_check() {')
  const archive = (broken) => {
    const files = ['package.json', 'package-lock.json']
    if (broken) files.push('broken')
    for (const file of files) fs.writeFileSync(path.join(home, file), '{}')
    return spawnSync('tar', ['-czf', '-', ...files], { cwd: home }).stdout
  }
  function run(action, input, status = 0) {
    const result = spawnSync('bash', ['-c', script, 'test', action], {
      env: { ...process.env, HOME: home }, input, encoding: 'utf8',
    })
    assert.equal(result.status, status, result.stdout + result.stderr)
  }
  run('rollback', undefined, 1)
  run('deploy', archive(false))
  const args = () => fs.readFileSync(path.join(home, 'arguments'), 'utf8')
  assert.doesNotMatch(args(), /--ozone-platform/)
  fs.writeFileSync(path.join(home, 'xwayland'), '')
  const first = link('current')
  run('deploy', archive(false))
  assert.match(args(), /--ozone-platform=x11/)
  const second = link('current')
  assert.notEqual(first, second)
  assert.equal(link('previous'), first)
  run('rollback')
  assert.equal(link('current'), first)
  assert.equal(link('previous'), second)
  run('deploy', archive(true), 1)
  assert.equal(link('current'), first)
  assert.equal(fs.readFileSync(path.join(home, 'starts'), 'utf8').trim().split('\n').at(-1), first)
})
