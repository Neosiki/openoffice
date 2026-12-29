/** Reading a workbook from the grid once all of it is there. */
import { afterEach, describe, expect, it, vi } from 'vitest'

import { loadedSheet, loadedValue, type LoadedCell } from '../src/renderer/loaded-cells'
import { openBook, span, type Book } from './live-workbook'

vi.hoisted(() => {
  Object.assign(globalThis, { Path2D: class {} })
})

let book: Book | undefined
afterEach(() => book?.dispose())

const all = async (cells: AsyncGenerator<LoadedCell>) => {
  const read: LoadedCell[] = []
  for await (const cell of cells) read.push(cell)
  return read
}

describe('loadedValue', () => {
  it('gives what the file would have: booleans, numbers, texts, rich text with line breaks', () => {
    expect(loadedValue(undefined)).toBeNull()
    expect(loadedValue({ v: 1, t: 3 })).toBe(true)
    expect(loadedValue({ v: 0.05, t: 2 })).toBe(0.05)
    expect(loadedValue({ p: { id: 'd', body: { dataStream: 'a\rb\r\n' } } as never })).toBe('a\nb')
  })
})

describe('loadedSheet', { timeout: 60_000 }, () => {
  it('reads values, results and formula texts, row by row and within a range', async () => {
    book = await openBook({
      sheets: [
        {
          id: 's1',
          name: 'S',
          rows: 30,
          cell: (row, column) =>
            column === 0 && row < 3
              ? { v: row + 1, t: 2 }
              : row === 5 && column === 2
                ? { s: {} }
                : undefined,
          formulas: [{ column: 1, row: 0, count: 2, text: '=A1*3' }],
        },
      ],
    })
    const worksheet = book.runtime.univerAPI.getActiveWorkbook()!.getSheetBySheetId('s1')!
    const sheet = loadedSheet(book.state, worksheet)!
    expect(await all(sheet.cells())).toEqual([
      { row: 0, column: 0, value: 1, formula: undefined },
      { row: 0, column: 1, value: 3, formula: '=A1*3' },
      { row: 1, column: 0, value: 2, formula: undefined },
      { row: 1, column: 1, value: 6, formula: '=A2*3' },
      { row: 2, column: 0, value: 3, formula: undefined },
    ])
    expect((await all(sheet.cells(span(1, 1, 1))))[0]).toMatchObject({ row: 1, column: 1 })
    expect(sheet.at(9, 9)).toEqual({ row: 9, column: 9, value: null, formula: undefined })
    expect(sheet.isHidden(0)).toBe(false)

    book.live.ready = false
    expect(loadedSheet(book.state, worksheet)).toBeNull()
    expect(loadedSheet(null, worksheet)).toBeNull()
  })
})
