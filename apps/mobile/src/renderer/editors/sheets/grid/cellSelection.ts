/** Which cell is selected, and selecting one, for the gestures and the cell menu. */
import { IUniverInstanceService, RANGE_TYPE, type IRange } from '@univerjs/core'
import { SheetsSelectionsService, getSheetCommandTarget } from '@univerjs/sheets'
import type { UniverRuntime } from '../../../../../../sheets/src/renderer/univer-state'

const has = (range: IRange, row: number, column: number): boolean =>
  row >= range.startRow &&
  row <= range.endRow &&
  column >= range.startColumn &&
  column <= range.endColumn

function currentSelections(runtime: UniverRuntime) {
  return runtime.univer.__getInjector().get(SheetsSelectionsService).getCurrentSelections() ?? []
}

/** Whether `(row, column)` lies inside any currently active selection range. */
export function isCellInSelection(runtime: UniverRuntime, row: number, column: number): boolean {
  return currentSelections(runtime).some(({ range }) => has(range, row, column))
}

/** Whether one cell, a merged one counting as one, is all that is selected; which one, if asked. */
export function isOneCellSelected(
  runtime: UniverRuntime,
  cell?: { readonly row: number; readonly column: number },
): boolean {
  const [only, ...more] = currentSelections(runtime)
  if (!only?.primary || more.length > 0) return false
  const { range, primary } = only
  return (
    range.startRow === primary.startRow &&
    range.endRow === primary.endRow &&
    range.startColumn === primary.startColumn &&
    range.endColumn === primary.endColumn &&
    (!cell || has(range, cell.row, cell.column))
  )
}

/** Selects one cell, or the whole merged cell it belongs to. Does not focus Univer's hidden input. */
export function selectCell(runtime: UniverRuntime, row: number, column: number): void {
  const injector = runtime.univer.__getInjector()
  const target = getSheetCommandTarget(injector.get(IUniverInstanceService))
  if (!target) return
  const { worksheet, unitId, subUnitId } = target
  const maxRow = worksheet.getRowCount() - 1
  const maxCol = worksheet.getColumnCount() - 1
  if (row < 0 || column < 0 || row > maxRow || column > maxCol) return

  const merge = worksheet.getMergeData().find((area) => has(area, row, column))
  const range: IRange = {
    startRow: merge?.startRow ?? row,
    endRow: merge?.endRow ?? row,
    startColumn: merge?.startColumn ?? column,
    endColumn: merge?.endColumn ?? column,
    rangeType: RANGE_TYPE.NORMAL,
  }
  injector.get(SheetsSelectionsService).setSelections(unitId, subUnitId, [
    {
      range,
      primary: {
        actualRow: range.startRow,
        actualColumn: range.startColumn,
        startRow: range.startRow,
        endRow: range.endRow,
        startColumn: range.startColumn,
        endColumn: range.endColumn,
        isMerged: merge !== undefined,
        isMergedMainCell: merge !== undefined,
      },
      style: null,
    },
  ])
}
