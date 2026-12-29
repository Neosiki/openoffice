/**
 * Fitting a column looks at all of its cells, not only at those about the
 * screen: the longest value may be far down.
 */
import {
  LocaleType,
  LogLevel,
  Univer,
  UniverInstanceType,
  type ICellData,
  type IWorksheetData,
  type Workbook,
  type Worksheet,
} from '@univerjs/core'
import { UniverSheetsPlugin } from '@univerjs/sheets'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import {
  installColumnAutofit,
  mergedRows,
  TextWidths,
  Widest,
  widestRows,
} from '../src/renderer/column-autofit'

const ROWS = 20_000
const CHARACTER = 7

let opened = 0

function sheetOf(
  cells: Record<number, Record<number, ICellData>>,
  more: Partial<IWorksheetData> = {},
  rows = ROWS,
): Worksheet {
  const univer = new Univer({ logLevel: LogLevel.SILENT, locale: LocaleType.EN_US, locales: {} })
  univer.registerPlugin(UniverSheetsPlugin)
  opened += 1
  const workbook = univer.createUnit(UniverInstanceType.UNIVER_SHEET, {
    id: `fit-${opened}`,
    name: 'wb',
    styles: {},
    sheetOrder: ['s1'],
    sheets: {
      s1: { id: 's1', name: 'S1', rowCount: rows, columnCount: 4, cellData: cells, ...more },
    },
  }) as unknown as Workbook
  return workbook.getSheetBySheetId('s1')!
}

/** A column of short texts with one long one far below. */
function column(long: string, at: number, rows = ROWS): Record<number, Record<number, ICellData>> {
  const cells: Record<number, Record<number, ICellData>> = {}
  for (let row = 0; row < rows; row += 1) cells[row] = { 0: { v: 'ab' } }
  cells[at] = { 0: { v: long } }
  return cells
}

const plainWidths = () => new TextWidths((text) => text.length * CHARACTER)

describe('the rows that may hold the widest cell', () => {
  const LONG = 'a much longer value than any other'

  it('include a long value far below the screen', () => {
    const rows = widestRows(sheetOf(column(LONG, 15_000)), 0, ROWS, new Set(), plainWidths)
    expect(rows.has(15_000)).toBe(true)
    expect(rows.size).toBeLessThan(20)
  })

  it('leave out hidden rows and cells that a merge takes away', () => {
    const cells = column(LONG, 15_000)
    cells[16_000] = { 0: { v: `${LONG} and longer` } }
    cells[17_000] = { 0: { v: `${LONG} and longer still` } }
    const sheet = sheetOf(cells, {
      rowData: { 16_000: { hd: 1 } },
      mergeData: [{ startRow: 17_000, endRow: 17_000, startColumn: 0, endColumn: 2 }],
    })
    const rows = widestRows(sheet, 0, ROWS, mergedRows(sheet, 0), plainWidths)
    expect(rows.has(15_000)).toBe(true)
    expect(rows.has(16_000)).toBe(false)
    expect(rows.has(17_000)).toBe(false)
  })

  it('go by the longest line of a text with line breaks', () => {
    const cells = column(LONG, 15_000)
    const lines = Array.from({ length: 20 }, () => 'abcd').join('\n')
    for (let row = 100; row < 120; row += 1) cells[row] = { 0: { v: lines } }
    const rows = widestRows(sheetOf(cells), 0, ROWS, new Set(), plainWidths)
    expect(rows.has(15_000)).toBe(true)
  })

  it('keeps the merged cells of the column itself but the first', () => {
    const sheet = sheetOf(
      {},
      {
        mergeData: [{ startRow: 2, endRow: 4, startColumn: 1, endColumn: 1 }],
      },
    )
    expect([...mergedRows(sheet, 1)]).toEqual([3, 4])
    expect([...mergedRows(sheet, 0)]).toEqual([])
  })
})

describe('the widest of those offered', () => {
  it('stays the widest however they come', () => {
    const widest = new Widest(3)
    for (const [row, width] of [5, 9, 1, 7, 9, 2, 8].entries()) widest.offer(row, width)
    expect(widest.rows).toEqual([1, 4, 6])
  })

  it('adds up what each character measures, asking once for each', () => {
    const measure = vi.fn((text: string) => (text === '가' ? 12 : 6))
    const widths = new TextWidths(measure)
    expect(widths.of('aa가가')).toBe(36)
    expect(widths.of('a가')).toBe(18)
    expect(measure).toHaveBeenCalledTimes(2)
  })
})

describe('fitting a column', () => {
  beforeAll(() => {
    vi.stubGlobal('document', {
      createElement: () => ({
        getContext: () => ({
          font: '',
          measureText: (text: string) => ({ width: text.length * CHARACTER }),
        }),
      }),
    })
  })
  afterAll(() => vi.unstubAllGlobals())

  /** Univer's skeleton as far as the fitting asks it. */
  function fit(sheet: Worksheet): number {
    const proto = {
      _calculateColWidth: () => -1,
    } as unknown as Parameters<typeof installColumnAutofit>[0] & object
    installColumnAutofit(proto)
    const skeleton = Object.assign(Object.create(proto) as object, {
      worksheet: sheet,
      getColWidth: () => 64,
      visibleRangeByViewportKey: () => ({ startRow: 0, endRow: 30 }),
      _getMeasuredWidthByCell: (cell: ICellData) => String(cell.v).length * CHARACTER,
    }) as unknown as { _calculateColWidth(column: number): number }
    return skeleton._calculateColWidth(0)
  }

  it('is as wide as a value fifteen thousand rows down', () => {
    expect(fit(sheetOf(column('x'.repeat(40), 15_000)))).toBe(40 * CHARACTER)
  })

  it('stops where Excel does, however long a value is', () => {
    expect(fit(sheetOf(column('x'.repeat(1_000), 15_000)))).toBe(2000)
  })

  it('leaves the width of an empty column, and short sheets to Univer', () => {
    expect(fit(sheetOf({ [ROWS - 1]: { 1: { v: 'elsewhere' } } }))).toBe(64)
    expect(fit(sheetOf(column('abc', 5, 100), {}, 100))).toBe(-1)
  })
})
