import { expect, it } from 'vitest'
import { recalculableDefinedNames } from '../src/renderer/formula-closure'
function accepts(formula: string) {
  return recalculableDefinedNames([{ name: 'Budget', formula }], new Set()).has('budget')
}
it('allows a sheet qualifier that looks like an INDIRECT call', () => {
  expect(accepts("'INDIRECT(USD)'!$B$2")).toBe(true)
})
it('excludes an actual indirect reference even after a quoted name', () => {
  expect(accepts(`'Data'!$B$2+indirect ("B2")`)).toBe(false)
})
