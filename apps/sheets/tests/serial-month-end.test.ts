import { expect, it } from 'vitest'
import { workbookOf, rowsOf, resultOf } from './formula-sheet-harness'
it.each([
  { expr: '=EOMONTH(1,1)', expected: 60 },
  { expr: '=DAY(EOMONTH(1,1)+1)', expected: 1 },
  { expr: '=EOMONTH(DATE(1901,2,1),-12)', expected: 60 },
  { expr: '=EDATE(31,1)', expected: 60 },
  { expr: '=EOMONTH(1,0)', expected: 31 },
])('evaluates $expr', ({ expr, expected }) => {
  expect(resultOf(workbookOf(rowsOf([[1]])), expr)).toBe(expected)
})
