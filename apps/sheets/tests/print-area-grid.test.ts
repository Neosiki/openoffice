import { expect, it } from 'vitest'
import { printAreasFromFormula } from '../src/renderer/print-settings'
it.each(['A0', 'A1048577', 'XFE1', 'A1:B0', 'A1:B2,C3:XFE7'])(
  'falls back on invalid crop %s',
  (area) => {
    expect(printAreasFromFormula(area)).toEqual([])
  },
)
it('keeps the last cell printable', () => {
  expect(printAreasFromFormula('$XFD$1048576')).toEqual(['XFD1048576:XFD1048576'])
})
