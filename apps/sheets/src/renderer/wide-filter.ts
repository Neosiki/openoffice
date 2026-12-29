/**
 * AutoFilter in a workbook that is all in the grid.
 *
 * Univer composes every cell of the column, styles and all, to see what it
 * shows: seconds for half a million rows, once to list the values and again to
 * filter by them. Here both read the cells (shown-text.ts). Filters by color
 * and columns with merged or spilled cells still go through Univer.
 */
import {
  extractPureTextFromCell,
  IUniverInstanceService,
  UniverInstanceType,
  type ICellData,
  type IRange,
  type Nullable,
  type Workbook,
  type Worksheet,
} from '@univerjs/core'
import { FilterBy, FilterColumn } from '@univerjs/sheets-filter'

import type { Rows } from './cell-restyle'
import type { FilterValueSource } from './large-filter'
import { shownTextReader } from './shown-text'
import type { LazyWorkbookState, UniverRuntime } from './univer-state'

interface FilterContext {
  readonly runtime: UniverRuntime
  readonly lazyWorkbookRef: { readonly current: LazyWorkbookState | null }
}

/// Univer keeps these to itself.
interface ColumnInternals {
  readonly unitId: string
  readonly _worksheet: Worksheet
  readonly _range: Nullable<IRange>
  readonly _column: number
  readonly _filterBy: FilterBy
  readonly _filterFn: ((value: string | number | null) => boolean) | null
  calc(context: { getAlreadyFilteredOutRows(): ReadonlySet<number> }): Set<number>
}

let context: FilterContext | null = null

/** Reads what the cells of a column show; null: Univer has to tell. */
function columnTexts(sheet: Worksheet, column: number, startRow: number, endRow: number) {
  const { runtime, lazyWorkbookRef } = context ?? {}
  const state = lazyWorkbookRef?.current
  const unitId = sheet.getUnitId()
  if (!runtime || !state?.live?.ready || unitId !== `file-${state.file.sha256}`) return null
  const span = { startRow, endRow, startColumn: column, endColumn: column }
  const isMerged = sheet
    .getMergeData()
    .some(
      (merge) =>
        merge.startColumn <= column &&
        merge.endColumn >= column &&
        merge.startRow <= endRow &&
        merge.endRow >= startRow,
    )
  if (isMerged || state.live.hasArrayFormula(sheet.getSheetId(), span)) return null
  const workbook = runtime.univer
    .__getInjector()
    .get(IUniverInstanceService)
    .getUnit<Workbook>(unitId, UniverInstanceType.UNIVER_SHEET)
  if (!workbook) return null
  const rows = sheet.getCellMatrix().getMatrix() as Rows
  const read = shownTextReader(runtime, sheet, workbook, state.file)
  const text = (cell: ICellData): string =>
    cell.p ? extractPureTextFromCell(cell) : (read(cell, column) ?? '')
  return { rows, text }
}

/** What a condition is tried on: a number itself, and otherwise the text. */
function conditionValue(cell: ICellData | undefined, text: (cell: ICellData) => string) {
  if (!cell) return null
  const isNumber = typeof cell.v === 'number' && !cell.p && cell.t !== 3
  return isNumber ? (cell.v as number) : text(cell)
}

export function installWideFilter(ctx: FilterContext): void {
  const first = context === null
  context = ctx
  if (!first) return
  const proto = FilterColumn.prototype as unknown as ColumnInternals
  const { calc } = proto
  proto.calc = function (others) {
    const { _worksheet: sheet, _range: range, _column: column, _filterBy: by } = this
    const passes = this._filterFn
    const cells =
      range && passes && by !== FilterBy.COLORS
        ? columnTexts(sheet, column, range.startRow + 1, range.endRow)
        : null
    if (!cells) return calc.call(this, others)
    const { rows, text } = cells
    const hidden = others.getAlreadyFilteredOutRows()
    const out = new Set<number>()
    for (let row = range!.startRow + 1; row <= range!.endRow; row += 1) {
      if (hidden.has(row)) continue
      const cell = rows[row]?.[column]
      const value = by === FilterBy.VALUES ? (cell ? text(cell) : '') : conditionValue(cell, text)
      if (!passes!(value)) out.add(row)
    }
    return out
  }
}

/** The cells of a sheet for the list of values of its filter. */
export function filterValueSource(sheet: Worksheet): FilterValueSource {
  return {
    getCellRaw: (row, column) => sheet.getCellRaw(row, column) as ICellData | null,
    iterateByColumn: (range) => {
      const { startRow, endRow, startColumn } = range
      const cells = columnTexts(sheet, startColumn, startRow, endRow)
      if (!cells) {
        // Empty cells too: they are the list's blank entry.
        return sheet.iterateByColumn(range, false, false) as ReturnType<
          FilterValueSource['iterateByColumn']
        >
      }
      return (function* () {
        for (let row = startRow; row <= endRow; row += 1) {
          const cell = cells.rows[row]?.[startColumn]
          const { s } = cell ?? {}
          yield { row, value: cell ? { v: cells.text(cell), ...(s ? { s } : {}) } : null }
        }
      })()
    },
  }
}
