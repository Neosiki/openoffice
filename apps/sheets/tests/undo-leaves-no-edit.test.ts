/**
 * What is undone is no edit: the journal is as it was before the command, by
 * the rows and columns of before, and the grid has its formulas. In a small
 * workbook the cells hold them, in a large one the app keeps them.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  captureUndoCarry,
  consumePendingUndoCarry,
  stashUndoCarry,
} from '../src/renderer/undo-carry'
import { openBook, span, usualSheet, type Book, type SheetSpec } from './live-workbook'

vi.hoisted(() => {
  Object.assign(globalThis, { Path2D: class {} })
})

let book: Book
afterEach(() => book.dispose())

const active = () => book.runtime.univerAPI.getActiveWorkbook()!.getActiveSheet()
const style = (range: ReturnType<typeof span>, type: string, value: unknown) =>
  book.run('sheet.command.set-style', { ...book.at(), range, style: { type, value } })
const inOrder = <T>(items: readonly T[]): string[] => items.map((one) => JSON.stringify(one)).sort()
const kept = () => {
  const { cells, fills, styles, ops } = book.saved()
  return [inOrder(cells), inOrder(fills), inOrder(styles), ops]
}

describe.each([
  ['a small workbook', true],
  ['a large workbook', false],
])('undo in %s', { timeout: 60_000 }, (_name, formulaMode) => {
  const open = async () => {
    book = await openBook({ sheets: [usualSheet(60)], formulaMode })
  }

  it.each([
    ['inserted rows', () => active().insertRows(4, 2)],
    ['deleted rows', () => active().deleteRows(4, 3)],
    ['an inserted column', () => active().insertColumns(3, 1)],
    ['a deleted column', () => active().deleteColumns(5, 1)],
  ])('of %s leaves the edits of before where they were', async (_what, change) => {
    await open()
    await style(span(8, 8, 5), 'bg', { rgb: '#FFFF00' })
    await book.type(9, 5, { v: 'typed', t: 1 })
    await book.type(9, 3, { f: '=SUM(A1:A9)' })
    await book.type(5, 5, { v: 7, t: 2 })
    const [picture, edits] = [book.picture(), kept()]
    change()
    await book.settled()
    expect(kept()).not.toEqual(edits)
    await book.undo()
    expect(kept()).toEqual(edits)
    expect(book.picture()).toEqual(picture)
    await book.redo()
    await book.undo()
    expect(kept()).toEqual(edits)
  })

  it('of a format leaves the formulas of the cells', async () => {
    await open()
    const picture = book.picture()
    await style(span(3, 6, 2), 'bl', 1)
    await book.undo()
    expect(book.picture()).toEqual(picture)
    expect(book.journalSize()).toBe(0)
  })
})

describe('a large workbook', { timeout: 60_000 }, () => {
  it('keeps formulas that were just filled in when they get a format', async () => {
    book = await openBook({ sheets: [usualSheet(60)] })
    const cells = Object.fromEntries(
      Array.from({ length: 60 }, (_row, row) => [row, { 4: { f: `=A${row + 1}+1` } }]),
    )
    await book.run('sheet.command.set-range-values', {
      ...book.at(),
      range: span(0, 59, 4),
      value: cells,
    })
    await book.settled()
    const formulaAt = (row: number) => book.raw(row, 4)?.f ?? book.formula(row, 4)
    expect(formulaAt(20)).toBe('=A21+1')
    await style(span(20, 22, 4), 'bl', 1)
    await book.run('sheet.command.numfmt.set.numfmt', {
      ...book.at(),
      values: [{ row: 21, col: 4, pattern: '0.00' }],
    })
    await book.settled()
    expect([20, 21, 22].map(formulaAt)).toEqual(['=A21+1', '=A22+1', '=A23+1'])
  })

  it('has cleared cells of a deleted column back, though rows came and went since', async () => {
    book = await openBook({ sheets: [{ ...usualSheet(), columns: 9 }] })
    await book.run('sheet.command.clear-selection-content', {
      ...book.at(),
      ranges: [span(0, 24_999, 0, 1)],
    })
    await book.settled()
    const edits = kept()
    active().deleteColumns(1, 1)
    await book.settled()
    active().insertRows(100, 2)
    await book.settled()
    await book.undo()
    await book.undo()
    expect(kept()).toEqual(edits)
  })
})

/** The workbook as a save leaves it, opened again with the undo steps of before. */
async function reopen(formulaMode: boolean): Promise<void> {
  const sheet = book.sheet()
  const cells = structuredClone(sheet.getCellMatrix().getMatrix())
  const [rows, columns] = [sheet.getRowCount(), sheet.getColumnCount()]
  const formulas = Array.from({ length: rows * columns }, (_cell, at) => {
    const [row, column] = [Math.floor(at / columns), at % columns]
    const text = cells[row]?.[column]?.f ?? book.formula(row, column)
    return text ? [{ row, column, count: 1, text }] : []
  }).flat()
  const next: SheetSpec = {
    ...{ id: 's1', name: 'Data', rows, columns, formulas },
    cell: (row, column) => {
      const { f: _f, si: _si, s: _s, ...content } = cells[row]?.[column] ?? {}
      return Object.keys(content).length > 0 ? content : undefined
    },
  }
  const carry = captureUndoCarry(book.runtime, 'saved')
  book.dispose()
  book = await openBook({ sheets: [next], sha256: 'saved', formulaMode })
  stashUndoCarry(carry)
  consumePendingUndoCarry(book.runtime, 'file-saved')
}

describe('undo once the workbook was saved', { timeout: 60_000 }, () => {
  it('of a format writes no result over the formula', async () => {
    book = await openBook({ sheets: [usualSheet(60)] })
    await style(span(3, 4, 2), 'bl', 1)
    await reopen(false)
    await book.undo()
    expect(book.saved().cells.filter(({ writeValue }) => writeValue)).toEqual([])
    expect(book.formula(3, 2)).toBe('=A4*2')
  })

  it.each([
    ['is still a large one', false],
    ['had become a small one', true],
  ])('brings deleted rows back with their formulas where it %s', async (_name, formulaMode) => {
    book = await openBook({ sheets: [usualSheet(60)] })
    active().deleteRows(10, 5)
    await book.settled()
    await reopen(formulaMode)
    expect(await book.undo()).toBe(true)
    const formulaAt = (row: number) => book.raw(row, 2)?.f ?? book.formula(row, 2)
    expect([9, 10, 14, 15].map(formulaAt)).toEqual(['=A10*2', '=A11*2', '=A15*2', '=A16*2'])
    expect([book.value(10, 0), book.value(15, 0)]).toEqual([11, 16])
    const written = new Map(
      book.saved().cells.map(({ row, column, formula }) => [`${row}:${column}`, formula]),
    )
    expect(written.get('10:2')).toBe('=A11*2')
    // the step is done, and not done once more
    expect(await book.undo()).toBe(false)
  })
})
