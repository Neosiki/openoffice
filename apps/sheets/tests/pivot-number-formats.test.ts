/** The number formats a pivot table reads its source with. */
import '@univerjs/sheets-numfmt/facade'
import { afterEach, describe, expect, it } from 'vitest'

import { pivotSource, readPivotSourceGrid } from '../src/renderer/workbook-ops'
import { openBook, type Book } from './live-workbook'

let book: Book
afterEach(() => book.dispose())

const pattern = (text: string) => ({ n: { pattern: text } })

describe('pivotSource', () => {
  it('has the format of the cell, or else of its row, or else of its column', async () => {
    book = await openBook({
      styles: { day: pattern('yyyy-mm-dd'), bold: { bl: 1 } },
      sheets: [
        {
          ...{ id: 's1', name: 'Data', rows: 6, columns: 4 },
          cell: (row, column) => {
            if (row === 0) return { v: `h${column}`, t: 1 }
            const s = row === 1 && column === 0 ? 'day' : row === 2 ? 'bold' : undefined
            return { v: 45_000 + row, t: 2, ...(s ? { s } : {}) }
          },
        },
      ],
    })
    const { runtime, workbook } = book
    const sheet = runtime.univerAPI.getActiveWorkbook()!.getActiveSheet()
    const model = sheet.getSheet()
    model.getColumnManager().getColumnOrCreate(1).s = pattern('0.00')
    model.getRowManager().getRowOrCreate(3).s = pattern('0%')
    const range = sheet.getRange('A1:C5')
    const source = pivotSource(workbook, sheet, range)
    const formats = source.getNumberFormats()
    // As the range tells them itself, which takes seconds in a large sheet.
    expect(formats).toEqual(range.getNumberFormats())
    expect(formats[1]).toEqual(['yyyy-mm-dd', '0.00', ''])
    expect(formats[3]).toEqual(['0%', '0%', '0%'])
    expect(readPivotSourceGrid(source, false)[1]).toEqual(['2023-03-16', '45001.00', 45_001])
  })
})
