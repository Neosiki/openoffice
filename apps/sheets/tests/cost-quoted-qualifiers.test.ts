import { expect, it } from 'vitest'
import { estimateQuadraticCost } from '../src/renderer/formula-cost'
const sheets = [
  { name: 'Data', rows: 9000, columns: 3 },
  { name: 'Q"1', rows: 5000, columns: 3 },
]
it('counts a lookup after a quote in a sheet name', () => {
  expect(estimateQuadraticCost(`='Q"1'!B2+COUNTIF(A:A,A:A)`, 'Data', sheets)).toBe(9000 ** 2)
})
it('uses the qualified extent when a sheet name contains a double quote', () => {
  expect(estimateQuadraticCost(`=COUNTIF('Q"1'!A:A,'Q"1'!A:A)`, 'Data', sheets)).toBe(5000 ** 2)
})
it('still ignores formula-like string contents and counts a real call after them', () => {
  expect(
    estimateQuadraticCost(`="it's ""COUNTIF(A:A,A:A)"""&COUNTIF(B1:B3,B1:B3)`, 'Data', sheets),
  ).toBe(9)
})
