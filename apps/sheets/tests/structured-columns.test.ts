import { expect, it } from 'vitest'
import { a1FormulaToR1C1, r1c1FormulaToA1 } from '../src/renderer/formula-clipboard'
it.each(['[A1]', '[@A1]', "Table1[Cost'] A1]", 'Table1[A1]', '[[#This Row],[A1]]', '[RC]'])(
  'preserves structured column %s in both directions',
  (col) => {
    const a1 = '=SUM(' + col + ')+B1'
    const r1c1 = '=SUM(' + col + ')+RC[1]'
    expect(a1FormulaToR1C1(a1, 0, 0)).toBe(r1c1)
    expect(r1c1FormulaToA1(r1c1, 0, 0)).toBe(a1)
  },
)

it('leaves an unfinished column intact after converting a cell', () => {
  expect(a1FormulaToR1C1('=B1+Table1[[A1]', 0, 0)).toBe('=RC[1]+Table1[[A1]')
})
