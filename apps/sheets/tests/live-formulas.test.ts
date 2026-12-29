/**
 * The formulas the app keeps itself in a large workbook: what reads an edited
 * cell follows, texts move with rows and sheet names, and an undo puts the
 * texts back.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'

import { setManualCalculation } from '../src/renderer/calc-options'
import { forgetWorkbookNumerals } from '../src/renderer/number-string'
import { openBook, span, usualSheet, type Book } from './live-workbook'

vi.hoisted(() => {
  Object.assign(globalThis, { Path2D: class {} })
})

const ROWS = 500
let book: Book
afterEach(() => book.dispose())

/** C = A*2, D = running total of C, E1 = sum of D's last cell and C1. */
async function open(more: Parameters<typeof usualSheet>[0] = ROWS) {
  const sheet = usualSheet(more)
  book = await openBook({
    sheets: [
      {
        ...sheet,
        formulas: [
          ...sheet.formulas!,
          { column: 3, row: 0, count: 1, text: '=C1' },
          { column: 3, row: 1, count: more! - 1, text: '=D1+C2' },
          { column: 4, row: 0, count: 1, text: `=D${more}+C1` },
        ],
      },
      {
        id: 's2',
        name: 'Other',
        rows: 20,
        formulas: [{ column: 0, row: 0, count: 1, text: '=Data!A3*10' }],
      },
    ],
  })
}

const total = (rows: number) => rows * (rows + 1)

