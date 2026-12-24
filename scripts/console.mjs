import { spawnSync } from 'node:child_process'
import { readFileSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { stdio: 'inherit', ...options })
  if (result.error) throw result.error
  if (result.status !== 0) throw new Error(command + ' failed')
  return result.stdout
}

function remote(action, input) {
  const host = process.env.FINALFORM_HOST
  if (!host || !/^([\w.][\w.-]*@)?[\w][\w.-]*$/.test(host)) {
    throw new Error('Set FINALFORM_HOST to user@host or an SSH alias. See DEPLOYMENT.md.')
  }
  const script = readFileSync(new URL('./remote.sh', import.meta.url), 'utf8')
  const quoted = "'" + script.replaceAll("'", "'\\''") + "'"
  run('ssh', ['-T', '-oBatchMode=yes', '-oStrictHostKeyChecking=yes', '-oConnectTimeout=8',
    host, 'bash -c ' + quoted + ' finalform ' + action],
    { stdio: [input ? 'pipe' : 'ignore', 'inherit', 'inherit'], input })
}

function bundle() {
  const dir = mkdtempSync(join(tmpdir(), 'finalform-'))
  try {
    run('npm', ['test'])
    run('npm', ['run', 'build', '--', '--base=./', '--outDir', join(dir, 'dist')])
    const files = run('git', ['ls-files', '-z', '--cached', '--', 'electron'],
      { stdio: ['ignore', 'pipe', 'inherit'], encoding: 'utf8' })
      .split('\0').filter(name => /\.(cjs|json|py)$/.test(name) && !name.includes('/test-'))
    return run('tar', ['-czf', '-', 'package.json', 'package-lock.json', 'public/finalform-icon-256.png', 'scripts/updates.sh', 'scripts/remote.sh', 'scripts/session.sh', 'scripts/finalform.desktop', ...files, '-C', dir, 'dist'],
      { stdio: ['ignore', 'pipe', 'inherit'], env: { ...process.env, COPYFILE_DISABLE: '1' }, maxBuffer: 64 * 1024 ** 2 })
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

try {
  const action = process.argv[2]
  if (action === 'preview') {
    run('tar', ['-tzf', '-'], { input: bundle(), stdio: ['pipe', 'inherit', 'inherit'] })
  } else if (action === 'deploy' || action === 'stage') {
    remote('check')
    remote(action, bundle())
  } else if (['check', 'status', 'logs', 'restart', 'rollback', 'diagnostics'].includes(action)) {
    remote(action)
  } else throw new Error('Unknown console command')
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
