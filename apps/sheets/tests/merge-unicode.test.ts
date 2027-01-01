import { expect, it } from 'vitest'
import { dedupeSheetName } from '../src/renderer/merge-workbooks'
it.each([25, 26])('keeps complete characters before the suffix after %i letters', (n) => {
  const prefix = 'a'.repeat(n)
  const name = prefix + '😀Q'
  expect(dedupeSheetName(name, new Set([name]))).toBe(prefix + (n === 25 ? '😀' : '') + ' (2)')
})
