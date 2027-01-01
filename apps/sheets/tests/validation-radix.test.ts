import { expect, it } from 'vitest'
import { CellValueType, type IDataValidationRule, type Workbook } from '@univerjs/core'
import { excelAcceptsEntry, stopsByDefault } from '../src/renderer/data-validation-defaults'
const context = { sheetId: 'data', workbook: {} as Workbook, state: null }
it.each(['0x10', '0b10000', '0O20'])('does not treat the list code %s as 16', (code) => {
  const rule = { type: 'list', formula1: code + ',other' } as IDataValidationRule
  expect(excelAcceptsEntry(rule, { v: 16, t: CellValueType.NUMBER }, context)).toBe(false)
  expect(excelAcceptsEntry(rule, { v: code, t: CellValueType.STRING }, context)).toBe(true)
})
it('only infers Stop for numeric bounds the sheet understands', () => {
  expect(stopsByDefault('decimal', 'greaterThan', ['0x10'])).toBe(false)
  expect(stopsByDefault('decimal', 'between', ['-.5', '+1.6e1'])).toBe(true)
})
