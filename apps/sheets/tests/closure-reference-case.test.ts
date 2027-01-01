import { expect, it } from 'vitest'
import {
  parseFormulaReferences,
  containsUnresolvedNames,
  usedDefinedNames,
  hasUntrackedReference,
} from '../src/renderer/formula-closure'
it('keeps sheet spelling and normalizes referenced columns', () => {
  expect(parseFormulaReferences("SUM('Q one'!a1:$b$5,c:D)")).toEqual(
    parseFormulaReferences("SUM('Q one'!A1:$B$5,C:D)"),
  )
  expect(hasUntrackedReference("SUM('Q one'!a1:$b$5)")).toBe(false)
})
it('does not treat lowercase references or booleans as names', () => {
  expect(containsUnresolvedNames('IF(true,a1,False)')).toBe(false)
  expect(usedDefinedNames('IF(False,b2,TotalCost)')).toEqual(['totalcost'])
})
