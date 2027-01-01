import { expect, it } from 'vitest'
import { a1FormulaToR1C1, r1c1FormulaToA1 } from '../src/renderer/formula-clipboard'
it.each([
  ['=SUM(A1:B2)', '=SUM(RC:R[1]C[1])'],
  ["='Sales'!A1:B2", "='Sales'!RC:R[1]C[1]"],
  ['=SUM(A1:A1,B1:B3,A:A,1:1)', '=SUM(RC:RC,RC[1]:R[2]C[1],C:C,R:R)'],
  ['=SUM($A$1:$B$2)', '=SUM(R1C1:R2C2)'],
])('round trips %s without reinterpreting converted ranges', (a1, r1c1) => {
  expect(a1FormulaToR1C1(a1, 0, 0)).toBe(r1c1)
  expect(r1c1FormulaToA1(r1c1, 0, 0)).toBe(a1)
})
