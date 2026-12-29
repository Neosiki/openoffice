/** The undo of a table change that also moved rows, beside a fill made before. */
import { afterEach, expect, it, vi } from 'vitest'

import { recordBulkConstantFill } from '../src/renderer/edit-journal'
import { undoBatch, watchTables } from '../src/renderer/table-undo'
import { openBook, span, usualSheet, type Book } from './live-workbook'

vi.hoisted(() => {
  Object.assign(globalThis, { Path2D: class {} })
})

let book: Book
afterEach(() => book.dispose())

it('leaves the fill where it was, and drops the formulas that came with the table', async () => {
  book = await openBook({ sheets: [usualSheet(200)] })
  const { runtime, state } = book
  const { editJournal } = state
  recordBulkConstantFill(editJournal, { sheetId: 's1', ...span(50, 59, 6), value: 0 })
  const fillsNow = () => book.saved().fills.map(({ startRow, endRow }) => [startRow, endRow])

  const batch = undoBatch(runtime)
  const end = watchTables(runtime, state, () => undefined)
  runtime.univerAPI.getActiveWorkbook()!.getActiveSheet().insertRows(10, 1)
  recordBulkConstantFill(editJournal, {
    ...{ sheetId: 's1', ...span(2, 2, 7), value: null, formula: '=SUM(T1[a])' },
  })
  editJournal.tableAdds.push({ sheetId: 's1', name: 'T1' } as never)
  end()
  batch?.dispose()
  await book.settled()
  const changed = [
    [51, 60],
    [2, 2],
  ]
  expect(fillsNow()).toEqual(changed)

  await book.undo()
  expect(fillsNow()).toEqual([[50, 59]])
  expect(editJournal.tableAdds).toEqual([])
  await book.redo()
  expect(fillsNow()).toEqual(changed)
  await book.undo()
  expect(fillsNow()).toEqual([[50, 59]])
})
