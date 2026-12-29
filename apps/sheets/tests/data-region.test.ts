/** Excel's current region and its guess at a heading row. */
import { readFileSync } from 'node:fs'

import { describe, expect, it, vi } from 'vitest'

import { dataRange, growRegion, hasTitleRow } from '../src/renderer/data-region'
import { openBook, span, type Book } from './live-workbook'

vi.hoisted(() => {
  Object.assign(globalThis, { Path2D: class {} })
})

const grid = (rows: readonly string[]) => (row: number, column: number) =>
  rows[row]?.[column] === 'x'
const last = { row: 9, column: 9 }

describe('growRegion', () => {
  it('grows row by row and column by column until the neighbours are empty', () => {
    // a staircase: every step is beside the one before
    const has = grid(['xx...', '.xx..', '..xx.', '.....', 'x....'])
    expect(growRegion(span(1, 1, 1), has, last)).toEqual(span(0, 2, 0, 3))
    expect(growRegion(span(4, 4, 0), has, last)).toEqual(span(4, 4, 0))
  })

  it('finds the region Excel finds, around cells that meet only at a corner too', () => {
    const file = new URL('./data/excel-current-regions.jsonl', import.meta.url)
    for (const line of readFileSync(file, 'utf8').trim().split('\n')) {
      const { filled, at, region } = JSON.parse(line) as {
        filled: [number, number][]
        at: [number, number]
        region: [number, number, number, number]
      }
      const cells = new Set(filled.map((cell) => cell.join()))
      const [startRow, startColumn, endRow, endColumn] = region
      const found = growRegion(
        span(at[0], at[0], at[1]),
        (row, column) => cells.has([row, column].join()),
        last,
      )
      expect(found, line).toEqual({ startRow, endRow, startColumn, endColumn })
    }
  })

  it('stays where there is nothing around, and stops at the edges of the sheet', () => {
    expect(growRegion(span(5, 5, 5), () => false, last)).toEqual(span(5, 5, 5))
    expect(growRegion(span(0, 0, 0), () => true, last)).toEqual(span(0, 9, 0, 9))
  })
})

describe('on a sheet', { timeout: 60_000 }, () => {
  let book: Book
  const open = async (rows: readonly (readonly (string | number | null)[])[]) => {
    book = await openBook({
      sheets: [
        {
          id: 's1',
          name: 'S',
          rows: 40,
          cell: (row, column) => {
            const v = rows[row]?.[column]
            return v === undefined || v === null
              ? undefined
              : { v, t: typeof v === 'number' ? 2 : 1 }
          },
        },
      ],
    })
    return book.sheet()
  }

  it('takes the region around one cell, and a wider selection as it is', async () => {
    const sheet = await open([
      ['name', 'score'],
      ['a', 1],
      ['b', null],
    ])
    expect(dataRange(sheet, span(1, 1, 0))).toEqual(span(0, 2, 0, 1))
    expect(dataRange(sheet, span(1, 2, 0))).toEqual(span(1, 2, 0))
    book.dispose()
  })

  it('takes a first row of another kind for a heading, and one of the same kind not', async () => {
    const sheet = await open([
      ['name', 'score', null, 'x', 'y'],
      ['a', 1, null, 'z', 'w'],
    ])
    expect(hasTitleRow(sheet, span(0, 1, 0, 1))).toBe(true)
    expect(hasTitleRow(sheet, span(0, 1, 3, 4))).toBe(false)
    expect(hasTitleRow(sheet, span(0, 0, 0, 1))).toBe(false)
    await book.run('sheet.command.set-style', {
      ...book.at(),
      range: span(0, 0, 3, 4),
      style: { type: 'bl', value: 1 },
    })
    expect(hasTitleRow(sheet, span(0, 1, 3, 4))).toBe(true)
    book.dispose()
  })
})
