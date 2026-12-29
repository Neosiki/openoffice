/** Cells worked out one by one, written over a great range as one change. */
import { afterEach, describe, expect, it, vi } from 'vitest'

import { contentsOver, formatsOver, writeCells } from '../src/renderer/wide-grid'
import { linesOf } from '../src/renderer/cell-tiles'
import { openBook, span, UNIT, usualSheet, type Book } from './live-workbook'

vi.hoisted(() => {
  Object.assign(globalThis, { Path2D: class {} })
})

describe('contentsOver', () => {
  it('joins a formula filled down into one range, over gaps in the rows', () => {
    const rows = [0, 1, 2, 5]
    const { contents } = contentsOver({ rows, cols: [1] }, (down) => ({
      formula: `=A${rows[down]! + 1}`,
    }))
    expect(contents).toEqual([
      expect.objectContaining({ ...span(0, 2, 1), formula: '=A1' }),
      expect.objectContaining({ ...span(5, 5, 1), formula: '=A6' }),
    ])
  })

  it('keeps undefined apart from null, and takes rich text on its own', () => {
    const p = { id: 'd' } as never
    const cells = [{ value: 1 }, null, { value: null }, { value: 'r', p }]
    const { contents, rich } = contentsOver(linesOf(span(0, 3, 0)), (down) => cells[down]!)
    expect(contents[0]!.values!.cells).toEqual([1, undefined, null, undefined])
    expect(rich).toEqual([[3, 0, { p, v: 'r' }]])
  })
})

describe('formatsOver', () => {
  it('runs a format down as far as it is the same', () => {
    const looks = ['a', 'a', 'b', null, 'b']
    const style = vi.fn(() => ({ bl: 1 }) as const)
    const formats = formatsOver(linesOf(span(0, 4, 2)), (down) => {
      const from = looks[down]
      return from ? { from: [from], style } : null
    })
    expect(formats.map(({ startRow, endRow }) => [startRow, endRow])).toEqual([
      [0, 1],
      [2, 2],
      [4, 4],
    ])
    expect(style).toHaveBeenCalledTimes(3)
  })
})

describe('writeCells', { timeout: 60_000 }, () => {
  const ROWS = 25_000
  let book: Book
  afterEach(() => book.dispose())

  const write = (cellAt: Parameters<typeof writeCells>[3], rows = ROWS, styleAt?: () => object) =>
    writeCells(
      { runtime: book.runtime, state: book.state, edits: book.edits },
      { unitId: UNIT, subUnitId: 's1' },
      linesOf(span(0, rows - 1, 3, 3)),
      cellAt,
      styleAt,
    )

  it('writes values and formulas, joins the format given with the one there', async () => {
    book = await openBook({
      styles: { y: { bg: { rgb: '#ff0' } } },
      sheets: [
        {
          ...usualSheet(),
          cell: (row, column) => (column === 3 ? { s: 'y' } : usualSheet().cell!(row, column)),
        },
      ],
    })
    const before = book.picture()
    const done = write(
      (down) => (down === 0 ? null : down % 2 ? { v: down, t: 2 } : { f: `=A${down + 1}` }),
      ROWS,
      () => ({ bl: 1 }),
    )
    expect(done).toBe(true)
    await book.settled()
    expect(book.raw(0, 3)?.v).toBeUndefined()
    expect(book.value(1, 3)).toBe(1)
    expect(book.formula(2, 3)).toBe('=A3')
    expect(book.value(2, 3)).toBe(3)
    expect(book.styleOf(ROWS - 1, 3)).toEqual({ bg: { rgb: '#ff0' }, bl: 1 })
    const after = book.picture()
    await book.undo()
    expect(book.picture()).toEqual(before)
    expect(book.journalSize()).toBe(0)
    await book.redo()
    expect(book.picture()).toEqual(after)
  })

  it('grows the grid to take cells past its end', async () => {
    book = await openBook({ sheets: [{ id: 's1', name: 'S', rows: 100 }] })
    expect(write(() => ({ v: 1, t: 2 }))).toBe(true)
    expect(book.sheet().getRowCount()).toBe(ROWS)
    expect(book.value(ROWS - 1, 3)).toBe(1)
  })

  it('leaves few cells and a protected sheet to the usual way', async () => {
    book = await openBook({ sheets: [{ id: 's1', name: 'S', rows: 100 }] })
    expect(write(() => ({ v: 1 }), 100)).toBeUndefined()
    book.state.sheetProtections.set('s1', { protected: true } as never)
    expect(write(() => ({ v: 1 }))).toBeUndefined()
    expect(book.raw(0, 3)).toBeUndefined()
  })
})
