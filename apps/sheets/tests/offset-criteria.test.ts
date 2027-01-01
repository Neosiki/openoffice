import { expect, it } from 'vitest'
import { workbookOf, rowsOf, resultOf } from './formula-sheet-harness'
it('checks the corresponding target rows when the criterion starts below the data', () => {
  const book = workbookOf(rowsOf([[25], [35]]))
  expect(resultOf(book, '=SUMIF(B9:B10,"",A1:A2)')).toBe(60)
  expect(resultOf(book, '=SUMIF(B9:B10,"<>x",A1:A2)')).toBe(60)
})
it('counts the same rows in either argument order', () => {
  const book = workbookOf(rowsOf([[1], [1]]))
  expect(resultOf(book, '=COUNTIFS(B9:B10,"",A1:A2,1)')).toBe(2)
  expect(resultOf(book, '=COUNTIFS(A1:A2,1,B9:B10,"")')).toBe(2)
})
