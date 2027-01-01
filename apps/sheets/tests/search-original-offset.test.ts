import { expect, it } from 'vitest'
import { resultOf, workbookOf } from './formula-sheet-harness'
it.each([
  ['=SEARCH("x","İx")', 2],
  ['=SEARCH("x","İxX",3)', 3],
  ['=SEARCH("a.b","İaXba.b")', 5],
  ['=SEARCH("x","İx",3)', '#VALUE!'],
  ['=FIND("x","İX")', '#VALUE!'],
  ['=SEARCH("?x","İX")', 1],
] as const)('uses original offsets for %s', (formula, expected) => {
  expect(resultOf(workbookOf({}), formula)).toBe(expected)
})
