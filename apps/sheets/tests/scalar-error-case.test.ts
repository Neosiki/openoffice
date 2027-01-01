import { expect, it } from 'vitest'
import { parseFormula } from '../src/renderer/formula-parse'

it.each(['=#n/a', '=IFERROR(#Ref!,0)', '=Sheet1!#ref!+1', '=#Div/0!', '= #Name?'])(
  'canonicalizes error tokens in %s',
  (formula) => {
    const expected = parseFormula(formula.toUpperCase())
    expect(expected).not.toBeNull()
    expect(parseFormula(formula)).toEqual(expected)
  },
)
it('rejects unknown errors and trailing characters', () => {
  expect(parseFormula('=#other!')).toBeNull()
  expect(parseFormula('=#n/aX')).toBeNull()
})