describe('live formulas', { timeout: 60_000 }, () => {
  it('calculate what the file has no result for, running totals included', async () => {
    await open()
    expect(book.value(9, 2)).toBe(20)
    expect(book.value(ROWS - 1, 3)).toBe(total(ROWS))
    expect(book.value(0, 4)).toBe(total(ROWS) + 2)
    expect(book.value(0, 0, 's2')).toBe(30)
    expect(book.live.idle).toBe(true)
    expect(book.live.isAtWork).toBe(false)
  })

  it('follow an edit through the chain, and put texts and results back on undo', async () => {
    await open()
    const before = book.picture()
    await book.type(2, 0, { v: 1003, t: 2 })
    expect(book.value(2, 2)).toBe(2006)
    expect(book.value(ROWS - 1, 3)).toBe(total(ROWS) + 2000)
    expect(book.value(0, 4)).toBe(total(ROWS) + 2002)
    expect(book.value(0, 0, 's2')).toBe(10030)
    await book.undo()
    expect(book.picture()).toEqual(before)
    expect(book.value(0, 0, 's2')).toBe(30)
    expect(book.journalSize()).toBe(0)

    // typing over a formula takes its text away, and undo brings it back
    await book.type(1, 2, { v: 100, t: 2 })
    expect(book.formula(1, 2)).toBeUndefined()
    expect(book.formula(2, 2)).toBe('=A3*2')
    expect(book.value(ROWS - 1, 3)).toBe(total(ROWS) + 96)
    await book.undo()
    expect(book.formula(1, 2)).toBe('=A2*2')
    expect(book.picture()).toEqual(before)
    await book.redo()
    expect(book.formula(1, 2)).toBeUndefined()
    expect(book.value(1, 2)).toBe(100)
  })

  it('take a formula that reads a lot away from the engine and calculate it', async () => {
    await open(3000)
    expect(book.live.calculates('s1', '=SUM(A1:A3000)')).toBe(true)
    expect(book.live.calculates('s1', '=NOSUCHFUNCTION(A1)')).toBe(false)
    await book.type(0, 6, { f: '=COUNTIF(B1:B3000,"item 3")' })
    expect(book.value(0, 6)).toBe(300)
    expect(book.formula(0, 6)).toBe('=COUNTIF(B1:B3000,"item 3")')
    expect(book.raw(0, 6)?.f).toBeUndefined()
    await book.type(0, 1, { v: 'item 3', t: 1 })
    expect(book.value(0, 6)).toBe(301)
    expect(book.saved().cells).toContainEqual(
      expect.objectContaining({ row: 0, column: 6, formula: '=COUNTIF(B1:B3000,"item 3")' }),
    )
  })

  it('hand a function the app does not have to the engine', async () => {
    await open()
    // no function of the app's own for TEXTJOIN over an array of conditions
    const text = '=DEC2BIN(A5)'
    expect(book.live.calculates('s1', text)).toBe(false)
    book.live.runsOf('s1').put(6, [{ column: 6, row: 0, count: 1, text }])
    book.live.rangeWritten('s1', [span(0, 0, 6)], [{ column: 6, row: 0, count: 1, text }])
    await book.settled()
    expect(String(book.value(0, 6))).toBe('101')
    await book.type(4, 0, { v: 7, t: 2 })
    expect(String(book.value(0, 6))).toBe('111')
  })

  it('follow an edit with the amount in words, which Korean Excel left in the file', async () => {
    book = await openBook({
      sheets: [
        {
          id: 's1',
          name: 'Data',
          rows: 20,
          cell: (row, column) =>
            row > 0 || column > 1
              ? undefined
              : column
                ? { v: '일백만', t: 1 }
                : { v: 1000000, t: 2 },
          formulas: [{ column: 1, row: 0, count: 1, text: '=NUMBERSTRING(A1,1)' }],
        },
      ],
    })
    await book.type(0, 0, { v: 2000000, t: 2 })
    expect(book.value(0, 1)).toBe('이백만')
    forgetWorkbookNumerals()
  })

  it('move texts with inserted and deleted rows', async () => {
    await open()
    await book.run('sheet.mutation.insert-row', {
      unitId: 'file-wide',
      subUnitId: 's1',
      range: span(1, 2, 0, 7),
    })
    await book.settled()
    expect(book.formula(1, 2)).toBeUndefined()
    expect(book.formula(3, 2)).toBe('=A4*2')
    expect(book.formula(0, 4)).toBe(`=D${ROWS + 2}+C1`)
    expect(book.formula(0, 0, 's2')).toBe('=Data!A5*10')
    expect(book.value(0, 0, 's2')).toBe(30)

    await book.run('sheet.mutation.remove-rows', {
      unitId: 'file-wide',
      subUnitId: 's1',
      range: span(1, 3, 0, 7),
    })
    await book.settled()
    // rows 2 and 3 of the data are gone with the two blank ones
    expect(book.formula(1, 2)).toBe('=A2*2')
    expect(book.value(1, 2)).toBe(6)
    expect(book.formula(0, 4)).toBe(`=D${ROWS - 1}+C1`)
  })

  it('stay with the cells that come where a typed formula was deleted', async () => {
    await open()
    await book.type(4, 2, { f: '=A5*7' })
    expect(book.raw(4, 2)?.f).toBe('=A5*7')
    book.runtime.univerAPI.getActiveWorkbook()!.getActiveSheet().deleteRows(4, 1)
    await book.settled()
    expect(book.formula(4, 2)).toBe('=A5*2')
    expect(book.value(4, 2)).toBe(12)
    await book.undo()
    expect(book.raw(4, 2)?.f).toBe('=A5*7')
    expect(book.formula(5, 2)).toBe('=A6*2')
  })

  it('are the engine’s again when a move that took them over is taken back', async () => {
    book = await openBook({ sheets: [{ ...usualSheet(), columns: 12 }] })
    const own = () => [book.raw(38, 2)?.f, book.raw(5, 9)?.f]
    const typed = ['=A3+1', '=A4+1']
    await book.type(38, 2, { f: typed[0]! })
    await book.type(5, 9, { f: typed[1]! })
    // a step that knows nothing of their being taken over later
    await book.run('sheet.command.sort-range', {
      ...book.at(),
      range: span(0, 99, 0, 1),
      orderRules: [{ type: 'desc', colIndex: 0 }],
      hasTitle: false,
    })
    await book.settled()
    await book.run('sheet.command.move-range', {
      fromRange: span(0, 3, 6),
      toRange: span(0, 3, 7),
    })
    await book.settled()
    const taken = [book.formula(38, 2), book.formula(5, 9)]
    expect([own(), taken]).toEqual([[undefined, undefined], typed])

    await book.undo()
    expect(own()).toEqual(typed)
    await book.redo()
    expect(own()).toEqual([undefined, undefined])
    expect([book.formula(38, 2), book.formula(5, 9)]).toEqual(typed)
    await book.undo()
    await book.undo()
    expect(own()).toEqual(typed)
    await book.undo()
    await book.undo()
    expect(own()).toEqual([undefined, undefined])
    expect([book.formula(38, 2), book.formula(5, 9)]).toEqual(['=A39*2', undefined])
    expect(book.journalSize()).toBe(0)
  })

  it('follow a sheet that is renamed', async () => {
    await open()
    await book.run('sheet.command.set-worksheet-name', {
      unitId: 'file-wide',
      subUnitId: 's1',
      name: 'My Data',
    })
    book.live.sheetRenamed('Data', 'My Data')
    await book.settled()
    expect(book.formula(0, 0, 's2')).toBe("='My Data'!A3*10")
    await book.type(2, 0, { v: 5, t: 2 })
    expect(book.value(0, 0, 's2')).toBe(50)
  })

  it('work out volatile formulas again on demand', async () => {
    await open()
    await book.type(0, 6, { v: 0, t: 2 })
    const run = { column: 7, row: 0, count: 1, text: '=RAND()+G1' }
    book.live.rangeWritten('s1', [span(0, 0, 7)], [run])
    await book.settled()
    const first = book.value(0, 7)
    expect(typeof first).toBe('number')
    book.live.calculateNow()
    await book.settled()
    expect(book.value(0, 7)).not.toBe(first)
  })

  it('give the formulas that read otherwise when restored to what they were', async () => {
    await open()
    book.live.commandBegins()
    book.live.rangeWritten('s1', [span(0, 9, 2)])
    const { before } = book.live.takeBefore()!
    expect(book.formula(0, 2)).toBeUndefined()
    const differing = book.live.restore(before)
    await book.settled()
    expect(differing).toEqual([
      { sheetId: 's1', run: expect.objectContaining({ column: 2, row: 0, count: 10 }) },
    ])
    expect(book.formula(0, 2)).toBe('=A1*2')
  })
})

