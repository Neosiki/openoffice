import { growRegion } from './data-region'
import type { UniverWorksheet } from './univer-state'

export interface TableRegion {
  readonly startRow: number
  readonly startColumn: number
  readonly endRow: number
  readonly endColumn: number
}

function cellHasValue(worksheet: UniverWorksheet, row: number, column: number): boolean {
  try {
    const cell = worksheet.getRange(row, column, 1, 1)
    // getValue returns the raw value (null for empty); getDisplayValue covers formatted empties
    const raw = (cell as unknown as { getValue?: () => unknown }).getValue?.()
    if (raw !== null && raw !== undefined && raw !== '') {
      if (typeof raw === 'object') {
        const v = (raw as { v?: unknown }).v
        if (v !== undefined) return v !== null && v !== ''
      } else {
        return true
      }
    }
    const display = (
      cell as unknown as { getDisplayValue?: () => string | null }
    ).getDisplayValue?.()
    return display !== null && display !== undefined && display !== ''
  } catch {
    return false
  }
}

/**
 * Infer the continuous data region (Excel CurrentRegion) around the anchor
 * cell. Expands outward while any cell on the adjacent edge has a value,
 * bounded by the sheet's used extent. Returns null when the anchor itself
 * is empty or the region would be a single cell.
 */
export function inferContinuousRegion(
  worksheet: UniverWorksheet,
  anchorRow: number,
  anchorColumn: number,
): TableRegion | null {
  const region = expandContiguousRegion(
    (row, column) => cellHasValue(worksheet, row, column),
    { row: anchorRow, column: anchorColumn },
    { row: worksheet.getLastRow(), column: worksheet.getLastColumn() },
  )
  // Need at least header plus one data row
  if (!region || region.endRow <= region.startRow) return null
  return region
}

/// CurrentRegion over a value predicate; null when the anchor is empty.
export function expandContiguousRegion(
  hasValue: (row: number, column: number) => boolean,
  anchor: { row: number; column: number },
  last: { row: number; column: number },
): TableRegion | null {
  if (!hasValue(anchor.row, anchor.column)) return null
  const { row, column } = anchor
  return growRegion(
    { startRow: row, endRow: row, startColumn: column, endColumn: column },
    hasValue,
    { row: Math.max(row, last.row), column: Math.max(column, last.column) },
  )
}
