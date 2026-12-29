/** Range ops over a great many cells, on a workbook that is all in the grid. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { WorkbookOperation } from '@genoffice/xlsx-gateway/domain/workbook-dsl'
import { rangeOpLimit } from '../src/renderer/load-budget'
import { applyChangePlan, planFromOps, type OpExecutorContext } from '../src/renderer/op-executor'
import type { ApplyOutcome } from '@genoffice/xlsx-gateway/domain/workbook.types'
import { openBook, ROWS, usualSheet, type Book } from './live-workbook'

let book: Book

beforeEach(() => {
  vi.stubGlobal('window', { desktopApi: { systemMemoryBytes: 8 * 1024 ** 3 } })
})
afterEach(() => {
  book.dispose()
  vi.unstubAllGlobals()
})

async function outcomeOf(ops: readonly unknown[]): Promise<ApplyOutcome> {
  const { runtime, state, lazyWorkbookRef, edits, settled } = book
  const workbook = runtime.univerAPI.getActiveWorkbook()!
  const pageBreaks = new Map([['s1', { rowBreaks: [], colBreaks: [] }]])
  Object.assign(state, { sheetPageBreaks: pageBreaks })
  const ctx = {
    ...{ runtime, workbook, state, lazyWorkbookRef, wideEdits: edits },
    ...{ setMessage: vi.fn(), setPendingEdits: vi.fn(), queueChartDataSync: vi.fn() },
  } as unknown as OpExecutorContext
  const plan = planFromOps(ops as WorkbookOperation[], workbook, 'test', rangeOpLimit(state))
  const outcome = await applyChangePlan(plan, ctx)
  await settled()
  return outcome
}

async function apply(...ops: readonly unknown[]): Promise<void> {
  const outcome = await outcomeOf(ops)
  expect(outcome).toEqual({ ...outcome, ok: true })
}

describe('range ops over a whole sheet', { timeout: 60_000 }, () => {
  it('fill a formula down as one step and one entry for the save', async () => {
    book = await openBook()
    const { value, formula, undo, picture, saved } = book
    const before = picture()
    await apply(
      { op: 'set_formula', sheetId: 's1', address: 'D1', formula: '=A1+C1' },
      { op: 'fill_range', sheetId: 's1', source: 'D1', target: `D2:D${ROWS}` },
    )
    expect(formula(ROWS - 1, 3)).toBe(`=A${ROWS}+C${ROWS}`)
    expect(value(ROWS - 1, 3)).toBe(ROWS * 3)
    expect(value(1, 3)).toBe(6)
    const { fills, cells } = saved()
    expect(cells.length + fills.length).toBeLessThan(5)
    await undo()
    expect(picture()).toEqual(before)
  })

  it('fill one value, with the format of its cell', async () => {
    const cell = (row: number, column: number) =>
      column === 0
        ? { v: row, t: 2 }
        : row === 0 && column === 3
          ? { v: 45_000, t: 2, s: 'date' }
          : undefined
    book = await openBook({
      sheets: [{ ...usualSheet(), cell, formulas: [] }],
      styles: { date: { n: { pattern: 'yyyy-mm-dd' } } },
    })
    const { value, styleOf, undo } = book
    await apply({ op: 'fill_range', sheetId: 's1', source: 'D1', target: `D1:E${ROWS}` })
    expect([value(ROWS - 1, 4), styleOf(ROWS - 1, 4)?.n?.pattern]).toEqual([45_000, 'yyyy-mm-dd'])
    await undo()
    expect([value(ROWS - 1, 4), value(0, 3)]).toEqual([undefined, 45_000])
  })

  it('copy formulas along with their references', async () => {
    book = await openBook()
    const { value, formula, undo } = book
    await apply({ op: 'copy_range', sheetId: 's1', source: `A1:C${ROWS}`, target: 'E1' })
    expect(value(99, 4)).toBe(100)
    expect(value(99, 5)).toBe('item 9')
    expect(formula(99, 6)).toBe('=E100*2')
    expect(value(99, 6)).toBe(200)
    await undo()
    expect([value(99, 4), formula(99, 6)]).toEqual([undefined, undefined])
  })

  it('put results in place of the formulas', async () => {
    book = await openBook()
    const { value, formula, undo } = book
    await apply({ op: 'convert_to_values', sheetId: 's1', range: `A1:C${ROWS}` })
    expect([formula(500, 2), value(500, 2), value(500, 0)]).toEqual([undefined, 1002, 501])
    await undo()
    expect([formula(500, 2), value(500, 2)]).toEqual(['=A501*2', 1002])
  })

  it('replace texts, and leave numbers and formulas alone', async () => {
    book = await openBook()
    const { value, formula, undo } = book
    const range = `A1:C${ROWS}`
    await apply({ op: 'find_replace', sheetId: 's1', range, find: 'ITEM', replace: '품목' })
    expect([value(12, 1), value(12, 0), formula(12, 2)]).toEqual(['품목 2', 13, '=A13*2'])
    await undo()
    expect(value(12, 1)).toBe('item 2')
  })

  it('clear cells and keep their formats', async () => {
    book = await openBook()
    const { value, formula, undo, picture } = book
    const before = picture()
    await apply({ op: 'clear_range', sheetId: 's1', range: `B1:C${ROWS}` })
    expect([value(7, 1), value(7, 2), formula(7, 2), value(7, 0)]).toEqual([
      undefined,
      undefined,
      undefined,
      8,
    ])
    await undo()
    expect(picture()).toEqual(before)
  })

  it('sort rows with their formulas', async () => {
    book = await openBook()
    const { value, formula, undo } = book
    const range = `A1:C${ROWS}`
    await apply({ op: 'sort_range', sheetId: 's1', range, byColumn: 'A', order: 'desc' })
    expect([value(0, 0), value(0, 2), formula(0, 2)]).toEqual([ROWS, ROWS * 2, '=A1*2'])
    await undo()
    expect([value(0, 0), value(0, 2)]).toEqual([1, 2])
  })

  it('delete the rows of two selected areas as one step', async () => {
    book = await openBook()
    const { value, formula, undo, redo, picture, saved, journalSize } = book
    const before = picture()
    await apply(
      { op: 'delete_rows', sheetId: 's1', row: 9_000, count: 8_000 },
      { op: 'delete_rows', sheetId: 's1', row: 100, count: 200 },
    )
    const isDone = () => {
      expect([value(98, 0), value(99, 0), value(8_799, 0)]).toEqual([99, 300, 17_000])
      expect([value(8_799, 2), formula(8_799, 2)]).toEqual([34_000, '=A8800*2'])
      expect(saved().ops).toMatchObject([
        { kind: 'remove-rows', index: 8_999, count: 8_000 },
        { kind: 'remove-rows', index: 99, count: 200 },
      ])
    }
    isDone()
    await undo()
    expect(picture()).toEqual(before)
    expect(journalSize()).toBe(0)
    await redo()
    isDone()
  })

  it('take the cells one by one where the sheet is protected', async () => {
    book = await openBook()
    const { state, edits } = book
    ;(state.sheetProtections as Map<string, unknown>).set('s1', { protected: true })
    const write = vi.spyOn(edits, 'write')
    await outcomeOf([{ op: 'copy_range', sheetId: 's1', source: `A1:A${ROWS}`, target: 'E1' }])
    expect(write).not.toHaveBeenCalled()
  })
})

describe('rangeOpLimit', () => {
  it('grows with the memory once the grid has the whole workbook', async () => {
    book = await openBook({ sheets: [usualSheet(100)] })
    const { state } = book
    expect(rangeOpLimit(state)).toBeGreaterThan(10_000_000)
    expect(rangeOpLimit({ live: undefined })).toBe(200_000)
    vi.stubGlobal('window', { desktopApi: { systemMemoryBytes: 1024 ** 2 } })
    expect(rangeOpLimit(state)).toBe(200_000)
  })
})
