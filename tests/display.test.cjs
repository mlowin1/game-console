const test = require('node:test')
const assert = require('node:assert/strict')
const { spawnSync } = require('node:child_process')
const { createDisplay } = require('../electron/services/display.cjs')

test('display changes require an advertised mode and a matching confirmation', () => {
  const display = createDisplay(() => { throw Error('unexpected dispatch') })
  assert.throws(() => display.request('preview', ''), /Invalid display/)
  assert.throws(() => display.request('keep', 'old'), /expired/)
  const result = spawnSync('python3', ['-B', '-c', `
import runpy
preview = runpy.run_path('electron/services/display.py')['preview']
class Mock:
    spec = 'test'
    mode = 'old'
    def read(self):
        return dict(editable=True, modes=[dict(id=m, current=m==self.mode) for m in ('old','new')])
    def apply(self, mode):
        self.mode = mode
api = Mock()
try:
    preview(api, 'invalid', lambda _: True)
    raise AssertionError('unlisted mode')
except ValueError:
    pass
preview(api, 'new', lambda _: False)
assert api.mode == 'old'
try:
    preview(api, 'new', lambda _: 1/0)
except ZeroDivisionError:
    pass
assert api.mode == 'old'
preview(api, 'new', lambda _: True)
assert api.mode == 'new'
`], { encoding: 'utf8' })
  assert.equal(result.status, 0, result.stderr)
})
