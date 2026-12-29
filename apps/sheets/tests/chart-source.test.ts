import { ObjectMatrix, type ICellData, type Nullable } from '@univerjs/core'
import { describe, expect, it } from 'vitest'

import { areaRef, chartedArea, chartGridOf, isSameVector } from '../src/renderer/chart-source'
import type { LazyWorkbookState, UniverWorksheet } from '../src/renderer/univer-state'

const ROWS = 1_000
const COLUMNS = 26

/** A sheet with a table in B2:D10, one cell far below it, and room to spare. */
function sheetWith(cells: Record<string, ICellData>): UniverWorksheet {
  const matrix = new ObjectMatrix<Nullable<ICellData>>()
  for (const [at, cell] of Object.entries(cells)) {
    const [row, column] = at.split(':').map(Number)
    matrix.setValue(row!, column!, cell)
  }
  const sheet = {
    getCellMatrix: () => matrix,
    getRowCount: () => ROWS,
    getColumnCount: () => COLUMNS,
  }
  return { getSheet: () => sheet, getSheetId: () => 'sheet-1' } as unknown as UniverWorksheet
}

const table: Record<string, ICellData> = {}
for (let row = 1; row < 10; row += 1) {
  for (let column = 1; column < 4; column += 1) table[`${row}:${column}`] = { v: row * column }
}
table['60:1'] = { v: 'a note' }
// formats alone are not data
table['80:2'] = { s: 'yellow' }

const whole = { startRow: 0, endRow: ROWS - 1, startColumn: 0, endColumn: COLUMNS - 1 }
const columns = (startColumn: number, endColumn: number) => ({ ...whole, startColumn, endColumn })
const partly = (rowCount: number): LazyWorkbookState =>
  ({
    formulaMode: false,
    flags: { preloadComplete: false, preloadRunning: false },
    file: { sheets: [{ id: 'sheet-1', rowCount, columnCount: 5 }] },
    editJournal: { structuralOps: new Map() },
  }) as unknown as LazyWorkbookState

describe('the part of a selection that is charted', () => {
  it('ends whole columns at the last value in them', () => {
    const sheet = sheetWith(table)
    expect(areaRef(chartedArea(null, sheet, columns(1, 3)))).toBe('B1:D61')
    expect(areaRef(chartedArea(null, sheet, columns(2, 3)))).toBe('C1:D10')
  })

  it('ends whole rows at their last value, and the whole sheet at both', () => {
    const sheet = sheetWith(table)
    expect(areaRef(chartedArea(null, sheet, { ...whole, startRow: 1, endRow: 3 }))).toBe('A2:D4')
    expect(areaRef(chartedArea(null, sheet, whole))).toBe('A1:D61')
  })

  it('takes the block around a single cell', () => {
    const cell = { startRow: 4, endRow: 4, startColumn: 2, endColumn: 2 }
    expect(areaRef(chartedArea(null, sheetWith(table), cell))).toBe('B2:D10')
  })

  it('leaves any other selection alone, empty rows and all', () => {
    const area = { startRow: 0, endRow: 499, startColumn: 1, endColumn: 2 }
    expect(chartedArea(null, sheetWith(table), area)).toEqual(area)
  })

  it('goes by the file where the grid does not have the cells yet', () => {
    const sheet = sheetWith(table)
    expect(areaRef(chartedArea(partly(700), sheet, columns(1, 3)))).toBe('B1:D700')
    expect(areaRef(chartedArea(partly(700), sheet, whole))).toBe('A1:E700')
    // written this session, below the file's last row
    const written = sheetWith({ ...table, '900:2': { v: 1 } })
    expect(areaRef(chartedArea(partly(700), written, columns(1, 3)))).toBe('B1:D901')
    const cell = { startRow: 4, endRow: 4, startColumn: 2, endColumn: 2 }
    expect(chartedArea(partly(700), sheet, cell)).toEqual(cell)
  })

  it('is one row of an empty column', () => {
    expect(areaRef(chartedArea(null, sheetWith(table), columns(9, 9)))).toBe('J1:J1')
  })
})

describe('values from the grid', () => {
  const area = { startRow: 0, endRow: 1, startColumn: 0, endColumn: 2 }

  it('are what the cells hold, not what they show', () => {
    const sheet = sheetWith({
      '0:0': { v: 0.125, s: 'percent' },
      '0:1': { p: { body: { dataStream: 'two\r\n' } } } as unknown as ICellData,
      '1:2': { v: 3, f: '=1+2' },
    })
    expect(chartGridOf(sheet, area)).toEqual({
      values: [
        [0.125, 'two', null],
        [null, null, 3],
      ],
      pendingFormula: false,
    })
  })

  it('say so when a formula has no result yet', () => {
    expect(chartGridOf(sheetWith({ '1:1': { f: '=A1' } }), area).pendingFormula).toBe(true)
    expect(chartGridOf(sheetWith({ '5:5': { f: '=A1' } }), area).pendingFormula).toBe(false)
  })
})

describe('isSameVector', () => {
  it('compares place by place', () => {
    expect(isSameVector([1, NaN, 'a'], [1, NaN, 'a'])).toBe(true)
    expect(isSameVector([1, 2], [1, 2, 3])).toBe(false)
    expect(isSameVector([1, '2'], [1, 2])).toBe(false)
  })
})
