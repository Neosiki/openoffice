import { describe, expect, it } from 'vitest'
import {
  a1FormulaToR1C1,
  r1c1FormulaToA1,
  isOriginlessA1SafeForDefaultPaste,
} from '../src/renderer/formula-clipboard'
describe('quoted worksheet names in clipboard formula conversion', () => {
  it('converts all references without treating quotes inside sheet names as strings', () => {
    expect(a1FormulaToR1C1(`='A"B'!$A$1+'C"D'!B2`, 0, 0)).toBe(`='A"B'!R1C1+'C"D'!R[1]C[1]`)
    expect(r1c1FormulaToA1(`='A"B'!R1C1+'C"D'!R[1]C[1]`, 0, 0)).toBe(`='A"B'!$A$1+'C"D'!B2`)
  })
  it('does not rewrite cell-shaped text inside a quoted worksheet name', () => {
    expect(a1FormulaToR1C1(`='A1"B2'!C3`, 0, 0)).toBe(`='A1"B2'!R[2]C[2]`)
  })
  it('does not allow a missing sheet hidden between quote fragments', () => {
    expect(
      isOriginlessA1SafeForDefaultPaste(`='A"B'!$A$1+'Missing"D'!$B$2`, new Set(['a"b'])),
    ).toBe(false)
  })
  it('still leaves genuine strings and structured references alone', () => {
    expect(a1FormulaToR1C1(`=SUM(Table[Cost])+LEN("A1")+$B$2`, 0, 0)).toBe(
      `=SUM(Table[Cost])+LEN("A1")+R2C2`,
    )
  })
})
