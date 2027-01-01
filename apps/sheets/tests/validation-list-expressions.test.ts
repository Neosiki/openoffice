import { expect, it } from 'vitest'
import { toUniverDvRule } from '../src/renderer/univer-sync'

function map(source: string, errorStyle?: 'warning') {
  return toUniverDvRule(
    {
      ranges: [{ startRow: 0, endRow: 9, startColumn: 1, endColumn: 1 }],
      ruleType: 'list',
      formulas: [source],
      allowBlank: true,
      suppressDropdown: false,
      showInputMessage: true,
      showErrorMessage: true,
      ...(errorStyle ? { errorStyle } : {}),
    },
    'test-list',
  )
}

it.each(['"A,"&B1', '"A,"&B1&",C"', '"A"&"B"'])(
  'preserves the expression %s without inferring Stop',
  (source) => {
    const mapped = map(source)
    expect(mapped?.formula1).toBe('=' + source)
    expect(mapped).not.toHaveProperty('errorStyle')
  },
)
it('still honors explicit warnings for a calculated list', () => {
  expect(map('"A,"&B1', 'warning')).toMatchObject({ errorStyle: 2 })
})
it('keeps doubled quotes in literal choices and preserves Stop', () => {
  expect(map(' "Yes, Say ""Hi""" ')).toMatchObject({ formula1: 'Yes,Say "Hi"', errorStyle: 1 })
  expect(map('""')).not.toHaveProperty('errorStyle')
})
