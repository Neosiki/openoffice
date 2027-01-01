import { expect, it } from 'vitest'
import {
  printTitleRowsFromFormula,
  printTitleColumnsFromFormula,
  resolveEffectivePageSetup,
} from '../src/renderer/print-settings'

it.each(['S!$0:$1', 'S!$1048576:$1048577'])('skips invalid repeat rows %s', (part) => {
  expect(printTitleRowsFromFormula(part)).toBeNull()
})
it('retains the companion row span when the columns exceed XFD', () => {
  const setup = resolveEffectivePageSetup({}, null, { printTitles: 'S!$XFD:$XFE,S!$2:$3' })
  expect(setup.printTitles).toBe('2:3')
  expect(setup.printTitleColumns).toBeNull()
})
it('accepts the final row and column', () => {
  expect(printTitleRowsFromFormula('S!$1048576:$1048576')).toBe('1048576:1048576')
  expect(printTitleColumnsFromFormula('S!$XFD:$XFD')).toBe('XFD:XFD')
})
