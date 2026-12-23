const { test } = require('node:test')
const assert = require('node:assert/strict')
const { nextIndex, editText, editDraft } = require('../src/navigation.ts')
const rect = (left, top, width = 60) => ({ left, top, width, height: 40 })

test('horizontal travel prefers the aligned control over an offset row', () => {
  const controls = [rect(0, 0), rect(10, 54), rect(100, 0)]
  assert.equal(nextIndex(controls, 0, 'right'), 2)
  assert.equal(nextIndex(controls, 0, 'down'), 1)
  assert.equal(nextIndex(controls, 0, 'left'), 0)
})

test('navigation handles missing focus, empty dialogs and cycle wrap', () => {
  assert.equal(nextIndex([], 0, 'right'), -1)
  assert.equal(nextIndex([rect(0, 0)], -1, 'left'), 0)
  assert.equal(nextIndex([rect(0, 0), rect(70, 0)], 1, 'secondary'), 0)
})

test('controller edits respect limits and preserve whole Unicode code points', () => {
  assert.equal(editText('A', 'Space', 2), 'A ')
  assert.equal(editText('AB', 'C', 2), 'AB')
  assert.equal(editText('A🎮', 'Delete', 32), 'A')
  assert.equal(editText('', 'Delete', 32), '')
  assert.equal(editText('abc', 'Clear', 32), '')
})

test('cursor editing respects grapheme boundaries, even for joined emoji', () => {
  const text = 'a👩🏽‍🚀z'
  const end = { text, cursor: text.length }
  const middle = editDraft(end, 'Previous', 32)
  const start = editDraft(middle, 'Previous', 32)
  assert.equal(start.cursor, 1)
  assert.deepEqual(editDraft(start, 'Next', 32), middle)
  assert.deepEqual(editDraft(middle, 'Delete', 32), { text: 'az', cursor: 1 })
  assert.deepEqual(editDraft(start, 'ForwardDelete', 32), { text: 'az', cursor: 1 })
  assert.deepEqual(editDraft(start, 'Space', text.length), start)
  assert.deepEqual(editDraft(start, 'Clear', 32), { text: '', cursor: 0 })
})
