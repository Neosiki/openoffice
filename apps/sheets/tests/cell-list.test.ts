/** The content of many cells as one string, on its way to a save. */
import { describe, expect, it } from 'vitest'

import {
  fillsToWrite,
  formulaResultsToWrite,
  packCells,
  unpackCells,
} from '../src/shared/cell-list'
import type { WorkbookSaveRequest } from '../src/shared/desktop-api'

const request = (parts: Partial<WorkbookSaveRequest>): WorkbookSaveRequest =>
  ({ formulaValues: [], ...parts }) as WorkbookSaveRequest

describe('packCells', () => {
  it('brings every kind of content back', () => {
    const cells = ['a "b"\n', '', 0.1, true, false, null, undefined, { error: '#N/A' }]
    expect(unpackCells(packCells(cells), cells.length)).toEqual(cells)
  })

  it('knows a cell that keeps what it has from one that is emptied', () => {
    // Nothing was ever put in the second place, which is not the same as undefined to `map`.
    const cells = new Array<string | null | undefined>(4)
    cells[0] = 'a'
    cells[2] = undefined
    cells[3] = null
    expect(unpackCells(packCells(cells), 4)).toEqual(['a', undefined, undefined, null])
  })

  it('refuses a text that is no list of that many cells', () => {
    expect(() => unpackCells('[1,2]', 3)).toThrow('size of its range')
    expect(() => unpackCells('{"0":1}', 1)).toThrow('size of its range')
    expect(() => unpackCells('[{"error":"#N/A","more":1}]', 1)).toThrow('other than content')
    expect(() => unpackCells('[[1]]', 1)).toThrow('other than content')
  })
})

describe('fillsToWrite', () => {
  const span = { startRow: 1, endRow: 2, startColumn: 0, endColumn: 0, value: null }

  it('names the sheet and leaves a kept cell undefined', () => {
    const fills = [
      { sheetId: 's1', ...span, formula: '=A1' },
      { sheetId: 's1', ...span, values: packCells([undefined, 5]) },
    ]
    expect(fillsToWrite(request({ bulkConstantFills: fills }), (id) => `name of ${id}`)).toEqual([
      { sheetName: 'name of s1', ...span, formula: '=A1' },
      { sheetName: 'name of s1', ...span, values: [undefined, 5] },
    ])
  })

  it('takes no error value, which only a formula has', () => {
    const fills = [{ sheetId: 's1', ...span, values: packCells([1, { error: '#N/A' }]) }]
    expect(() => fillsToWrite(request({ bulkConstantFills: fills }), String)).toThrow('error value')
  })
})

describe('formulaResultsToWrite', () => {
  it('joins the results of a sheet, whether they came by cell or by column', () => {
    const given = request({
      formulaValues: [{ sheetId: 's1', row: 3, column: 2, value: 7 }],
      formulaColumns: [{ sheetId: 's1', column: 4, row: 1, count: 2, values: packCells([1, 'b']) }],
    })
    expect(formulaResultsToWrite(given, () => 'Data')).toEqual([
      {
        sheetName: 'Data',
        cells: [{ row: 3, column: 2, value: 7 }],
        columns: [{ column: 4, row: 1, values: [1, 'b'] }],
      },
    ])
  })
})
