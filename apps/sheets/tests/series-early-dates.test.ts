import { expect, it } from 'vitest'
import { parseSeriesNumber, stepDate } from '../src/renderer/fill-series'
it.each([
  ['1900-01-01', 1],
  ['1900-02-28', 59],
  ['1900-03-01', 61],
] as const)('maps %s to the worksheet serial', (date, serial) => {
  expect(parseSeriesNumber(date, true)).toBe(serial)
})
it('moves months across the leap slot without dropping the time', () => {
  expect(stepDate(1.5, 'month', 1)).toBe(32.5)
  expect(stepDate(32, 'month', 1)).toBe(61)
  expect(stepDate(61, 'month', -1)).toBe(32)
  expect(parseSeriesNumber('1904-01-01', true, true)).toBe(0)
})
