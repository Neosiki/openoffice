import { expect, it } from 'vitest'
import { resultOf, workbookOf } from './formula-sheet-harness'
it.each([
  ['=SEARCH("Σ","ΟΣ")', 2],
  ['=SEARCH("ς","Σύνολο")', 1],
  ['=SEARCH("σ","ΟΣ ΟΣ",3)', 5],
  ['=FIND("σ","ΟΣ")', '#VALUE!'],
] as const)('searches %s at the original offset', (f, expected) => {
  expect(resultOf(workbookOf({}), f)).toBe(expected)
})
