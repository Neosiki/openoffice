/** Insert Cells and Delete Cells, and the cells of an array formula, which stay together. */
import { afterEach, describe, expect, it, vi } from 'vitest'

import { openBook, ROWS, span, usualSheet, type Book } from './live-workbook'

vi.hoisted(() => {
  Object.assign(globalThis, { Path2D: class {} })
})

const LAST = ROWS - 1
let book: Book
afterEach(() => book.dispose())

/** The usual sheet, and in H a sum, one cell, and a formula that reads across. */
async function open() {
  const sheet = usualSheet()
  book = await openBook({
    styles: { bold: { bl: 1 } },
    sheets: [
      {
        ...sheet,
        columns: 12,
        cell: (row, column) =>
          row === 4 && column === 0 ? { v: 5, t: 2, s: 'bold' } : sheet.cell!(row, column),
        formulas: [
          ...sheet.formulas!,
          { column: 7, row: 0, count: 1, text: `=SUM(A1:A${ROWS})` },
          { column: 7, row: 1, count: 1, text: '=A10' },
          { column: 7, row: 2, count: 1, text: '=A6+B1' },
        ],
      },
    ],
  })
  return book.picture()
}

const undone = async (before: string[]) => {
  const after = book.picture()
  await book.undo()
  expect(book.picture()).toEqual(before)
  expect(book.journalSize()).toBe(0)
  await book.redo()
  expect(book.picture()).toEqual(after)
}

describe('cells', { timeout: 60_000 }, () => {
  it('inserted above others move them down, with every formula that reads them', async () => {
    const before = await open()
    await book.run('sheet.command.insert-range-move-down', { range: span(5, 6, 0) })
    await book.settled()
    expect([4, 5, 6, 7].map((row) => book.value(row, 0) ?? null)).toEqual([5, null, null, 6])
    expect(book.value(LAST + 2, 0)).toBe(ROWS)
    // The other columns stay, and the new cells look like the one above them.
    expect(book.value(7, 1)).toBe('item 7')
    expect(book.styleOf(5, 0)).toMatchObject({ bl: 1 })
    expect(book.formula(0, 7)).toBe(`=SUM(A1:A${ROWS + 2})`)
    expect(book.formula(1, 7)).toBe('=A12')
    expect(book.formula(2, 7)).toBe('=A8+B1')
    expect(book.formula(4, 2)).toBe('=A5*2')
    expect(book.formula(5, 2)).toBe('=A8*2')
    expect(book.value(5, 2)).toBe(12)
    await undone(before)
  })

  it('deleted bring up those below them; what read a deleted one reads nothing', async () => {
    const before = await open()
    await book.run('sheet.command.delete-range-move-up', { range: span(5, 6, 0) })
    await book.settled()
    expect([4, 5, 6].map((row) => book.value(row, 0))).toEqual([5, 8, 9])
    expect(book.value(LAST - 1, 0) ?? null).toBeNull()
    expect(book.formula(0, 7)).toBe(`=SUM(A1:A${ROWS - 2})`)
    expect(book.formula(1, 7)).toBe('=A8')
    expect(book.formula(2, 7)).toBe('=#REF!+B1')
    expect(book.formula(5, 2)).toBe('=#REF!*2')
    expect(book.formula(7, 2)).toBe('=A6*2')
    await undone(before)
  })

  it('inserted or deleted beside others move them to the right or to the left', async () => {
    const before = await open()
    await book.run('sheet.command.insert-range-move-right', { range: span(0, LAST, 1) })
    await book.settled()
    expect(book.value(3, 1) ?? null).toBeNull()
    expect(book.value(3, 2)).toBe('item 3')
    expect(book.formula(3, 3)).toBe('=A4*2')
    expect(book.formula(2, 8)).toBe('=A6+C1')
    await undone(before)
    await book.undo()
    await book.run('sheet.command.delete-range-move-left', { range: span(0, LAST, 1) })
    await book.settled()
    expect(book.formula(3, 1)).toBe('=A4*2')
    expect(book.value(3, 1)).toBe(8)
    expect(book.formula(2, 6)).toBe('=A6+#REF!')
    await undone(before)
  })

  it('of an array formula cannot be moved apart', async () => {
    book = await openBook({
      sheets: [
        {
          ...usualSheet(),
          formulas: [
            {
              ...{ column: 4, row: 0, count: 1, text: '=A1:A3*2' },
              spilled: { rows: 3, columns: 1 },
            },
          ],
        },
      ],
    })
    const before = book.picture()
    const moved = await book.run('sheet.command.move-range', {
      fromRange: span(1, LAST, 4),
      toRange: span(1, LAST, 6),
    })
    expect(moved).toBe(false)
    await book.run('sheet.command.insert-range-move-down', { range: span(1, 1, 4) })
    expect(book.arrayFormula).toHaveBeenCalledTimes(2)
    expect(book.picture()).toEqual(before)
    expect(book.journalSize()).toBe(0)
  })
})
