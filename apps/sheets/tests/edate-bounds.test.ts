import { expect, it } from 'vitest'
import { workbookOf, rowsOf, resultOf } from './formula-sheet-harness'
it.each([
  { expr: '=EDATE(1,1000000000)', expected: '#NUM!' },
  { expr: '=IFERROR(EDATE(1,1000000000),42)', expected: 42 },
  { expr: '=EOMONTH(1,-1000000000)', expected: '#NUM!' },
  { expr: '=EDATE(1,1)', expected: 32 },
])('evaluates $expr', ({ expr, expected }) => {
  expect(resultOf(workbookOf(rowsOf([[1]])), expr)).toBe(expected)
})
