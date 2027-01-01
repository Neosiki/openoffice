import { expect, it } from 'vitest'
import { workbookOf, rowsOf, resultOf } from './formula-sheet-harness'
it.each([
  { expr: '=IFERROR(QUOTIENT(1E300,1E-100),42)', expected: 42 },
  { expr: '=QUOTIENT(1E300,1E-100)', expected: '#NUM!' },
  { expr: '=QUOTIENT(-7,2)', expected: -3 },
  { expr: '=QUOTIENT(1,0)', expected: '#DIV/0!' },
])('evaluates $expr', ({ expr, expected }) => {
  expect(resultOf(workbookOf(rowsOf([[1]])), expr)).toBe(expected)
})
