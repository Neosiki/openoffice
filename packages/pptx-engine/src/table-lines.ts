import type { TableLines } from './table-style'
import type { Stroke } from './types'

/** What a cell says of the lines on its sides (a:lnL and the like): null = none, left out = nothing */
export type OwnLines = Partial<Record<'l' | 'r' | 't' | 'b', Stroke | null>>

/** A cell with the rows and columns it covers. */
export interface LinedCell {
  row: number
  col: number
  rows: number
  cols: number
  own: OwnLines
}

/**
 * The lines a table is drawn with, as PowerPoint for Windows settles them (measured there).
 *
 * A line between two cells is the upper one's bottom or the left one's right. What the other cell
 * says of its top or its left does not count, not even where the owner says nothing: the line of
 * the table style is drawn then. A merged cell has the word along the first of the rows or columns
 * it covers; along the rest it is the cell across, unless that one is a merged cell there as well.
 * Around the table there is only one cell to ask, and what it says holds for its whole side.
 */
export function tableLines(
  cells: readonly LinedCell[],
  style: TableLines | undefined,
  nRows: number,
  nCols: number,
): TableLines {
  const at = Array.from({ length: nRows }, () => Array<LinedCell | undefined>(nCols))
  for (const cell of cells)
    for (let r = cell.row; r < Math.min(cell.row + cell.rows, nRows); r++)
      for (let c = cell.col; c < Math.min(cell.col + cell.cols, nCols); c++) at[r]![c] = cell

  const settle = (own: Stroke | null | undefined, drawn: Stroke | undefined) =>
    own === undefined ? drawn : (own ?? undefined)

  const h = Array.from({ length: nRows + 1 }, (_row, i) =>
    Array.from({ length: nCols }, (_col, c) => {
      const up = at[i - 1]?.[c]
      const down = at[i]?.[c]
      if (up && up === down) return undefined
      const upper = up && (!down || c === up.col || c !== down.col)
      return settle(upper ? up.own.b : down?.own.t, style?.h[i]?.[c])
    }),
  )
  const v = Array.from({ length: nRows }, (_row, r) =>
    Array.from({ length: nCols + 1 }, (_col, i) => {
      const left = at[r]![i - 1]
      const right = at[r]![i]
      if (left && left === right) return undefined
      const first = left && (!right || r === left.row || r !== right.row)
      return settle(first ? left.own.r : right?.own.l, style?.v[r]?.[i])
    }),
  )
  return { h, v }
}
