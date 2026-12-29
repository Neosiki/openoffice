/** Formulas that name the columns of a table, in a workbook the app calculates itself. */
import '@univerjs/sheets-table/facade'
import { afterEach, describe, expect, it } from 'vitest'

import { nameCellsForTable } from '../src/renderer/table-formulas'
import { setRecalculableTables } from '../src/renderer/univer-sync'
import { openBook, usualSheet, type Book } from './live-workbook'

const ROWS = 3000
let book: Book

interface Tables {
  addTable(name: string, range: object, id: string, options: object): Promise<boolean>
  setTableName(id: string, name: string): Promise<boolean>
  removeTable(id: string): Promise<boolean>
}
const tables = (): Tables =>
  book.runtime.univerAPI.getActiveWorkbook()!.getActiveSheet() as unknown as Tables

/** A table of prices and quantities with a computed column, a share of the total, and the total. */
async function open(): Promise<void> {
  setRecalculableTables(new Set(['sales']))
  const names = ['ID', 'Price', 'Qty', 'Amount', 'Share']
  book = await openBook({
    sheets: [
      {
        ...usualSheet(ROWS + 1),
        cell: (row, column) =>
          row === 0
            ? column < 5
              ? { v: names[column]!, t: 1 }
              : undefined
            : column < 5
              ? { v: [row, 2, 5, 10, 1 / ROWS][column]!, t: 2 }
              : undefined,
        formulas: [
          {
            column: 3,
            row: 1,
            count: ROWS,
            text: '=Sales[[#This Row],[Price]]*Sales[[#This Row],[Qty]]',
          },
          {
            column: 4,
            row: 1,
            count: ROWS,
            text: '=Sales[[#This Row],[Amount]]/SUM(Sales[Amount])',
          },
        ],
      },
      {
        ...{ id: 's2', name: 'Report', rows: 20 },
        cell: (row, column) =>
          column === 0 && row < 3 ? { v: [10 * ROWS, ROWS, 1][row]!, t: 2 } : undefined,
        formulas: [
          { column: 0, row: 0, count: 1, text: '=SUM(Sales[Amount])' },
          { column: 0, row: 1, count: 1, text: '=ROWS(Sales[ID])' },
        ],
      },
    ],
  })
  const range = { startRow: 0, endRow: ROWS, startColumn: 0, endColumn: 4 }
  const columns = names.map((displayName, at) => ({ id: `c${at}`, displayName }))
  await tables().addTable('Sales', range, 'sales', { columns })
  await book.settled()
}
const report = () => [book.value(0, 0, 's2'), book.value(1, 0, 's2')]

afterEach(() => {
  setRecalculableTables(new Set())
  book.dispose()
})

describe('formulas with structured references', { timeout: 60_000 }, () => {
  it('follow an edit without the engine', async () => {
    await open()
    expect(report()).toEqual([10 * ROWS, ROWS])
    await book.type(7, 1, { v: 12, t: 2 })
    expect([book.value(7, 3), book.value(8, 3)]).toEqual([60, 10])
    expect(report()).toEqual([10 * ROWS + 50, ROWS])
    expect(book.value(ROWS, 4)).toBe(10 / (10 * ROWS + 50))
    expect(book.onKept).not.toHaveBeenCalled()
  })

  it('follow rows that come into the table and go', async () => {
    await open()
    const { run, at, settled, undo } = book
    const rows = (startRow: number, endRow: number) => ({
      ...{ startRow, endRow, startColumn: 0, endColumn: 7 },
    })
    await run('sheet.command.insert-row', {
      ...at(),
      direction: 3,
      range: rows(5, 6),
      cellValue: {},
    })
    await settled()
    expect(report()).toEqual([10 * ROWS, ROWS + 2])
    await book.type(9, 1, { v: 4, t: 2 })
    expect(book.value(9, 3)).toBe(20)
    await run('sheet.command.remove-row', { ...at(), range: rows(20, 119) })
    await settled()
    expect(report()).toEqual([10 * ROWS + 10 - 1000, ROWS - 98])
    await undo()
    expect(report()).toEqual([10 * ROWS + 10, ROWS + 2])
  })

  it('go by the name the table is given', async () => {
    await open()
    await tables().setTableName('sales', 'Sold')
    await book.settled()
    expect(book.formula(7, 4)).toBe('=Sold[[#This Row],[Amount]]/SUM(Sold[Amount])')
    await book.type(7, 1, { v: 12, t: 2 })
    expect([book.value(7, 3), ...report()]).toEqual([60, 10 * ROWS + 50, ROWS])
    const saved = book
      .saved()
      .fills.map((fill) => [fill.sheetId, fill.startRow, fill.endRow, fill.formula])
    expect(saved).toEqual(
      expect.arrayContaining([
        ['s1', 1, ROWS, '=Sold[[#This Row],[Price]]*Sold[[#This Row],[Qty]]'],
        ['s2', 0, 0, '=SUM(Sold[Amount])'],
      ]),
    )
    await book.undo()
    await book.undo()
    expect(book.formula(0, 0, 's2')).toBe('=SUM(Sales[Amount])')
    expect([book.value(7, 3), ...report()]).toEqual([10, 10 * ROWS, ROWS])
  })

  it('name the cells once the table is gone', async () => {
    await open()
    await nameCellsForTable(book.runtime, book.state, 'Sales')
    await tables().removeTable('sales')
    await book.settled()
    expect(book.formula(7, 3)).toBe('=Data!$B8*Data!$C8')
    expect(book.formula(ROWS, 4)).toBe(`=Data!$D${ROWS + 1}/SUM(Data!$D$2:$D$${ROWS + 1})`)
    await book.type(7, 1, { v: 12, t: 2 })
    expect([book.value(7, 3), ...report()]).toEqual([60, 10 * ROWS + 50, ROWS])
    const rows = book.saved().fills.find((fill) => fill.sheetId === 's2' && fill.startRow === 1)
    expect(rows?.formula).toBe(`=ROWS(Data!$A$2:$A$${ROWS + 1})`)
  })

  it('keep their results where the table is gone without that', async () => {
    await open()
    await tables().removeTable('sales')
    await book.settled()
    await book.type(7, 1, { v: 12, t: 2 })
    expect([book.value(7, 3), ...report()]).toEqual([10, 10 * ROWS, ROWS])
  })
})
