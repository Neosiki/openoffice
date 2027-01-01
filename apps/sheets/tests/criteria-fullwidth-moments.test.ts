import { expect, it } from 'vitest'
import { resultOf, rowsOf, workbookOf } from './formula-sheet-harness'
import { soughtNumber } from '../src/renderer/text-numbers'

it.each([
  ['９：３０', '9:30'],
  ['２０２６-０１-０１', '2026-01-01'],
  ['９：３０ ＰＭ', '9:30 PM'],
])('keeps a space-prefixed %s criterion as text', (wide, plain) => {
  expect(soughtNumber(' ' + wide)).toBeNull()
  expect(soughtNumber(' ' + plain)).toBeNull()
  expect(soughtNumber(wide)).toBe(soughtNumber(plain))
})

it('still accepts leading spaces on plain amounts', () => {
  expect(soughtNumber(' １２.５%')).toBe(0.125)
})

it('does not match a numeric time in COUNTIF with a space-prefixed fullwidth time', () => {
  const book = workbookOf(rowsOf([[0.5]]))
  expect(resultOf(book, '=COUNTIF(A1:A1," １２：００")')).toBe(0)
  expect(resultOf(book, '=COUNTIF(A1:A1,"１２：００")')).toBe(1)
})
