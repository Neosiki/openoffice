/** The results a save writes next to formulas that the app calculates itself. */
import { afterEach, describe, expect, it, vi } from 'vitest'

import { refreshedFormulaValues, type SaveFormulaValues } from '../src/renderer/save-formula-values'
import { unpackCells } from '../src/shared/cell-list'
import { openBook, usualSheet, type Book } from './live-workbook'

let book: Book
afterEach(() => book.dispose())

const saved = (): Promise<SaveFormulaValues> =>
  refreshedFormulaValues(book.runtime, book.state, () => true)

/** What the file has for the columns below. */
const resultsAt = (row: number, column: number, rows: number) => {
  const n = row + 1
  const values = [n, `item ${row % 10}`, n * 2, n * (n + 1), `item ${row % 10}!`]
  if (column === 5) return row === 0 ? { v: '#DIV/0!', t: 1 } : undefined
  return row < rows && column < 5 ? { v: values[column]!, t: column % 3 === 1 ? 1 : 2 } : undefined
}

describe('refreshedFormulaValues of a loaded workbook', { timeout: 60_000 }, () => {
  it('has a column of results for each filled column an edit reaches', async () => {
    const rows = 3000
    book = await openBook({
      sheets: [
        {
          ...usualSheet(rows),
          cell: (row, column) => resultsAt(row, column, rows),
          formulas: [
            { column: 2, row: 0, count: rows, text: '=A1*2' },
            { column: 3, row: 0, count: rows, text: '=SUM(C$1:C1)' },
            { column: 4, row: 0, count: rows, text: '=B1&"!"' },
            { column: 5, row: 0, count: 1, text: `=SUM(D1:D${rows})/0` },
          ],
        },
      ],
    })
    await book.type(999, 0, { v: 0, t: 2 })
    const { values, columns = [], complete } = await saved()
    expect(complete).toBe(true)
    // Column E does not read what was typed: the file keeps its results.
    const spans = columns.map(({ column, row, count }) => [column, row, count])
    expect(spans.sort()).toEqual([[3, 999, 2001]])
    const totals = unpackCells(columns[0]!.values, 2001)
    expect(totals[0]).toBe(999 * 1000)
    expect(totals[2000]).toBe(rows * (rows + 1) - 2000)
    expect(values).toEqual(
      expect.arrayContaining([
        { sheetId: 's1', row: 999, column: 2, value: 0 },
        { sheetId: 's1', row: 0, column: 5, value: { error: '#DIV/0!' } },
      ]),
    )
    expect(values).toHaveLength(2)
  })

  it('leaves the file its results for formulas the app does not calculate', async () => {
    book = await openBook({
      sheets: [
        {
          ...usualSheet(200),
          cell: (row, column) =>
            column === 0 ? { v: row, t: 2 } : column === 2 ? { v: 7, t: 2 } : undefined,
          formulas: [{ column: 2, row: 0, count: 200, text: '=SUM([1]Sheet1!A1,A1)' }],
        },
      ],
    })
    await book.type(3, 1, { v: 1, t: 2 })
    expect(await saved()).toEqual({ values: [], columns: [], complete: true })
    expect(book.onKept).not.toHaveBeenCalled()
    // Row 4 reads this one, and whoever knows the other workbook has to work it out.
    await book.type(3, 0, { v: 1, t: 2 })
    expect(await saved()).toEqual({ values: [], columns: [], complete: false })
    expect(book.onKept).toHaveBeenLastCalledWith(1)
  })

  it('does not wait for a workbook that was closed', async () => {
    book = await openBook({ sheets: [usualSheet(100)] })
    vi.spyOn(book.live, 'idle', 'get').mockReturnValue(false)
    const found = await refreshedFormulaValues(book.runtime, book.state, () => false)
    expect(found).toMatchObject({ values: [], complete: false })
  })
})
