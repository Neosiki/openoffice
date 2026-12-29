/**
 * One format for many cells (cell-restyle.ts), the texts cells show
 * (shown-text.ts), a new theme over a loaded workbook (grid-theme.ts) and the
 * small reads of the grid beside them.
 */
import {
  CellValueType,
  LocaleType,
  LogLevel,
  Univer,
  UniverInstanceType,
  type ICellData,
  type IStyleData,
  type IWorksheetData,
  type Workbook,
} from '@univerjs/core'
import { UniverSheetsPlugin } from '@univerjs/sheets'
import { describe, expect, it } from 'vitest'

import { restyle, Stretches } from '../src/renderer/cell-restyle'
import { rethemeGrid } from '../src/renderer/grid-theme'
import { allDigits, shownTextReader } from '../src/renderer/shown-text'
import { toUniverStyle } from '../src/renderer/univer-sync'
import type { UniverRuntime } from '../src/renderer/univer-state'
import { highestOf, lowestOf } from '../src/renderer/value-reach'
import { workbookData } from '../src/renderer/workbook-data'
import type { WorkbookFile } from '../src/shared/desktop-api'

let opened = 0

function grid(
  cellData: Record<number, Record<number, ICellData>>,
  styles: Record<string, IStyleData> = {},
  sheet: Partial<IWorksheetData> = {},
) {
  const univer = new Univer({ logLevel: LogLevel.SILENT, locale: LocaleType.EN_US, locales: {} })
  univer.registerPlugin(UniverSheetsPlugin)
  opened += 1
  const workbook = univer.createUnit(UniverInstanceType.UNIVER_SHEET, {
    id: `grid-${opened}`,
    name: 'wb',
    styles,
    sheetOrder: ['s1'],
    sheets: {
      s1: { id: 's1', name: 'S1', rowCount: 20, columnCount: 5, cellData, ...sheet },
    },
  }) as unknown as Workbook
  const worksheet = workbook.getSheetBySheetId('s1')!
  const cell = (row: number, column: number) => worksheet.getCellMatrix().getValue(row, column)
  const styleOf = (row: number, column: number): IStyleData | undefined => {
    const s = cell(row, column)?.s
    return (typeof s === 'string' ? workbook.getStyles().get(s) : s) ?? undefined
  }
  return { workbook, worksheet, cell, styleOf }
}

const span = (startRow: number, endRow: number, startColumn = 0, endColumn = 0) => ({
  startRow,
  endRow,
  startColumn,
  endColumn,
})

