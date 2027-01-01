import { expect, it } from 'vitest'
import { fenceCodeSpan } from '../src/renderer/editor/markdownEscape'
it('serializes long inline code with many backtick runs', () => {
  const text = '`x'.repeat(160000)
  expect(fenceCodeSpan(text)).toBe('`` ' + text + ' ``')
})
it('uses one more backtick than the longest run', () => {
  expect(fenceCodeSpan('a`b```c')).toBe('````a`b```c````')
})
