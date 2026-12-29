/** The cells a chart is made of. */
import { formatAddress } from '@genoffice/xlsx-gateway/domain/cell-address'
import type { CellBounds } from '@genoffice/xlsx-gateway/domain/chart-visual'

import type { ChartGridValue, StreamedChartGrid } from './chart-sync-pending'
import { dataRange } from './data-region'
import { excelCellHasValue } from './filled-cell'
import { gridHasWorkbook, lazySheetScreenExtent } from './univer-state'
import type { LazyWorkbookState, UniverWorksheet } from './univer-state'

/// Rows read from the file at a time; a chart of half a million takes eleven.
export const CHART_ROWS_A_READ = 50_000

/**
 * What Excel charts of a selection: of whole columns or rows the part with data
 * in it, of a single cell the block around it, and anything else as it is.
 */
export function chartedArea(
  state: LazyWorkbookState | null,
  worksheet: UniverWorksheet,
  selected: CellBounds,
): CellBounds {
  const sheet = worksheet.getSheet()
  const isLoaded = !state || gridHasWorkbook(state)
  const isCell =
    selected.startRow === selected.endRow && selected.startColumn === selected.endColumn
  if (isCell) return isLoaded ? dataRange(sheet, { ...selected }) : selected

  const cells = sheet.getCellMatrix()
  const hasValue = (row: number, column: number): boolean =>
    excelCellHasValue(cells.getValue(row, column) ?? null)
  // What the grid does not have yet, the file has.
  const file = state && !isLoaded ? lazySheetScreenExtent(state, worksheet.getSheetId()) : null
  let { endRow, endColumn } = selected
  if (selected.startRow === 0 && endRow >= sheet.getRowCount() - 1) {
    const least = Math.max(0, (file?.rows ?? 1) - 1)
    const rowHasValue = (row: number): boolean => {
      for (let column = selected.startColumn; column <= selected.endColumn; column += 1) {
        if (hasValue(row, column)) return true
      }
      return false
    }
    endRow = sheet.getRowCount() - 1
    while (endRow > least && !rowHasValue(endRow)) endRow -= 1
  }
  if (selected.startColumn === 0 && endColumn >= sheet.getColumnCount() - 1) {
    const least = Math.max(0, (file?.columns ?? 1) - 1)
    const columnHasValue = (column: number): boolean => {
      for (let row = selected.startRow; row <= endRow; row += 1) {
        if (hasValue(row, column)) return true
      }
      return false
    }
    endColumn = sheet.getColumnCount() - 1
    while (endColumn > least && !columnHasValue(endColumn)) endColumn -= 1
  }
  return { ...selected, endRow, endColumn }
}

/** The same as text: "B2:C541910". */
export function areaRef({ startRow, startColumn, endRow, endColumn }: CellBounds): string {
  return `${formatAddress(startRow, startColumn)}:${formatAddress(endRow, endColumn)}`
}

/**
 * Values straight from the grid. The view may show others: a number format or
 * the formula view puts text ("12.5%", "=B5*C5") where the chart needs numbers.
 */
export function chartGridOf(worksheet: UniverWorksheet, bounds: CellBounds): StreamedChartGrid {
  const rows = worksheet.getSheet().getCellMatrix().getMatrix()
  const values: ChartGridValue[][] = []
  let pendingFormula = false
  for (let row = bounds.startRow; row <= bounds.endRow; row += 1) {
    const cells = rows[row]
    const line: ChartGridValue[] = []
    for (let column = bounds.startColumn; column <= bounds.endColumn; column += 1) {
      const cell = cells?.[column]
      line.push(cell?.p?.body?.dataStream.replace(/\r\n$/, '') ?? cell?.v ?? null)
      if (cell && cell.v == null && (cell.f != null || cell.si != null)) pendingFormula = true
    }
    values.push(line)
  }
  return { values, pendingFormula }
}

/** Whether two vectors hold the same, without writing half a million values out. */
export function isSameVector<T>(one: readonly T[], other: readonly T[]): boolean {
  return one.length === other.length && one.every((value, at) => Object.is(value, other[at]))
}
