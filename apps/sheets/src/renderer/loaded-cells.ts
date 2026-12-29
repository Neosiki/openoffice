/**
 * Reads the cells of a workbook that is all in the grid.
 *
 * The file has none of the session's edits. The journal has them, but by the
 * cell they went to, and not what a sort or an inserted row did to the others,
 * nor the results that live-formulas.ts worked out since. Once every cell is
 * in the grid, the grid is what counts.
 */
import type { CellScalar } from '@genoffice/xlsx-gateway/domain/workbook.types'
import type { ICellData, Nullable } from '@univerjs/core'

import { plainCellValue } from './edit-journal'
import type { CellSpan } from './formula-runs'
import type { LazyWorkbookState, UniverWorksheet } from './univer-state'

export interface LoadedCell {
  readonly row: number
  readonly column: number
  readonly value: CellScalar
  readonly formula: string | undefined
}

/// Cells read between two breaks for input and painting.
const CELLS_A_SLICE = 100_000

/** What a cell shows, as the file would have it. */
export function loadedValue(cell: Nullable<ICellData>): CellScalar {
  if (!cell) return null
  const value = plainCellValue(cell.v, cell.t) as Nullable<CellScalar>
  if (value !== undefined && value !== null) return value
  const text = cell.p?.body?.dataStream
  return text === undefined ? null : text.replace(/\r\n$/, '').replaceAll('\r', '\n')
}

export interface LoadedSheet {
  at(row: number, column: number): LoadedCell
  /** The cells with something in them, row by row. */
  cells(range?: CellSpan): AsyncGenerator<LoadedCell>
  isHidden(row: number): boolean
}

/** The sheet's cells, or null while the grid does not have all of them. */
export function loadedSheet(
  state: LazyWorkbookState | null,
  worksheet: UniverWorksheet | null | undefined,
): LoadedSheet | null {
  const live = state?.live
  if (!live?.ready || !worksheet) return null
  const sheet = worksheet.getSheet()
  const sheetId = worksheet.getSheetId()
  const rows = sheet.getCellMatrix().getMatrix()
  const formulaOf = (cell: Nullable<ICellData>, row: number, column: number) =>
    cell?.f ??
    (cell?.si ? worksheet.getRange(row, column).getFormula() : undefined) ??
    live.textAt(sheetId, row, column)
  const at = (row: number, column: number): LoadedCell => {
    const cell = rows[row]?.[column]
    return { row, column, value: loadedValue(cell), formula: formulaOf(cell, row, column) }
  }
  return {
    at,
    async *cells(range) {
      const endRow = Math.min(range?.endRow ?? Infinity, sheet.getRowCount() - 1)
      const { startRow = 0, startColumn = 0, endColumn = Infinity } = range ?? {}
      let read = 0
      for (let row = startRow; row <= endRow; row += 1) {
        for (const key in rows[row]) {
          const column = Number(key)
          if (column < startColumn || column > endColumn) continue
          read += 1
          const cell = at(row, column)
          if (cell.value !== null || cell.formula !== undefined) yield cell
        }
        if (read < CELLS_A_SLICE) continue
        read = 0
        await new Promise((resolve) => setTimeout(resolve, 0))
      }
    },
    isHidden: (row) => !sheet.getRowVisible(row),
  }
}
