/**
 * A table's stripes, header and edges stay in their places when cells are
 * sorted, inserted, pasted or filtered (Excel ref: a sorted TableStyleMedium2
 * keeps its stripes, and the file gets no fill of them).
 */
import {
  ObjectMatrix,
  Styles,
  type ICellData,
  type IStyleData,
  type Nullable,
} from '@univerjs/core'
import { describe, expect, it } from 'vitest'

import { createEditJournal, recordSetRangeValues } from '../src/renderer/edit-journal'
import { TableBands, withoutTableLook, type FileTable } from '../src/renderer/table-bands'
import type { LazyWorkbookState, UniverRuntime } from '../src/renderer/univer-state'
import { applyTableBanding } from '../src/renderer/univer-sync'

const STRIPE = '#DCE6F2'
const HEADER = '#4F81BD'
const ROWS = 9
const COLUMNS = 3

const table = (more: Partial<FileTable> = {}): FileTable =>
  ({
    range: { startRow: 0, startColumn: 0, endRow: ROWS - 1, endColumn: COLUMNS - 1 },
    headerRowCount: 1,
    showRowStripes: true,
    showColumnStripes: false,
    styleName: 'TableStyleMedium2',
    headerFill: HEADER,
    stripeFill: STRIPE,
    borderColor: '#4F81BD',
    ...more,
  }) as FileTable

const whole = { startRow: 0, startColumn: 0, endRow: ROWS - 1, endColumn: COLUMNS - 1 }
const PLAIN: IStyleData = { ff: 'Calibri', fs: 11, bg: { rgb: '' }, cl: { rgb: '#000000' } }
const YELLOW: IStyleData = { ...PLAIN, bg: { rgb: '#FFFF00' } }

/** A sheet as the loader leaves it: row numbers in the first column, yellow cells where asked. */
function loaded(given: FileTable, yellow: readonly string[] = []) {
  const styles = new Styles()
  const cells: ICellData[][] = Array.from({ length: ROWS }, (_row, row) =>
    Array.from({ length: COLUMNS }, (_column, column) => ({
      ...(column === 0 ? { v: row } : {}),
      s: yellow.includes(`${row}:${column}`) ? YELLOW : PLAIN,
    })),
  )
  applyTableBanding(cells, whole, [given])
  const matrix = new ObjectMatrix<Nullable<ICellData>>()
  cells.forEach((line, row) =>
    line.forEach((cell, column) =>
      matrix.setValue(row, column, { ...cell, s: styles.setValue(cell.s as IStyleData) }),
    ),
  )
  const style = (row: number, column: number): IStyleData | undefined =>
    (styles.getStyleByCell(matrix.getValue(row, column)) as IStyleData | undefined) ?? undefined
  const fills = (column: number): (string | undefined)[] =>
    Array.from(
      { length: ROWS },
      (_row, row) => (style(row, column)?.bg as { rgb?: string } | undefined)?.rgb || undefined,
    )
  return { styles, matrix, fills, style }
}

const STRIPED = [
  HEADER,
  ...Array.from({ length: ROWS - 1 }, (_row, at) => (at % 2 ? undefined : STRIPE)),
]

/** Puts the rows of a sheet in another order, styles and all, as a sort does. */
function reordered(matrix: ObjectMatrix<Nullable<ICellData>>, from: readonly number[]): void {
  const before = from.map((source) =>
    Array.from({ length: COLUMNS }, (_column, column) => matrix.getValue(source, column)),
  )
  before.forEach((line, row) =>
    line.forEach((cell, column) => {
      if (cell) matrix.setValue(row, column, cell)
      else matrix.realDeleteValue(row, column)
    }),
  )
}

describe('TableBands', () => {
  it('keeps the stripes in place when rows change places', () => {
    const { styles, matrix, fills, style } = loaded(table(), ['3:1'])
    const from = [0, 3, 5, 7, 8, 2, 1, 4, 6]
    reordered(matrix, from)
    new TableBands(styles, [table()]).relay(matrix, whole, { sourceOf: (row) => from[row]! })
    expect(fills(0)).toEqual(STRIPED)
    expect(fills(1)).toEqual(STRIPED.map((fill, row) => (row === 1 ? '#FFFF00' : fill)))
    expect(matrix.getValue(1, 0)?.v).toBe(3)
    // The outer edge stays with the last row and does not go along with the one that was there.
    expect(style(ROWS - 1, 0)?.bd?.b).toBeDefined()
    expect(style(4, 0)?.bd?.b).toBeUndefined()
  })
})

describe('what the journal is given of a written cell', () => {
  it('is the cell without the stripe, with the formats that are its own', () => {
    const { styles } = loaded(table())
    const editJournal = createEditJournal()
    const runtime = {
      univerAPI: {
        getActiveWorkbook: () => ({ getWorkbook: () => ({ getStyles: () => styles }) }),
      },
    } as unknown as UniverRuntime
    const state = {
      editJournal,
      streamAliases: new Map(),
      file: { sheets: [{ id: 'sheet-1', tables: [table()] }] },
    } as unknown as LazyWorkbookState
    // a row put in below a bold cell of a striped row gets its look
    const striped: IStyleData = { ...PLAIN, bl: 1, bg: { rgb: STRIPE } }
    const written = withoutTableLook(runtime, state, 'sheet-1', { 2: { 1: { s: striped } } })
    expect(written).toEqual({ 2: { 1: { s: { ...PLAIN, bl: 1 } } } })
    const [entry] = recordSetRangeValues(editJournal, 'sheet-1', written)
    expect(entry?.style).toMatchObject({ bold: true })
    expect(entry?.style?.fillColor ?? null).toBeNull()
  })
})
