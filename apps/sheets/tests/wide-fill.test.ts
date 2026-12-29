/** Ctrl+D, the fill handle and its menu over 20,000 cells and more. */
import { AUTO_FILL_APPLY_TYPE, IAutoFillService } from '@univerjs/sheets'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { installWideFill } from '../src/renderer/wide-fill'
import { openBook, span, UNIT, type Book } from './live-workbook'

vi.hoisted(() => {
  Object.assign(globalThis, { Path2D: class {} })
})

const ROWS = 24_000
const LAST = ROWS - 1
let book: Book
let fill: { dispose(): void }
afterEach(() => {
  fill.dispose()
  book.dispose()
})

interface FillService {
  triggerAutoFill(
    unitId: string,
    subUnitId: string,
    source: object,
    selection: object,
    applyType?: AUTO_FILL_APPLY_TYPE,
  ): Promise<boolean>
  fillData(applyType: AUTO_FILL_APPLY_TYPE): boolean
  applyType: AUTO_FILL_APPLY_TYPE
}

/** A1:A2 are 2 and 4, B1 is =A1*10 in bold, C1 a text. */
async function open() {
  book = await openBook({
    styles: { b: { bl: 1 } },
    sheets: [
      {
        id: 's1',
        name: 'S',
        rows: ROWS,
        cell: (row, column) => {
          if (column === 0 && row < 2) return { v: row * 2 + 2, t: 2 }
          if (column === 1 && row === 0) return { s: 'b' }
          if (column === 2 && row === 0) return { v: 'same', t: 1 }
          return undefined
        },
        formulas: [{ column: 1, row: 0, count: 1, text: '=A1*10' }],
      },
    ],
  })
  fill = installWideFill({
    runtime: book.runtime,
    lazyWorkbookRef: book.lazyWorkbookRef,
    edits: book.edits,
  })
  return book.univer.__getInjector().get(IAutoFillService) as unknown as FillService
}

describe('wide fill', { timeout: 60_000 }, () => {
  it('goes on with a series down to the end, as one step', async () => {
    const service = await open()
    const before = book.picture()
    const done = await service.triggerAutoFill(
      UNIT,
      's1',
      span(0, 1, 0),
      span(0, LAST, 0),
      AUTO_FILL_APPLY_TYPE.SERIES,
    )
    expect(done).toBe(true)
    await book.settled()
    expect(book.value(2, 0)).toBe(6)
    expect(book.value(LAST, 0)).toBe(ROWS * 2)
    const after = book.picture()
    await book.undo()
    expect(book.picture()).toEqual(before)
    expect(book.journalSize()).toBe(0)
    await book.redo()
    expect(book.picture()).toEqual(after)
  })

  it('copies formulas moved along, texts and formats; the menu fills the same again', async () => {
    const service = await open()
    const done = await service.triggerAutoFill(
      UNIT,
      's1',
      span(0, 0, 1, 2),
      span(0, LAST, 1, 2),
      AUTO_FILL_APPLY_TYPE.COPY,
    )
    expect(done).toBe(true)
    await book.settled()
    expect(book.formula(1, 1)).toBe('=A2*10')
    expect(book.value(1, 1)).toBe(40)
    expect(book.formula(LAST, 1)).toBe(`=A${ROWS}*10`)
    expect(book.value(LAST, 2)).toBe('same')
    expect(book.styleOf(LAST, 1)).toEqual({ bl: 1 })

    expect(service.fillData(AUTO_FILL_APPLY_TYPE.NO_FORMAT)).toBe(true)
    await book.settled()
    expect(book.styleOf(LAST, 1)).toBeUndefined()
    expect(book.value(1, 1)).toBe(40)
    expect(service.applyType).toBe(AUTO_FILL_APPLY_TYPE.NO_FORMAT)
    // still one step back to what was there before the fill
    await book.undo()
    expect(book.formula(1, 1)).toBeUndefined()
    expect(book.raw(1, 2)?.v).toBeUndefined()
    expect(book.journalSize()).toBe(0)
  })

  it('leaves out rows a filter hides', async () => {
    const service = await open()
    await book.run('sheet.mutation.set-worksheet-row-count', { ...book.at(), rowCount: ROWS })
    const sheet = book.sheet()
    vi.spyOn(sheet, 'getRowFiltered').mockImplementation((row) => row === 5)
    await service.triggerAutoFill(
      UNIT,
      's1',
      span(0, 0, 2),
      span(0, LAST, 2),
      AUTO_FILL_APPLY_TYPE.COPY,
    )
    expect(book.value(4, 2)).toBe('same')
    expect(book.raw(5, 2)?.v).toBeUndefined()
    expect(book.value(6, 2)).toBe('same')
  })
})
