import { CellValueType, type ICellData } from '@univerjs/core'
import { MAX_GRID_COLUMNS, MAX_GRID_ROWS } from '@genoffice/xlsx-gateway/shared/grid-bounds'

import { linesOf } from './cell-tiles'
import { type FillSeriesDirection, type FillSeriesOptions, planFillSeries } from './fill-series'
import type { TFunc } from './i18n/locale'
import type { LazyWorkbookState, UniverRuntime } from './univer-state'
import { highestOf, lowestOf } from './value-reach'
import type { WideEdits } from './wide-edits'
import { writeCells } from './wide-grid'

/// Writes the series into the active selection; each write is a normal
/// set-range-values edit, so it journals and undoes like typing. A long one is
/// one change (wide-grid.ts).
export function applyFillSeries(
  runtime: UniverRuntime,
  options: FillSeriesOptions,
  t: TFunc,
  wide: { readonly state: LazyWorkbookState | null; readonly edits: WideEdits | null },
): string | null {
  // Open-ended runs (single cell + stop) may need rows/columns past the
  // current grid; the sheet grows to fit, like Excel's unbounded grid.
  const workbook = runtime.univerAPI.getActiveWorkbook()
  const sheet = workbook?.getActiveSheet()
  const active = workbook?.getActiveRange()
  if (!sheet || !active) return t('appSelectRangeFirst')
  const { startRow, startColumn } = active.getRange()
  const cells = active.getCellDatas()
  // Seeds: raw numbers, numeric text typed as NUMBER, or a formula's result.
  const grid = cells.map((row, r) =>
    row.map((cell, c) => {
      const v = cell?.v
      if (typeof v === 'number') return v
      if (typeof v === 'string' && cell?.t === CellValueType.NUMBER && v.trim() !== '') {
        const numeric = Number(v)
        if (Number.isFinite(numeric)) return numeric
      }
      if (cell?.f !== undefined || cell?.si !== undefined) {
        const result = sheet.getRange(startRow + r, startColumn + c).getValue()
        if (typeof result === 'number') return result
      }
      return v ?? null
    }),
  )
  const byRows = options.direction === 'rows'
  const toTheEnd = byRows ? MAX_GRID_COLUMNS - startColumn : MAX_GRID_ROWS - startRow
  const writes = planFillSeries(grid, options, toTheEnd)
  if (writes.length === 0) return t('appFillSeriesNothing')
  const needRows = highestOf(writes.map((write) => startRow + write.row + write.values.length))
  const needColumns = highestOf(
    writes.map((write) => startColumn + write.column + (write.values[0]?.length ?? 0)),
  )
  // Excel's Series replaces the target cells outright: setValues merges,
  // so formulas and rich text must be cleared explicitly.
  type Write = (typeof writes)[number]
  const cellOf = (v: number): ICellData => {
    return { v, t: CellValueType.NUMBER, f: null, si: null, p: null }
  }
  // Filled cells take their line's seed format so a date series keeps
  // showing dates.
  const seedStyleOf = ({ row, column }: Write) =>
    byRows ? cells[row]?.[0]?.s : cells[0]?.[column]?.s
  const top = startRow + lowestOf(writes.map((write) => write.row))
  const left = startColumn + lowestOf(writes.map((write) => write.column))
  const byLine = new Map(writes.map((write) => [byRows ? write.row : write.column, write]))
  /// The write a cell of the whole range is a part of, and what it has for it.
  const writeAt = (down: number, right: number): { write: Write; value: number } | null => {
    const [row, column] = [top + down - startRow, left + right - startColumn]
    const write = byLine.get(byRows ? row : column)
    const value = write?.values[row - write.row]?.[column - write.column]
    return write === undefined || value === undefined ? null : { write, value }
  }
  const written = writeCells(
    { runtime, ...wide },
    { unitId: workbook!.getId(), subUnitId: sheet.getSheetId() },
    linesOf({ startRow: top, endRow: needRows - 1, startColumn: left, endColumn: needColumns - 1 }),
    (down, right) => {
      const at = writeAt(down, right)
      return at && cellOf(at.value)
    },
    (down, right) => {
      const at = writeAt(down, right)
      return at && seedStyleOf(at.write)
    },
  )
  if (written !== undefined) return null
  if (needRows > sheet.getMaxRows())
    sheet.insertRows(sheet.getMaxRows(), needRows - sheet.getMaxRows())
  if (needColumns > sheet.getMaxColumns()) {
    sheet.insertColumns(sheet.getMaxColumns(), needColumns - sheet.getMaxColumns())
  }
  for (const write of writes) {
    const s = seedStyleOf(write)
    const matrix = write.values.map((row) =>
      row.map((v) => ({ ...cellOf(v), ...(s ? { s } : {}) })),
    )
    sheet
      .getRange(
        startRow + write.row,
        startColumn + write.column,
        matrix.length,
        matrix[0]?.length ?? 1,
      )
      .setValues(matrix)
  }
  return null
}

export interface FillSeriesContext {
  readonly direction: FillSeriesDirection
  readonly date1904: boolean
}

/// Dialog defaults: Series in follows the selection shape (taller than wide
/// = Columns); the date system decides how calendar stop text is read.
export function fillSeriesContext(
  runtime: UniverRuntime | null,
  date1904: boolean,
): FillSeriesContext {
  const active = runtime?.univerAPI.getActiveWorkbook()?.getActiveRange()
  return {
    direction: active && active.getHeight() > active.getWidth() ? 'columns' : 'rows',
    date1904,
  }
}
