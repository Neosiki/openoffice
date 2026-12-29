/** A blank cell that gets content takes the format of its row or column. */
import { afterEach, describe, expect, it, vi } from 'vitest'

import { installLineFormats, withLineFormats } from '../src/renderer/line-formats'
import { openBook, span, type Book } from './live-workbook'

vi.hoisted(() => {
  Object.assign(globalThis, { Path2D: class {} })
})

let book: Book
let installed: { dispose(): void } | undefined
afterEach(() => {
  installed?.dispose()
  book.dispose()
})

/** Column B is formatted as a percentage, row 4 is bold. */
async function open() {
  book = await openBook({
    styles: { pct: { n: { pattern: '0%' } }, bold: { bl: 1 }, red: { cl: { rgb: '#f00' } } },
    sheets: [
      {
        id: 's1',
        name: 'S',
        rows: 20,
        cell: (row, column) => (row === 1 && column === 1 ? { v: 1, t: 2, s: 'red' } : undefined),
      },
    ],
  })
  book.sheet().getColumnManager().getColumnOrCreate(1).s = 'pct'
  book.sheet().getRowManager().getRowOrCreate(3).s = 'bold'
  return book
}

describe('line formats', { timeout: 60_000 }, () => {
  it('are written with content into blank cells without a format of their own', async () => {
    await open()
    const sheet = book.sheet()
    const styles = book.workbook.getStyles()
    const range = span(0, 3, 0, 1)
    const cells = withLineFormats(sheet, styles, { v: 0.5 }, [range])!
    expect(cells[0]![1]!.s).toEqual({ n: { pattern: '0%' } })
    expect(cells[3]![0]!.s).toEqual({ bl: 1 })
    // the row goes before the column
    expect(cells[3]![1]!.s).toEqual({ bl: 1 })
    expect(cells[0]![0]).toEqual({ v: 0.5 })
    expect(cells[1]![1]).toEqual({ v: 0.5 })
    // what is given with the content counts over the line's
    const given = withLineFormats(sheet, styles, { 0: { 1: { v: 1, s: { it: 1 } } } }, [])!
    expect(given[0]![1]!.s).toEqual({ n: { pattern: '0%' }, it: 1 })
    expect(withLineFormats(sheet, styles, { v: '' }, [range])).toBeNull()
    expect(withLineFormats(sheet, styles, { v: 1 }, [span(0, 2, 0)])).toBeNull()
  })

  it('come with a value typed in, and go with it on undo', async () => {
    await open()
    installed = installLineFormats(book.runtime)
    await book.type(5, 1, { v: 0.25, t: 2 })
    expect(book.value(5, 1)).toBe(0.25)
    expect(book.styleOf(5, 1)).toEqual({ n: { pattern: '0%' } })
    expect(book.saved().cells).toEqual([
      expect.objectContaining({ row: 5, column: 1, value: 0.25, style: expect.anything() }),
    ])
    await book.undo()
    expect(book.raw(5, 1)?.v).toBeUndefined()
    expect(book.journalSize()).toBe(0)
  })
})
