/** The cells of a table by its rows, and what becomes of them when rows come and go */
import type { Elem } from './xml-outline'

/** The rows a cell reaches over, the first and the last one counted */
export interface Reach {
  /** the cell of its first row, which has the text */
  origin: Elem
  first: number
  last: number
}

/** A cell as a row has it */
export interface GridCell {
  cell: Elem
  /** counted from 1 among the cells seen in the row, the ones reaching in from above included */
  column: number
  /** a cell beside or above lies over it: nobody sees what is in it */
  isCovered: boolean
  /** the same for all rows of a merged cell */
  reach: Reach
}

/** The rows of a table with their cells */
export interface Grid {
  table: Elem
  rows: { row: Elem; cells: GridCell[] }[]
}

/** A cell of a new row; without a text the merged cell of the rows around it goes on in it */
export interface NewCell {
  seen: GridCell
  text: string | null
}

/** The rows of a table after the change: old ones, and new ones made like an old one */
export type RowAfter =
  { row: Elem; was: number } | { like: Elem; was: number; cells: readonly NewCell[] }

export const isMerged = ({ first, last }: Reach) => last > first

/** Those of the rows after a change that a cell is to reach over: not the one after its last */
export const rowsOf = ({ first, last }: Reach, rows: readonly RowAfter[]) =>
  rows.filter((one) => one.was >= first && one.was <= last - ('like' in one ? 1 : 0))

/** The cells a row like this one has; those that are not covered take the texts in order */
export function newCells({ rows }: Grid, at: number, texts: readonly string[]): NewCell[] {
  let next = 0
  return rows[at]!.cells.map((seen) => ({
    seen,
    text: seen.reach.last > at ? null : (texts[next++] ?? ''),
  }))
}