describe('live formulas and the workbook around them', { timeout: 60_000 }, () => {
  it('wait for F9 in manual mode', async () => {
    await open()
    setManualCalculation(book.runtime, true)
    await book.type(2, 0, { v: 1003, t: 2 })
    expect(book.value(2, 2)).toBe(6)
    expect(book.live.idle).toBe(true)
    setManualCalculation(book.runtime, false)
    book.live.calculateNow()
    await book.settled()
    expect(book.value(2, 2)).toBe(2006)
    expect(book.value(0, 0, 's2')).toBe(10030)
  })

  it('read nothing of a sheet that is deleted', async () => {
    await open()
    book.live.sheetRemoved('s1')
    await book.settled()
    expect(book.formula(0, 0, 's2')).toBe('=#REF!*10')
    expect(book.value(0, 0, 's2')).toBe('#REF!')
    expect(book.formula(0, 2)).toBeUndefined()
  })

  it('go along to a copy of their sheet, and read that one', async () => {
    await open()
    book.live.sheetCopied('s1', 's2')
    expect(book.formula(ROWS - 1, 3, 's2')).toBe(`=D${ROWS - 1}+C${ROWS}`)
    expect(book.formula(0, 0, 's2')).toBeUndefined()
    expect(book.formula(0, 2)).toBe('=A1*2')
  })

  it('leave hidden rows out where the function does', async () => {
    await open()
    const run = { column: 6, row: 0, count: 1, text: `=SUBTOTAL(109,A1:A${ROWS})` }
    book.live.rangeWritten('s1', [span(0, 0, 6)], [run])
    await book.settled()
    expect(book.value(0, 6)).toBe(total(ROWS) / 2)
    await book.run('sheet.mutation.set-row-hidden', { ...book.at(), ranges: [span(0, 9, 0, 7)] })
    book.live.rowsHidden()
    await book.settled()
    expect(book.value(0, 6)).toBe(total(ROWS) / 2 - 55)
  })
})