describe('one format for many cells', () => {
  const styles = { italic: { it: 1 }, red: { cl: { rgb: '#FF0000' } } }

  it('lays it over what each cell had and tells what that was', () => {
    const { workbook, worksheet, styleOf } = grid(
      {
        0: { 0: { v: 1, s: 'italic' } },
        1: { 0: { v: 2, s: 'italic' } },
        2: { 0: { v: 3, s: 'red' } },
      },
      styles,
    )
    const { styles: before } = restyle(workbook.getStyles(), worksheet, {
      spans: [span(0, 3)],
      style: { bl: 1 },
      columns: false,
    })
    expect(styleOf(0, 0)).toMatchObject({ it: 1, bl: 1 })
    expect(styleOf(1, 0)).toMatchObject({ it: 1, bl: 1 })
    expect(styleOf(2, 0)).toMatchObject({ cl: { rgb: '#FF0000' }, bl: 1 })
    // a blank cell of the span gets the format too
    expect(styleOf(3, 0)).toMatchObject({ bl: 1 })
    expect(before.map(({ row, count, what }) => [row, count, what])).toEqual([
      [0, 2, 'italic'],
      [2, 1, 'red'],
      [3, 1, null],
    ])
  })

  it('takes every format away when given none', () => {
    const { workbook, worksheet, cell } = grid({ 0: { 0: { v: 1, s: 'italic' } } }, styles)
    restyle(workbook.getStyles(), worksheet, { spans: [span(0, 1)], style: null, columns: false })
    expect(cell(0, 0)).toEqual({ v: 1 })
    expect(cell(1, 0)?.s).toBeUndefined()
  })

  it('leaves blank cells of whole columns to the format of the column', () => {
    const { workbook, worksheet, cell } = grid({ 0: { 0: { v: 1 } } })
    const { columns } = restyle(workbook.getStyles(), worksheet, {
      spans: [span(0, 19)],
      style: { bl: 1 },
      columns: true,
    })
    expect(cell(5, 0)).toBeUndefined()
    const column = worksheet.getColumnStyle(0)
    expect(typeof column === 'string' ? workbook.getStyles().get(column) : column).toMatchObject({
      bl: 1,
    })
    expect(columns).toEqual([[0, undefined]])
  })

  it('keeps a cell with formats inside its text whole, for the undo', () => {
    const p = {
      id: 'd',
      body: { dataStream: 'ab\r\n', textRuns: [{ st: 0, ed: 1, ts: { it: 1 } }] },
      documentStyle: {},
    }
    const { workbook, worksheet } = grid({ 0: { 0: { p } as ICellData } })
    const { rich, styles: plain } = restyle(workbook.getStyles(), worksheet, {
      spans: [span(0, 0)],
      style: { bl: 1 },
      columns: false,
    })
    expect(plain).toEqual([])
    expect(rich).toHaveLength(1)
    expect(rich[0]![2].p?.body?.textRuns?.[0]?.ts).toEqual({ it: 1 })
  })

  it('joins cells into a stretch only where the rows go on without a gap', () => {
    const stretches = new Stretches<string>()
    stretches.add(0, 0, 'a')
    stretches.add(0, 1, 'a')
    stretches.add(1, 0, 'a')
    stretches.add(3, 0, 'a')
    stretches.add(4, 0, 'b')
    expect(stretches.all.map(({ row, column, count }) => [row, column, count])).toEqual([
      [0, 0, 2],
      [0, 1, 1],
      [3, 0, 1],
      [4, 0, 1],
    ])
  })
})

describe('the text a cell shows', () => {
  const styles = {
    percent: { n: { pattern: '0.00%' } },
    day: { n: { pattern: 'yyyy-mm-dd' } },
    units: { n: { pattern: '0;0;0;@" units"' } },
  }
  const runtime = {
    univer: { __getInjector: () => ({ get: () => ({ locale: 'en' }) }) },
  } as unknown as UniverRuntime

  const reader = (
    options: Parameters<typeof shownTextReader>[3] = {},
    sheet: Partial<IWorksheetData> = {},
  ) => {
    const { workbook, worksheet } = grid({}, styles, sheet)
    const read = shownTextReader(runtime, worksheet, workbook, options)
    return (cell: ICellData, column = 0) => read(cell, column)
  }
  const number = (v: number, more: ICellData = {}): ICellData => ({
    v,
    t: CellValueType.NUMBER,
    ...more,
  })

  it('is what the format of the cell makes of the value', () => {
    const read = reader()
    expect(read(number(0.125, { s: 'percent' }))).toBe('12.50%')
    expect(read(number(0.5, { s: 'percent' }))).toBe('50.00%')
    expect(read({ v: '0.25', t: CellValueType.NUMBER, s: 'percent' })).toBe('25.00%')
    expect(read({ v: 'seven', s: 'units' })).toBe('seven units')
    expect(read({ v: 'seven', s: 'percent' })).toBe('seven')
  })

  it('takes the format of the column where the cell has none', () => {
    const read = reader({}, { columnData: { 1: { s: 'percent' } } })
    expect(read(number(0.5), 1)).toBe('50.00%')
    expect(read(number(0.5), 0)).toBe('0.5')
  })

  it('shortens a long number as the grid does, or gives all its digits', () => {
    expect(reader()(number(123456789012))).toMatch(/^1\.23457E\+11$/)
    expect(reader({ digits: 'all' })(number(123456789012))).toBe('123456789012')
    expect(reader({ digits: 'all' })(number(0.1 + 0.2))).toBe('0.3')
    expect(allDigits(1e21)).toBe('1E+21')
    expect(allDigits(-1.5e-7)).toBe('-1.5E-07')
  })

  it('counts typed days of a 1904 workbook from 1904, and formula results from 1900', () => {
    const read = reader({ date1904: true })
    expect(read(number(1, { s: 'day' }))).toBe('1904-01-02')
    expect(read(number(1, { s: 'day', f: '=1' }))).toBe('1900-01-01')
  })

  it('shows booleans, errors and written texts as they read', () => {
    const read = reader()
    expect(read({ v: 1, t: CellValueType.BOOLEAN })).toBe('TRUE')
    expect(read({ v: 0, t: CellValueType.BOOLEAN })).toBe('FALSE')
    expect(read({ v: '#DIV/0!', s: 'units' })).toBe('#DIV/0!')
    expect(read({ v: '007', t: CellValueType.FORCE_STRING, s: 'units' })).toBe('007')
    expect(read({ p: { body: { dataStream: 'rich' } } } as unknown as ICellData)).toBe('rich')
    expect(read({})).toBeNull()
  })
})

