/** AutoFilter read from the cells of a workbook that is all in the grid. */
import { SheetsFilterService } from '@univerjs/sheets-filter'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { filterValueSource, installWideFilter } from '../src/renderer/wide-filter'
import { openBook, span, UNIT, type Book } from './live-workbook'

vi.hoisted(() => {
  Object.assign(globalThis, { Path2D: class {} })
})

let book: Book
afterEach(() => book.dispose())

const ROWS = 25_000

/** A heading, then A: rates shown as percentages, B: =A*100 kept by the app, one blank in A. */
async function open() {
  book = await openBook({
    styles: { pct: { n: { pattern: '0%' } } },
    sheets: [
      {
        id: 's1',
        name: 'S',
        rows: ROWS,
        cell: (row, column) => {
          if (row === 0) return { v: column === 0 ? 'rate' : 'x100', t: 1 }
          if (column === 0 && row !== 3) return { v: (row % 4) / 4, t: 2, s: 'pct' }
          return undefined
        },
        formulas: [{ column: 1, row: 1, count: ROWS - 1, text: '=A2*100' }],
      },
    ],
  })
  installWideFilter({ runtime: book.runtime, lazyWorkbookRef: book.lazyWorkbookRef })
  await book.run('sheet.command.set-filter-range', { ...book.at(), range: span(0, ROWS - 1, 0, 1) })
}

const filterBy = (col: number, criteria: object | null) =>
  book.run('sheet.command.set-filter-criteria', { ...book.at(), col, criteria })

const hidden = () =>
  book.univer.__getInjector().get(SheetsFilterService).getFilterModel(UNIT, 's1')!.filteredOutRows

const rowsWhere = (keep: (row: number) => boolean) =>
  Array.from({ length: ROWS - 1 }, (_row, at) => at + 1).filter((row) => !keep(row))

const sorted = () => [...hidden()].sort((a, b) => a - b)

describe('wide filter', { timeout: 60_000 }, () => {
  it('filters by the values as the cells show them', async () => {
    await open()
    await filterBy(0, { colId: 0, filters: { filters: ['25%', '50%'] } })
    expect(sorted()).toEqual(rowsWhere((row) => row !== 3 && (row % 4 === 1 || row % 4 === 2)))
    await filterBy(0, { colId: 0, filters: { blank: true } })
    expect(sorted()).toEqual(rowsWhere((row) => row === 3))
  })

  it('tries a condition on the number itself, on formula results too', async () => {
    await open()
    await filterBy(1, {
      colId: 1,
      customFilters: { customFilters: [{ val: '50', operator: 'greaterThanOrEqual' }] },
    })
    // row 4 has a blank in A: the result is 0
    expect(sorted()).toEqual(rowsWhere((row) => row !== 3 && row % 4 >= 2))
  })

  it('lists for the filter panel what the column shows', async () => {
    await open()
    const entries = [...filterValueSource(book.sheet()).iterateByColumn(span(1, 4, 0))]
    expect(entries.map((entry) => (entry.value as { v?: unknown } | null)?.v ?? null)).toEqual([
      '25%',
      '50%',
      null,
      '0%',
    ])
  })
})
