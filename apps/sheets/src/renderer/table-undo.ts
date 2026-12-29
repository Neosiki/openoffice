/**
 * The undo of a change to a table.
 *
 * Univer takes back its own table and the cells. What the file and the journal
 * have of the tables it does not know, nor the formulas the app keeps: a table
 * came back on the screen while the save left it out, and the formulas naming it
 * were lost with it.
 */
import { IUndoRedoService } from '@univerjs/core'

import { restoreJournalCells } from './edit-journal'
import type { FileTable } from './table-bands'
import { tablesOnScreen } from './table-bands'
import type { LazyWorkbookState, UniverRuntime } from './univer-state'
import { pushVisualUndo } from './univer-sync'

function recordsOf({ editJournal, file, live }: LazyWorkbookState) {
  const { tableAdds, tableEdits, bulkConstantFills, cells } = editJournal
  return {
    adds: [...tableAdds],
    edits: new Map(tableEdits),
    files: new Map(file.sheets.map(({ id, tables }) => [id, [...tables]])),
    formulas: live?.snapshot(),
    lines: [...editJournal.structuralOps.values()].flat().filter((op) => 'index' in op).length,
    // The texts of formulas that name another table, or cells instead, are fills.
    fills: new Map([...bulkConstantFills].map(([sheetId, fills]) => [sheetId, [...fills]])),
    cells: new Map([...cells].map(([sheetId, entries]) => [sheetId, new Map(entries)])),
  }
}
type Records = ReturnType<typeof recordsOf>

const isSame = <T>(a: readonly T[], b: readonly T[]): boolean =>
  a.length === b.length && a.every((one, at) => one === b[at])

const sameTables = (a: Records, b: Records): boolean =>
  isSame(a.adds, b.adds) &&
  isSame([...a.edits.values()], [...b.edits.values()]) &&
  [...a.files].every(([sheetId, tables]) => isSame(tables, b.files.get(sheetId) ?? []))

/**
 * Takes the fills back that came with the change, before all else of the undo:
 * the rows it moved are still where it put them, and the fills of before move
 * back with them. What a fill had taken the place of returns, where it was.
 */
function dropFills({ editJournal }: LazyWorkbookState, before: Records, after: Records): void {
  const { bulkConstantFills, cells } = editJournal
  for (const [sheetId, fills] of bulkConstantFills) {
    const known = new Set((before.fills.get(sheetId) ?? []).map(({ journalId }) => journalId))
    const left = fills.filter(({ journalId }) => known.has(journalId))
    if (left.length === fills.length) continue
    const isUnder = ({ row, column }: { row: number; column: number }): boolean =>
      fills.some(
        (fill) =>
          !known.has(fill.journalId) &&
          row >= fill.startRow &&
          row <= fill.endRow &&
          column >= fill.startColumn &&
          column <= fill.endColumn,
      )
    if (left.length > 0) bulkConstantFills.set(sheetId, left)
    else bulkConstantFills.delete(sheetId)
    if (before.lines !== after.lines) continue
    const were = [...(before.cells.get(sheetId)?.values() ?? [])]
    const lost = were.filter(
      (entry) =>
        entry.hasValue &&
        !cells.get(sheetId)?.get(`${entry.row}:${entry.column}`)?.hasValue &&
        isUnder(entry),
    )
    restoreJournalCells(editJournal, sheetId, lost)
  }
}

/** Gives the sheets whose tables of the file changed, with those they had. */
function putBack(state: LazyWorkbookState, records: Records): Map<string, FileTable[]> {
  const { tableAdds, tableEdits } = state.editJournal
  tableAdds.splice(0, tableAdds.length, ...records.adds)
  tableEdits.clear()
  for (const [key, edit] of records.edits) tableEdits.set(key, edit)
  const before = new Map<string, FileTable[]>()
  for (const { id, tables } of state.file.sheets) {
    const next = records.files.get(id) ?? []
    if (isSame(tables, next)) continue
    before.set(id, tablesOnScreen(state, id))
    ;(tables as FileTable[]).splice(0, tables.length, ...next)
  }
  if (records.formulas) state.live?.restore(records.formulas)
  return before
}

/**
 * Remembers the tables as they are. What it returns is called after the change,
 * before its undo entry is complete, and adds to that what Univer leaves out.
 */
export function watchTables(
  runtime: UniverRuntime,
  state: LazyWorkbookState,
  onPutBack: (before: ReadonlyMap<string, readonly FileTable[]>) => void,
): () => void {
  const before = recordsOf(state)
  return () => {
    const after = recordsOf(state)
    if (sameTables(before, after)) return
    pushVisualUndo(runtime, {
      undo: () => {
        dropFills(state, before, after)
        onPutBack(putBack(state, before))
      },
      redo: () => {
        const { bulkConstantFills } = state.editJournal
        for (const [sheetId, fills] of after.fills) bulkConstantFills.set(sheetId, [...fills])
        onPutBack(putBack(state, after))
      },
    })
  }
}

/** One entry of the undo for all that is done until it is disposed of. */
export function undoBatch(runtime: UniverRuntime): { dispose(): void } | null {
  const unitId = runtime.univerAPI.getActiveWorkbook()?.getId()
  if (!unitId) return null
  return runtime.univer.__getInjector().get(IUndoRedoService).__tempBatchingUndoRedo(unitId)
}
