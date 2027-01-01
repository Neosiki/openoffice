import { expect, it } from 'vitest'
import {
  a1FormulaToR1C1,
  isOriginlessA1SafeForDefaultPaste,
} from '../src/renderer/formula-clipboard'
it.each(['LOG10 (A1)', 'log10  (A1)', 'LOG10\t(A1)', 'LOG10(A1)'])(
  'preserves the call in %s',
  (expr) => {
    expect(a1FormulaToR1C1('=' + expr, 0, 0)).toBe('=' + expr.replace('A1', 'RC'))
  },
)
it('checks the argument for a relative reference and still recognizes a real LOG10 cell', () => {
  expect(isOriginlessA1SafeForDefaultPaste('=LOG10 ($A$1)')).toBe(true)
  expect(isOriginlessA1SafeForDefaultPaste('=LOG10 (A1)')).toBe(false)
  expect(a1FormulaToR1C1('=LOG10+1', 9, 8508)).not.toContain('LOG10')
  expect(a1FormulaToR1C1('=A1 ($A$1:$A$2)', 0, 0)).toBe('=RC (R1C1:R2C1)')
  expect(isOriginlessA1SafeForDefaultPaste('=A1 ($A$1:$A$2)')).toBe(false)
})
