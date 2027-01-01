import { expect, it } from 'vitest'
import { CellValueType, type ICellData } from '@univerjs/core'
import { sortedRows } from '../src/renderer/sort-order'

const cells: ICellData[] = [
  { v: 1, t: CellValueType.BOOLEAN },
  { v: '#N/A', t: CellValueType.STRING },
  { v: '#N/A', t: CellValueType.FORCE_STRING },
  { p: { id: 'rich', documentStyle: {}, body: { dataStream: '#N/A\r\n' } } },
]
it('places literal error strings before booleans and errors', () => {
  expect(sortedRows([0, 1, 2, 3], [{ column: 0, descending: false }], (row) => cells[row])).toEqual(
    [2, 3, 0, 1],
  )
})
it('keeps the literal ties stable when descending', () => {
  expect(sortedRows([0, 1, 2, 3], [{ column: 0, descending: true }], (row) => cells[row])).toEqual([
    1, 0, 2, 3,
  ])
})
