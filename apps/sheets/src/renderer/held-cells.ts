/**
 * Cells that show what they hold in the format they have, with nothing added by
 * a rule, a table or a formula. Univer asks some twenty interceptors about a
 * cell before it shows it, a few microseconds each time; what reads a great
 * many cells need not ask about these.
 */
import { type ICellData, type Nullable, type Workbook, type Worksheet } from '@univerjs/core'
import { FormulaDataModel } from '@univerjs/engine-formula'
import { ConditionalFormattingRuleModel } from '@univerjs/preset-sheets-conditional-formatting'
import { SheetDataValidationModel } from '@univerjs/sheets-data-validation'
import { TableManager } from '@univerjs/sheets-table'

import { crosses } from './cell-tiles'
import type { CellSpan } from './formula-runs'
import { formulaViewSheets } from './formula-view'
import { shownTextReader } from './shown-text'
import type { LazyWorkbookState, UniverRuntime } from './univer-state'

export interface HeldCells {
  /** Whether this cell is one of them. */
  has(row: number, column: number, cell: Nullable<ICellData>): boolean
  /** The text it shows in a column that has room for it. */
  textOf(cell: ICellData, column: number): string | null
}

/** The ones among the cells of a range; null: none can be told apart. */
export function heldCells(
  runtime: UniverRuntime,
  state: LazyWorkbookState | null,
  workbook: Workbook,
  sheet: Worksheet,
  range: CellSpan,
): HeldCells | null {
  const [unitId, sheetId] = [workbook.getUnitId(), sheet.getSheetId()]
  const injector = runtime.univer.__getInjector()
  if (state?.partial || formulaViewSheets(state).has(sheetId)) return null
  // Results that run over from the formula of another cell stand in no cell.
  const spilled = injector.get(FormulaDataModel).getArrayFormulaCellData()?.[unitId]?.[sheetId]
  if (spilled && Object.keys(spilled).length > 0) return null
  const ruled = [
    ...(injector.get(ConditionalFormattingRuleModel).getSubunitRules(unitId, sheetId) ?? []),
    ...injector.get(SheetDataValidationModel).getRules(unitId, sheetId),
  ].flatMap(({ ranges }) => ranges)
  const tables = injector.get(TableManager).getTablesBySubunitId(unitId, sheetId)
  const dressed: CellSpan[] = [...ruled, ...tables.map((table) => table.getRange())]
    .map((one) => ({
      // A whole row or column names its other end NaN.
      startRow: one.startRow || 0,
      endRow: Number.isNaN(one.endRow) ? range.endRow : one.endRow,
      startColumn: one.startColumn || 0,
      endColumn: Number.isNaN(one.endColumn) ? range.endColumn : one.endColumn,
    }))
    .filter((one) => crosses(one, range))
  const byColumn = new Map<number, readonly CellSpan[]>()
  const over = (column: number): readonly CellSpan[] => {
    let spans = byColumn.get(column)
    if (!spans) {
      spans = dressed.filter((one) => column >= one.startColumn && column <= one.endColumn)
      byColumn.set(column, spans)
    }
    return spans
  }
  const styles = workbook.getStyles()
  const colours = new Map<string, boolean>()
  /// A format can have a colour of its own for some values.
  const hasColour = ({ s }: ICellData): boolean => {
    if (!s) return false
    if (typeof s !== 'string') return s.n?.pattern?.includes('[') === true
    let has = colours.get(s)
    if (has === undefined) {
      has = styles.get(s)?.n?.pattern?.includes('[') === true
      colours.set(s, has)
    }
    return has
  }
  const textOf = shownTextReader(runtime, sheet, workbook, { date1904: state?.file.date1904 })
  return {
    has(row, column, cell) {
      if (over(column).some((one) => row >= one.startRow && row <= one.endRow)) return false
      if (!cell) return true
      // The file's own result can stand in for an error.
      const isError = typeof cell.v === 'string' && cell.v.startsWith('#')
      return !cell.p && !isError && !hasColour(cell)
    },
    textOf,
  }
}
