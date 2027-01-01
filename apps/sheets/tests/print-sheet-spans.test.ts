import { expect, it } from 'vitest'
import { printAreasFromFormula } from '../src/renderer/print-settings'

it('falls back instead of cropping a sheet span to its trailing range', () => {
  expect(printAreasFromFormula('Jan:Mar!$A$1:$B$3')).toEqual([])
})
it('falls back for the whole union if one area spans sheets', () => {
  expect(printAreasFromFormula("Jan!$C$1,'Feb 1:Mar 1'!$A$1:$B$3")).toEqual([])
})
it('keeps ordinary ranges with and without a qualifier', () => {
  expect(printAreasFromFormula("'Jan, Feb!'!$A$1:$B$3,C1:D2")).toEqual(['A1:B3', 'C1:D2'])
})
