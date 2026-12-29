/**
 * Formulas written into a workbook too large to be in the grid as a whole: a
 * sum over a column is that of the file's column and not of the rows on screen.
 */
import { CellValueType } from '@univerjs/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { parseRange } from '@genoffice/xlsx-gateway/domain/cell-address'
import { CellsStillComing, type ChartGridValue } from '../src/renderer/chart-sync-pending'
import { createEditJournal, recordSetRangeValues } from '../src/renderer/edit-journal'
import { PartialFormulas } from '../src/renderer/partial-formulas'
import type { LazyWorkbookState } from '../src/renderer/univer-state'

const ROWS = 60_000
const NUMBER = CellValueType.NUMBER

/** The file: A counts the rows, B says which is odd; and the cells written since. */
function open(more: { cellLimit?: number } = {}) {
  const editJournal = createEditJournal()
  const state = {
    editJournal,
    file: {
      sheets: [
        { id: 'data', name: 'Data', rowCount: ROWS, columnCount: 2 },
        { id: 'other', name: 'Other', rowCount: 3, columnCount: 1 },
      ],
    },
  } as unknown as LazyWorkbookState
  const inFile = (sheetId: string, row: number, column: number): ChartGridValue => {
    if (sheetId === 'other') return row < 3 && column === 0 ? 100 : null
    if (row >= ROWS || column > 1) return null
    return column === 0 ? row + 1 : row % 2 ? 'even' : 'odd'
  }
  const read = vi.fn(async (sheetId: string, range: string): Promise<ChartGridValue[][]> => {
    const { startRow, endRow, startColumn, endColumn } = parseRange(range)
    const cells = editJournal.cells.get(sheetId)
    return Array.from({ length: endRow - startRow + 1 }, (_row, down) =>
      Array.from({ length: endColumn - startColumn + 1 }, (_column, right) => {
        const [row, column] = [startRow + down, startColumn + right]
        const entry = cells?.get(`${row}:${column}`)
        return entry?.hasValue ? entry.value : inFile(sheetId, row, column)
      }),
    )
  })
  const onUnknown = vi.fn()
  const formulas = new PartialFormulas(state, {
    read,
    sheets: () => state.file.sheets,
    cellLimit: more.cellLimit ?? 1_000_000,
    onResults: () => undefined,
    onUnknown,
  })
  const type = (row: number, column: number, cell: object, sheetId = 'data'): void => {
    formulas.contentWritten(
      sheetId,
      recordSetRangeValues(editJournal, sheetId, { [row]: { [column]: cell } }),
    )
  }
  const settled = (): Promise<void> => vi.waitUntil(() => formulas.idle).then(() => undefined)
  return { editJournal, formulas, read, type, settled, onUnknown, state }
}

