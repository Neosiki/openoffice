import { expect, it } from 'vitest'
import { resultOf, rowsOf, workbookOf } from './formula-sheet-harness'
import { textNumber } from '../src/renderer/text-numbers'

it('applies percent scaling before a large mantissa overflows', () => {
  expect(textNumber('1' + '0'.repeat(309) + '%')).toBe(1e307)
  expect(textNumber('-' + '9'.repeat(310) + '%')).toBe(-9.99999999999999e307)
})

it('rejects out-of-range percentages instead of converting them to zero', () => {
  expect(textNumber('9'.repeat(311) + '%')).toBeNull()
  expect(textNumber('0.' + '0'.repeat(322) + '1%')).toBeNull()
})

it('keeps zero and ordinary percentages', () => {
  expect(textNumber('0%')).toBe(0)
  expect(textNumber(' １２．５ ％')).toBe(0.125)
  expect(textNumber('-.5%')).toBe(-0.005)
})

it('keeps an oversized percentage from matching zero in COUNTIF', () => {
  const book = workbookOf(rowsOf([[0, '9'.repeat(311) + '%']]))
  expect(resultOf(book, '=COUNTIF(A1:A1,B1)')).toBe(0)
})
