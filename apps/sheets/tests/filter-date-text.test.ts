import { expect, it } from 'vitest'
import { CellValueType, type ICellData } from '@univerjs/core'
import { buildFilterValueTree } from '../src/renderer/large-filter'
function checklist(cell: ICellData) {
  return buildFilterValueTree({
    source: { iterateByColumn: () => [{ row: 1, value: cell }], getCellRaw: () => cell },
    iterateRange: { startColumn: 0, endColumn: 0, startRow: 1, endRow: 1 },
    styles: { get: () => ({ n: { pattern: 'yyyy-mm-dd' } }) },
    filteredOutRowsByOtherColumns: new Set(),
    hasFilters: false,
    filterBy: undefined,
    filteredOutCount: 0,
    alreadyChecked: new Set(),
    blankChecked: false,
    t: (key) => key,
  }).filterTreeItems
}
it('leaves a text placeholder selectable in a date column', () => {
  expect(checklist({ v: 'TBD', t: CellValueType.STRING })).toMatchObject([
    { key: 'TBD', count: 1, leaf: true },
  ])
})
it('does not treat a zero serial as a missing date', () => {
  expect(checklist({ v: 0, t: CellValueType.NUMBER })).toMatchObject([{ count: 1, leaf: false }])
})
it('keeps grouping normal serials by calendar year', () => {
  expect(checklist({ v: 45292, t: CellValueType.NUMBER })).toMatchObject([
    { key: '2024', leaf: false },
  ])
})
