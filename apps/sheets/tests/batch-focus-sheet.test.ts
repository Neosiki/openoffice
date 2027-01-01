import { expect, it } from 'vitest'
import { primaryCellOf, primarySheetId } from '../src/renderer/mcp-sheet-refs'

const rename = { op: 'rename_sheet', sheetId: 'a', name: 'Budget' }
const edit = { op: 'set_cell', sheetId: 'b', address: 'Z100', value: 4 }

it('does not focus an unrelated address after a sheet rename', () => {
  expect(primarySheetId([rename, edit])).toBe('a')
  expect(primaryCellOf([rename, edit])).toBeUndefined()
})
it('keeps the sheet selected by a nested series reference', () => {
  const chart = {
    op: 'edit_chart',
    chartPath: 'added-chart-1',
    seriesData: [{ index: 0, sheetId: 'a', valuesRange: 'A1:A3' }],
  }
  expect(primarySheetId([chart, edit])).toBe('a')
  expect(primaryCellOf([chart, edit])).toBeUndefined()
})
it('can still focus an address on the initial sheet', () => {
  expect(primaryCellOf([rename, { ...edit, sheetId: 'a' }])).toBe('Z100')
})
