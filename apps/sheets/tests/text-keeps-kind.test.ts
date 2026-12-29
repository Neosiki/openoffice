/** A text that looks like a number stays that text whatever format it gets. */
import { afterEach, expect, it, vi } from 'vitest'

import { openBook, span, type Book } from './live-workbook'

vi.hoisted(() => {
  Object.assign(globalThis, { Path2D: class {} })
})

let book: Book
afterEach(() => book.dispose())

it.each([true, false])('formats and their undo (small workbook: %s)', async (formulaMode) => {
  const texts = ['0301', '01012345678', 'TRUE', '1']
  const cell = (row: number, column: number) => {
    if (column > 0) return undefined
    return row < texts.length ? { v: texts[row]!, t: 1 } : { v: row, t: 2 }
  }
  const formulas = [{ row: 0, column: 1, count: 4, text: '=A1' }]
  const sheet = { id: 's1', name: 'Data', rows: 10, columns: 4, cell, formulas }
  book = await openBook({ sheets: [sheet], formulaMode })
  const held = () => [0, 1, 2, 3, 4].map((row) => [book.value(row, 0), book.raw(row, 0)?.t])
  const formulaAt = (row: number) => book.raw(row, 1)?.f ?? book.formula(row, 1)
  const before = held()
  expect(before).toEqual([...texts.map((text) => [text, 1]), [4, 2]])
  await book.run('sheet.command.set-style', {
    ...book.at(),
    range: span(0, 4, 0, 1),
    style: { type: 'bl', value: 1 },
  })
  expect([held(), book.styleOf(0, 0)?.bl]).toEqual([before, 1])
  await book.undo()
  expect([held(), book.styleOf(0, 0)?.bl]).toEqual([before, undefined])
  await book.settled()
  expect([0, 3].map(formulaAt)).toEqual(['=A1', '=A4'])
  expect(book.journalSize()).toBe(0)

  // When rows move, Univer writes into cells that they have no formula.
  await book.type(1, 1, { v: '0302', t: 1, f: null, si: null })
  book.runtime.univerAPI.getActiveWorkbook()!.getActiveSheet().insertRows(0, 1)
  await book.settled()
  expect([book.value(1, 0), book.value(2, 1)]).toEqual(['0301', '0302'])
})
