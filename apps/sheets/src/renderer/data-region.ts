/** The block of data around a cell, and whether its first row names the columns. */
import {
  CellValueType,
  type ICellData,
  type IRange,
  type Nullable,
  type Worksheet,
} from '@univerjs/core'

import { excelCellHasValue } from './filled-cell'

/**
 * Excel's current region: a range grown until the cells around it are empty,
 * those at its corners too. Rows go first, all the way: asking an empty column
 * again after every row of half a million would never end.
 */
export function growRegion(
  seed: IRange,
  hasValue: (row: number, column: number) => boolean,
  last: { readonly row: number; readonly column: number },
): IRange {
  let { startRow, endRow, startColumn, endColumn } = seed
  const rowHasValue = (row: number): boolean => {
    const right = Math.min(last.column, endColumn + 1)
    for (let column = Math.max(0, startColumn - 1); column <= right; column += 1) {
      if (hasValue(row, column)) return true
    }
    return false
  }
  const columnHasValue = (column: number): boolean => {
    const bottom = Math.min(last.row, endRow + 1)
    for (let row = Math.max(0, startRow - 1); row <= bottom; row += 1) {
      if (hasValue(row, column)) return true
    }
    return false
  }
  for (let grew = true; grew;) {
    grew = false
    while (startRow > 0 && rowHasValue(startRow - 1)) startRow -= 1
    while (endRow < last.row && rowHasValue(endRow + 1)) endRow += 1
    if (startColumn > 0 && columnHasValue(startColumn - 1)) {
      startColumn -= 1
      grew = true
    }
    if (endColumn < last.column && columnHasValue(endColumn + 1)) {
      endColumn += 1
      grew = true
    }
  }
  return { startRow, endRow, startColumn, endColumn }
}

/** The data a command on the selection is for: the region around a single cell, or what is selected. */
export function dataRange(sheet: Worksheet, selected: IRange): IRange {
  const { startRow, endRow, startColumn, endColumn } = selected
  if (startRow !== endRow || startColumn !== endColumn) return selected
  const cells = sheet.getCellMatrix()
  return growRegion(
    { startRow, endRow, startColumn, endColumn },
    (row, column) => excelCellHasValue(cells.getValue(row, column) ?? null),
    { row: sheet.getRowCount() - 1, column: sheet.getColumnCount() - 1 },
  )
}

const kindOf = (cell: Nullable<ICellData>): string | null => {
  if (!excelCellHasValue(cell ?? null)) return null
  if (cell?.p) return 'text'
  if (cell?.t === CellValueType.BOOLEAN || typeof cell?.v === 'boolean') return 'boolean'
  return typeof cell?.v === 'number' ? 'number' : 'text'
}

/** Excel's guess: the first row is a heading if some cell of it is of another
 * kind, or has another format, than the one below. */
export function hasTitleRow(
  sheet: Worksheet,
  { startRow, endRow, startColumn, endColumn }: IRange,
): boolean {
  if (endRow <= startRow) return false
  for (let column = startColumn; column <= endColumn; column += 1) {
    const [first, second] = [startRow, startRow + 1].map((row) => sheet.getCellRaw(row, column))
    const [kind, below] = [kindOf(first), kindOf(second)]
    if (kind && below && kind !== below) return true
    if (first?.s === second?.s) continue
    const [look, other] = [first, second].map((cell, at) =>
      JSON.stringify(sheet.getComposedCellStyleByCellData(startRow + at, column, cell ?? null)),
    )
    if (kind && below && look !== other) return true
  }
  return false
}
