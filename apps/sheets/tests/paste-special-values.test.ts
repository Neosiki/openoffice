/** Paste Special takes what cells hold, not what they show. */
import { afterEach, describe, expect, it } from 'vitest'

import {
  applyPasteSpecial,
  type PasteSpecialOptions,
  type PasteSpecialSource,
} from '../src/renderer/paste-special'
import { openBook, ROWS, UNIT, usualSheet, type Book } from './live-workbook'

let book: Book
afterEach(() => book.dispose())

const base: PasteSpecialOptions = {
  ...{ type: 'all', operation: 'none', skipBlanks: false, transpose: false, link: false },
}
const lines = (count: number): number[] => Array.from({ length: count }, (_unused, at) => at)

async function paste(
  rows: number,
  cols: number,
  target: readonly [row: number, column: number],
  options: Partial<PasteSpecialOptions>,
): Promise<void> {
  const { runtime, lazyWorkbookRef, edits, settled } = book
  const source: PasteSpecialSource = {
    ...{ kind: 'internal', unitId: UNIT, subUnitId: 's1', cut: false },
    ...{ rows: lines(rows), cols: lines(cols) },
  }
  const sheet = runtime.univerAPI.getActiveWorkbook()!.getActiveSheet()
  sheet.setActiveSelection(sheet.getRange(target[0], target[1], 1, 1))
  expect(
    await applyPasteSpecial(runtime, source, { ...base, ...options }, lazyWorkbookRef, edits),
  ).toEqual({ ok: true })
  await settled()
}

const styles = {
  short: { n: { pattern: '0.0E+00' } },
  day: { n: { pattern: 'yyyy-mm-dd' } },
  yes: { n: { pattern: '#,##0.0' } },
}
const cell = (row: number, column: number) =>
  column === 0
    ? { v: 1234567.891 + row, t: 2, s: 'short' }
    : column === 1
      ? { v: 45_356 + (row % 300), t: 2, s: 'day' }
      : column === 2
        ? { v: row % 2, t: 3 }
        : column === 3
          ? { v: 0.25, t: 2, s: 'yes' }
          : undefined

describe.each([
  ['a few cells', 4],
  ['a great many', ROWS],
])('Paste Special of %s', { timeout: 60_000 }, (_name, rows) => {
  const open = async (): Promise<void> => {
    book = await openBook({
      sheets: [{ ...usualSheet(Math.max(rows, 100)), columns: 12, cell, formulas: [] }],
      styles,
    })
  }

  it('adds what is in the cells', async () => {
    await open()
    const { value, undo } = book
    await paste(rows, 1, [0, 3], { type: 'values', operation: 'add' })
    expect(value(0, 3)).toBe(1234567.891 + 0.25)
    expect(value(3, 3)).toBe(1234570.891 + 0.25)
    await undo()
    expect(value(0, 3)).toBe(0.25)
  })

  it('pastes values with their number formats', async () => {
    await open()
    const { raw, styleOf } = book
    await paste(rows, 3, [0, 6], { type: 'values-numfmt' })
    expect(raw(1, 6)).toMatchObject({ v: 1234568.891, t: 2 })
    expect(raw(1, 7)).toMatchObject({ v: 45_357, t: 2 })
    expect(raw(1, 8)).toMatchObject({ v: 1, t: 3 })
    expect(styleOf(1, 7)?.n?.pattern).toBe('yyyy-mm-dd')
  })
})

describe('Paste Special, transposed', () => {
  it('has the values of the cells', async () => {
    book = await openBook({ sheets: [{ ...usualSheet(100), cell, formulas: [] }], styles })
    await paste(3, 2, [20, 4], { transpose: true })
    const { value } = book
    expect([value(20, 4), value(20, 6), value(21, 5)]).toEqual([1234567.891, 1234569.891, 45_357])
  })
})
