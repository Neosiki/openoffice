import { expect, it } from 'vitest'
import { workbookOf, rowsOf, resultOf } from './formula-sheet-harness'
it.each([
  { expr: '=ROUND(123,-400)', expected: 0 },
  { expr: '=TRUNC(12.3,-309)', expected: 0 },
  { expr: '=ROUNDDOWN(-100,-310)', expected: 0 },
  { expr: '=ROUNDUP(1,-310)', expected: '#NUM!' },
  { expr: '=ROUNDUP(0,-310)', expected: 0 },
  { expr: '=ROUND(123,400)', expected: 123 },
])('evaluates $expr', ({ expr, expected }) => {
  expect(resultOf(workbookOf(rowsOf([[1]])), expr)).toBe(expected)
})