describe('a new theme over a loaded workbook', () => {
  type FileStyle = WorkbookFile['styles'][number]
  const fileStyle = (more: Partial<FileStyle>): FileStyle => ({
    bold: false,
    italic: false,
    underline: false,
    strikethrough: false,
    wrapText: false,
    diagonalUp: false,
    diagonalDown: false,
    ...more,
  })
  const theme = (accent: string, font: string): FileStyle[] => [
    fileStyle({
      fontColor: accent,
      fontFamily: font,
      fillColor: accent,
      borderTop: { style: 'thin', color: accent },
    }),
  ]
  const before = theme('#4472C4', 'Calibri')
  const after = theme('#C00000', 'Aptos')

  it('changes what came from the theme, in every cell that has it, and nothing else', () => {
    const own = { cl: { rgb: '#00B050' }, ff: 'Arial' }
    const { workbook, styleOf } = grid(
      { 0: { 0: { v: 1, s: 'themed' }, 1: { v: 2, s: 'own' } } },
      { themed: { ...toUniverStyle(before[0]!), bl: 1 }, own },
    )
    const runtime = {
      univerAPI: { getActiveWorkbook: () => ({ getWorkbook: () => workbook }) },
      univer: { __getInjector: () => ({ get: () => ({ getRenderById: () => null }) }) },
    } as unknown as UniverRuntime
    rethemeGrid(runtime, before, after)
    expect(styleOf(0, 0)).toMatchObject({
      bl: 1,
      ff: 'Aptos',
      cl: { rgb: '#C00000' },
      bg: { rgb: '#C00000' },
      bd: { t: { cl: { rgb: '#C00000' } } },
    })
    expect(styleOf(0, 1)).toEqual(own)
  })
})

describe('reading the grid', () => {
  it('gives the workbook data itself, not a copy of every cell', () => {
    const { workbook } = grid({ 0: { 0: { v: 1 } } })
    const facade = { getWorkbook: () => workbook }
    const data = workbookData(facade)
    expect(data.sheets['s1']?.cellData?.[0]?.[0]?.v).toBe(1)
    workbook.getSheetBySheetId('s1')!.getCellMatrix().setValue(0, 0, { v: 2 })
    expect(data.sheets['s1']?.cellData?.[0]?.[0]?.v).toBe(2)
  })

  it('finds the highest and lowest of more values than a call can take', () => {
    const many = Array.from({ length: 500_000 }, (_, at) => at - 100)
    expect(highestOf(many)).toBe(499_899)
    expect(lowestOf(many)).toBe(-100)
    expect(highestOf([])).toBe(-Infinity)
    expect(lowestOf([])).toBe(Infinity)
  })
})
