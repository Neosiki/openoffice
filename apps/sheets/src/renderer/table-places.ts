/** Where the tables of the open workbook are now, for the formulas that name them. */
import { TableManager } from '@univerjs/sheets-table'

import { planFileTableRegistrations } from './file-tables'
import type { TablePlace } from './structured-references'
import type { LazyWorkbookState, UniverRuntime } from './univer-state'

/**
 * The tables by their names, lowercased. Univer has them once they are
 * installed and moves them with their cells; until then they are where the file
 * has them.
 */
export function tablePlaces(
  runtime: UniverRuntime,
  state: LazyWorkbookState,
): Map<string, TablePlace> {
  const places = new Map<string, TablePlace>()
  const workbook = runtime.univerAPI.getActiveWorkbook()?.getWorkbook()
  if (!workbook) return places
  const { tableAdds, structuralOps } = state.editJournal
  const names = tableAdds.map(({ name }) => name)
  const fromFile = planFileTableRegistrations(state.file.sheets, names)
  const totals = new Set<string>()
  for (const { sheetId, tableIndex, tableId } of fromFile) {
    const sheet = state.file.sheets.find(({ id }) => id === sheetId)
    if ((sheet?.tables[tableIndex]?.totalsRowCount ?? 0) > 0) totals.add(tableId)
  }
  const add = (
    { sheetId, name }: { readonly sheetId: string; readonly name: string },
    range: { startRow: number; endRow: number; startColumn: number },
    columns: readonly string[],
    hasTotals: boolean,
  ): void => {
    const sheet = workbook.getSheetBySheetId(sheetId)?.getName()
    if (sheet === undefined) return
    const { startRow, endRow, startColumn } = range
    // Univer and the plan have tables with a header only, and leave out the totals.
    const rows = { startRow: startRow + 1, endRow, hasHeader: true, hasTotals }
    places.set(name.toLowerCase(), { name, sheetId, sheet, ...rows, startColumn, columns })
  }
  for (const { sheetId, tableName, tableId, range, columns } of fromFile) {
    if (!columns || (structuralOps.get(sheetId)?.length ?? 0) > 0) continue
    add({ sheetId, name: tableName }, range, columns, totals.has(tableId))
  }
  const installed = runtime.univer.__getInjector().get(TableManager)
  for (const table of installed.getTableList(workbook.getUnitId())) {
    const { id, name, range, subUnitId, columns } = table
    if (table.showHeader === false) places.delete(name.toLowerCase())
    else {
      const hasTotals =
        totals.has(id) || tableAdds.some((one) => one.name === name && one.totalsRow)
      const at = { sheetId: subUnitId, name }
      add(at, range, columns?.map(({ displayName }) => displayName) ?? [], hasTotals)
    }
  }
  return places
}
