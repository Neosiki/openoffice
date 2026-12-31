/**
 * Formats, clears, new content, sorts and moves over 20,000 cells and more: one
 * step each, what the save is told, and an undo that gives back what was there.
 */
import { RANGE_TYPE } from '@univerjs/core'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { workbookHidesSomething } from '../src/renderer/ai/workbook-readers'
import { carriableSuffix, undoStackItems, type CarriedUndoItem } from '../src/renderer/undo-carry'
import { openBook, ROWS, span, usualSheet, type Book } from './live-workbook'

vi.hoisted(() => {
  // Univer's conditional formatting icons use Path2D at import time.
  Object.assign(globalThis, { Path2D: class {} })
})

const LAST = ROWS - 1
let book: Book
afterEach(() => book.dispose())

/** Undo gives back the sheet and leaves nothing to save; redo does it again. */
async function thereAndBack(before: string[], after: string[], sheetId = 's1') {
  await book.undo()
  expect(book.picture(sheetId)).toEqual(before)
  expect(book.journalSize()).toBe(0)
  await book.redo()
  expect(book.picture(sheetId)).toEqual(after)
}

describe('wide edits', { timeout: 60_000 }, () => {
  it('make two columns bold as one step and one format range for the save', async () => {
    book = await openBook()
    const before = book.picture()
    await book.run('sheet.command.set-style', {
      ...book.at(),
      range: span(0, LAST, 0, 1),
      style: { type: 'bl', value: 1 },
    })
    expect(book.styleOf(0, 0)).toMatchObject({ bl: 1 })
    expect(book.styleOf(LAST, 1)).toMatchObject({ bl: 1 })
    expect(book.styleOf(0, 2)).toBeUndefined()
    expect(book.value(LAST, 0)).toBe(ROWS)
    expect(book.saved().styles).toEqual([
      expect.objectContaining({ sheetId: 's1', ...span(0, LAST, 0, 1) }),
    ])
    expect(book.saved().cells).toEqual([])
    await thereAndBack(before, book.picture())
  })

  it('take whole columns as one step however short they are, with their own format', async () => {
    book = await openBook({ sheets: [usualSheet(50)] })
    const before = book.picture()
    const fill = async (rangeType?: RANGE_TYPE) =>
      book.run('sheet.command.set-style', {
        ...book.at(),
        range: { ...span(0, 49, 1, 1), ...(rangeType === undefined ? {} : { rangeType }) },
        style: { type: 'bg', value: { rgb: '#FFFF00' } },
      })
    const format = { style: { fillColor: '#FFFF00' } }
    await fill(RANGE_TYPE.COLUMN)
    expect(book.saved()).toMatchObject({
      cells: [],
      styles: [{ ...span(0, 49, 1, 1), ...format }],
      ops: [{ kind: 'set-col-style', start: 1, end: 1, ...format }],
    })
    expect(carriableSuffix(undoStackItems(book.runtime) as CarriedUndoItem[])).toHaveLength(1)
    await thereAndBack(before, book.picture())
    await book.undo()
    // Fifty cells that are not a whole column are Univer's own.
    await fill()
    expect(book.saved()).toMatchObject({ styles: [], ops: [] })
    expect(book.saved().cells).toHaveLength(50)
  })

  it('clear values and formulas, and keep the formats', async () => {
    const sheet = usualSheet()
    book = await openBook({
      styles: { red: { bg: { rgb: '#ff0000' } } },
      sheets: [
        {
          ...sheet,
          cell: (row, column) =>
            row === 7 && column === 0 ? { v: 8, t: 2, s: 'red' } : sheet.cell!(row, column),
        },
      ],
    })
    const before = book.picture()
    await book.run('sheet.command.clear-selection-content', {
      ...book.at(),
      ranges: [span(0, LAST, 0, 2)],
    })
    await book.settled()
    expect(book.value(0, 0)).toBeUndefined()
    expect(book.value(LAST, 2)).toBeFalsy()
    expect(book.formula(LAST, 2)).toBeUndefined()
    expect(book.styleOf(7, 0)).toEqual({ bg: { rgb: '#ff0000' } })
    expect(book.saved().fills).toEqual([
      expect.objectContaining({ sheetId: 's1', ...span(0, LAST, 0, 2), value: null }),
    ])
    await thereAndBack(before, book.picture())
    expect(book.formula(9, 2)).toBeUndefined()
  })

  it('write one value everywhere, values of their own, and a filled formula', async () => {
    book = await openBook()
    const before = book.picture()
    const cells = Array.from({ length: ROWS }, (_row, row) =>
      row === 0 ? undefined : row === 1 ? null : row * 10,
    )
    const written = book.edits.write(
      { unitId: 'file-wide', sheetId: 's1' },
      {
        areas: [span(0, LAST, 0), span(0, LAST, 3), span(0, LAST, 4)],
        contents: [
          { ...span(0, LAST, 3), value: 'x' },
          { ...span(0, LAST, 0), value: null, values: { cells, width: 1, row: 0, column: 0 } },
          { ...span(0, LAST, 4), value: null, formula: '=A1+1' },
        ],
        formats: [],
        rich: [],
      },
    )
    expect(written).toBe(true)
    await book.settled()
    // undefined keeps what the cell had, null empties it
    expect(book.value(0, 0)).toBe(1)
    expect(book.value(1, 0) ?? null).toBeNull()
    expect(book.value(2, 0)).toBe(20)
    expect(book.value(LAST, 3)).toBe('x')
    expect(book.formula(LAST, 4)).toBe(`=A${ROWS}+1`)
    expect(book.value(2, 4)).toBe(21)
    expect(book.value(LAST, 4)).toBe(LAST * 10 + 1)
    // the formulas that read column A follow
    expect(book.value(2, 2)).toBe(40)
    expect(book.saved().fills).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ ...span(0, LAST, 3), value: 'x' }),
        expect.objectContaining({ ...span(0, LAST, 4), formula: '=A1+1' }),
      ]),
    )
    await thereAndBack(before, book.picture())
  })

  it('sort: a filled-down formula stays, one that reads another row goes along', async () => {
    const sheet = usualSheet()
    book = await openBook({
      sheets: [
        {
          ...sheet,
          formulas: [
            ...sheet.formulas!,
            // of its own row only, so not filled down the whole range
            { column: 3, row: 0, count: 1, text: '=A2*100' },
          ],
        },
      ],
    })
    expect(book.value(0, 3)).toBe(200)
    const before = book.picture()
    await book.run('sheet.command.sort-range', {
      ...book.at(),
      range: span(0, LAST, 0, 3),
      orderRules: [{ type: 'desc', colIndex: 0 }],
      hasTitle: false,
    })
    await book.settled()
    expect(book.value(0, 0)).toBe(ROWS)
    expect(book.value(LAST, 0)).toBe(1)
    expect(book.value(0, 1)).toBe(`item ${LAST % 10}`)
    expect(book.formula(0, 2)).toBe('=A1*2')
    expect(book.value(0, 2)).toBe(ROWS * 2)
    expect(book.value(LAST, 2)).toBe(2)
    // as a copy of it would read in the last row
    expect(book.formula(LAST, 3)).toBe(`=A${ROWS + 1}*100`)
    expect(book.formula(0, 3)).toBeUndefined()
    expect(book.saved().ops).toEqual([
      expect.objectContaining({ sheetId: 's1', kind: 'reorder-rows' }),
    ])
    await thereAndBack(before, book.picture())
  })

  it('sort: a link goes with its cell, one that covers a range stays as the save leaves it', async () => {
    book = await openBook({ sheets: [usualSheet()] })
    const target = 'https://example.com/'
    const ranged = { ...span(4, 5, 1), target }
    book.state.hyperlinkTargets.set(
      's1',
      new Map([
        ['2:0', target],
        ['4:1', target],
      ]),
    )
    book.state.hyperlinkAreas.set('s1', new Map([['4:1', ranged]]))
    await book.run('sheet.command.sort-range', {
      ...book.at(),
      range: span(0, LAST, 0, 3),
      orderRules: [{ type: 'desc', colIndex: 0 }],
      hasTitle: false,
    })
    expect([...book.state.hyperlinkTargets.get('s1')!.keys()]).toEqual([`${LAST - 2}:0`, '4:1'])
    await book.undo()
    expect([...book.state.hyperlinkTargets.get('s1')!.keys()]).toEqual(['2:0', '4:1'])
    await book.redo()
    expect([...book.state.hyperlinkTargets.get('s1')!.keys()]).toEqual([`${LAST - 2}:0`, '4:1'])
    // ascending puts it back where the file has it, with no reorder left to save
    await book.run('sheet.command.sort-range', {
      ...book.at(),
      range: span(0, LAST, 0, 3),
      orderRules: [{ type: 'asc', colIndex: 0 }],
      hasTitle: false,
    })
    expect([...book.state.hyperlinkTargets.get('s1')!.keys()]).toEqual(['2:0', '4:1'])
    expect(book.saved().ops).toEqual([])
    await book.undo()
    expect([...book.state.hyperlinkTargets.get('s1')!.keys()]).toEqual([`${LAST - 2}:0`, '4:1'])
  })

  it('cells hidden from AIs are still known as such after wide edits and their undo', async () => {
    book = await openBook({ sheets: [usualSheet()] })
    const context = {
      univerRef: { current: book.runtime },
      lazyWorkbookRef: { current: book.state },
    }
    expect(workbookHidesSomething(context)).toBe(false)
    book.runtime.univerAPI.getActiveWorkbook()!.insertDefinedName('IeumHide_phone', 'One!$B$2:$B$9')
    expect(workbookHidesSomething(context)).toBe(true)
    await book.run('sheet.command.sort-range', {
      ...book.at(),
      range: span(0, LAST, 0, 3),
      orderRules: [{ type: 'desc', colIndex: 0 }],
      hasTitle: false,
    })
    expect(workbookHidesSomething(context)).toBe(true)
    await book.undo()
    expect(workbookHidesSomething(context)).toBe(true)
  })

  it('move cells: formulas elsewhere follow, and links and merges go along', async () => {
    const sheet = usualSheet()
    book = await openBook({
      sheets: [
        {
          ...sheet,
          columns: 12,
          merges: [span(2, 2, 3, 4)],
          cell: (row, column) =>
            row === 2 && column === 3 ? { v: 'joined', t: 1 } : sheet.cell!(row, column),
          formulas: [
            ...sheet.formulas!,
            { column: 11, row: 0, count: 1, text: `=SUM(A1:A${ROWS})` },
            { column: 11, row: 1, count: 1, text: '=A5' },
          ],
        },
      ],
    })
    book.state.hyperlinkTargets.set('s1', new Map([['4:0', 'https://example.com/']]))
    const before = book.picture()
    const moved = await book.run('sheet.command.move-range', {
      fromRange: span(0, LAST, 0, 4),
      toRange: span(0, LAST, 6, 10),
    })
    expect(moved).toBe(true)
    await book.settled()
    expect(book.value(0, 0)).toBeUndefined()
    expect(book.value(4, 6)).toBe(5)
    expect(book.formula(4, 8)).toBe('=G5*2')
    expect(book.value(4, 8)).toBe(10)
    expect(book.formula(0, 11)).toBe(`=SUM(G1:G${ROWS})`)
    expect(book.formula(1, 11)).toBe('=G5')
    expect(book.value(1, 11)).toBe(5)
    expect(book.sheet().getMergeData()).toEqual([expect.objectContaining(span(2, 2, 9, 10))])
    expect([...book.state.editJournal.hyperlinks.get('s1')!]).toEqual(
      expect.arrayContaining([
        ['4:0', null],
        ['4:6', 'https://example.com/'],
      ]),
    )
    const after = book.picture()
    await book.undo()
    expect(book.picture()).toEqual(before)
    expect(book.sheet().getMergeData()).toEqual([expect.objectContaining(span(2, 2, 3, 4))])
    expect(book.state.editJournal.hyperlinks.get('s1')?.size ?? 0).toBe(0)
    await book.redo()
    expect(book.picture()).toEqual(after)
    expect(book.formula(0, 11)).toBe(`=SUM(G1:G${ROWS})`)
  })

  it('move cells partly onto themselves, and a merge comes back once', async () => {
    book = await openBook({
      sheets: [{ ...usualSheet(), columns: 12, merges: [span(2, 2, 3, 4)] }],
    })
    const before = book.picture()
    await book.run('sheet.command.move-range', {
      fromRange: span(0, LAST, 0, 4),
      toRange: span(0, LAST, 3, 7),
    })
    await book.settled()
    expect(book.sheet().getMergeData()).toEqual([expect.objectContaining(span(2, 2, 6, 7))])
    await book.undo()
    expect(book.picture()).toEqual(before)
    expect(book.sheet().getMergeData()).toEqual([expect.objectContaining(span(2, 2, 3, 4))])
  })
})