describe('formulas over cells that are not in the grid', () => {
  beforeEach(() => void vi.useFakeTimers({ shouldAdvanceTime: true, advanceTimeDelta: 100 }))
  afterEach(() => void vi.useRealTimers())

  it('come to what the whole column holds, and show no number before', async () => {
    const { formulas, type, settled } = open()
    type(0, 3, { f: '=SUM(A:A)' })
    type(1, 3, { f: '=COUNTIF(B1:B60000,"odd")' })
    type(2, 3, { f: '=SUM(Other!A1:A9)' })
    expect(formulas.shownAt('data', 0, 3)).toEqual({ v: '…', t: CellValueType.STRING })
    await settled()
    expect(formulas.shownAt('data', 0, 3)).toEqual({ v: (ROWS * (ROWS + 1)) / 2, t: NUMBER })
    expect(formulas.shownAt('data', 1, 3)).toEqual({ v: ROWS / 2, t: NUMBER })
    expect(formulas.shownAt('data', 2, 3)).toEqual({ v: 300, t: NUMBER })
    // cells without a formula, and formulas that read none, are the engine's
    type(3, 3, { f: '=1+1' })
    expect(formulas.shownAt('data', 3, 3)).toBeUndefined()
    expect(formulas.shownAt('data', 0, 0)).toBeUndefined()
  })

  it('follow the cells they read, also through one another', async () => {
    const { formulas, type, settled, read } = open()
    type(0, 3, { f: '=MAX(A:A)' })
    type(0, 4, { f: '=D1*2' })
    await settled()
    expect(formulas.shownAt('data', 0, 4)).toEqual({ v: 2 * ROWS, t: NUMBER })
    type(5, 0, { v: 1_000_000 })
    expect(formulas.shownAt('data', 0, 4)).toEqual({ v: '…', t: CellValueType.STRING })
    await settled()
    expect(formulas.shownAt('data', 0, 3)).toEqual({ v: 1_000_000, t: NUMBER })
    expect(formulas.shownAt('data', 0, 4)).toEqual({ v: 2_000_000, t: NUMBER })
    // a cell nobody reads costs nothing
    read.mockClear()
    type(9, 1, { v: 'x' })
    await settled()
    expect(read).not.toHaveBeenCalled()
  })

  it('are gone with their formula, and come back with it', async () => {
    const { formulas, type, settled } = open()
    type(0, 3, { f: '=MIN(A:A)' })
    await settled()
    type(0, 3, { v: 7, f: null })
    expect(formulas.shownAt('data', 0, 3)).toBeUndefined()
    type(0, 3, { f: '=MIN(A:A)', v: null })
    await settled()
    expect(formulas.shownAt('data', 0, 3)).toEqual({ v: 1, t: NUMBER })
    formulas.rangeWritten('data', { startRow: 0, endRow: 9, startColumn: 3, endColumn: 3 })
    expect(formulas.shownAt('data', 0, 3)).toBeUndefined()
  })

  it('say so when they cannot be calculated, and never show a part', async () => {
    const { formulas, type, settled, onUnknown } = open({ cellLimit: 50_000 })
    type(0, 3, { f: '=SUM(A:A)' })
    type(1, 3, { f: '=SUM(A1:A10)' })
    type(2, 3, { f: '=SUBTOTAL(9,A1:A10)' })
    type(3, 3, { f: '=E4' })
    type(3, 4, { f: '=D4' })
    await settled()
    const none = { v: '…', t: CellValueType.STRING }
    expect(formulas.shownAt('data', 0, 3)).toEqual(none)
    expect(formulas.shownAt('data', 1, 3)).toEqual({ v: 55, t: NUMBER })
    expect(formulas.shownAt('data', 2, 3)).toEqual(none)
    expect(formulas.shownAt('data', 3, 3)).toEqual(none)
    expect(onUnknown).toHaveBeenCalledOnce()
    expect(await formulas.results(Date.now() + 1_000)).toEqual([
      { sheetId: 'data', row: 1, column: 3, value: 55 },
    ])
  })

  it('start over when a cell is edited meanwhile, and wait for a file that is not indexed yet', async () => {
    const { formulas, type, settled, read } = open()
    read.mockRejectedValueOnce(new CellsStillComing('indexing'))
    type(0, 3, { f: '=SUM(A1:A3)' })
    await vi.waitUntil(() => read.mock.calls.length === 1)
    let give = (_values: ChartGridValue[][]): void => undefined
    read.mockReturnValueOnce(new Promise((resolve) => (give = resolve)))
    await vi.waitUntil(() => read.mock.calls.length === 2)
    type(0, 0, { v: 10 })
    give([[1], [2], [3]])
    await settled()
    expect(formulas.shownAt('data', 0, 3)).toEqual({ v: 15, t: NUMBER })
  })

  it('take the formulas of the journal again after rows went elsewhere', async () => {
    const { formulas, editJournal, settled } = open()
    recordSetRangeValues(editJournal, 'data', { 4: { 3: { f: '=COUNT(A:A)' } } })
    formulas.linesChanged()
    await settled()
    expect(formulas.shownAt('data', 4, 3)).toEqual({ v: ROWS, t: NUMBER })
  })
})
