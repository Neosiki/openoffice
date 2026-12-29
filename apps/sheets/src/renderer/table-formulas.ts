/**
 * Formulas that name a table which is about to be cells like any others. As in
 * Excel they go on with references to the cells. Univer would leave #REF! in
 * each of them, and the save would write that.
 */
import { SetRangeValuesCommand } from '@univerjs/sheets'

import { recordBulkConstantFill } from './edit-journal'
import { engineFormulas } from './engine-formulas'
import { spanOf } from './formula-runs'
import { withoutTable } from './structured-references'
import { tablePlaces } from './table-places'
import type { LazyWorkbookState, UniverRuntime } from './univer-state'

export async function nameCellsForTable(
  runtime: UniverRuntime,
  state: LazyWorkbookState,
  name: string,
): Promise<void> {
  const table = tablePlaces(runtime, state).get(name.toLowerCase())
  const workbook = runtime.univerAPI.getActiveWorkbook()
  if (!table || !workbook) return
  const reworded = state.live?.reword((text, row) => withoutTable(text, table, row)) ?? []
  for (const { sheetId, run } of reworded) {
    const range = { sheetId, ...spanOf(run) }
    recordBulkConstantFill(state.editJournal, { ...range, value: null, formula: run.text })
  }
  for (const sheet of workbook.getSheets()) {
    const subUnitId = sheet.getSheetId()
    const value: Record<number, Record<number, { f: string; si: null }>> = {}
    const range = { startRow: Infinity, endRow: 0, startColumn: Infinity, endColumn: 0 }
    for (const [row, column, text] of engineFormulas(runtime, subUnitId)) {
      const f = withoutTable(text, table, row)
      if (f === text) continue
      ;(value[row] ??= {})[column] = { f, si: null }
      range.startRow = Math.min(range.startRow, row)
      range.endRow = Math.max(range.endRow, row)
      range.startColumn = Math.min(range.startColumn, column)
      range.endColumn = Math.max(range.endColumn, column)
    }
    if (range.startRow === Infinity) continue
    const params = { unitId: workbook.getId(), subUnitId, range, value }
    await runtime.univerAPI.executeCommand(SetRangeValuesCommand.id, params)
  }
  for (const defined of workbook.getDefinedNames()) {
    const text = defined.getFormulaOrRefString()
    // In a name there is no row of its own.
    const next = withoutTable(text, table, null)
    if (next !== text) defined.setFormula(next.replace(/^=/, ''))
  }
}
