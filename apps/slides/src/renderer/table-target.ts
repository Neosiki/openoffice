/**
 * What a table command acts on: the cells picked, the one typed in, or all of a selected table; and
 * the rows and columns those cover.
 */
import type { TableRenderNode } from '@genoffice/pptx-render'
import type { ActionCtx } from './action-context'
import type { CellCoord, CellNavDir, TableCellSelection } from './table-selection'

export type Axis = 'rows' | 'cols'
export type Span = readonly [first: number, last: number]
type Grid = Pick<TableRenderNode, 'cells' | 'gridX' | 'gridY'>

export interface TableTarget {
  table: TableRenderNode
  /** null when the table is selected as a whole */
  cells: CellCoord[] | null
  rows: Span
  cols: Span
}

type Picked = Pick<ActionCtx, 'slide' | 'selectedIds' | 'tableSelection' | 'editingCell'>

/** How many rows or columns the table has */
export const countOf = (table: Grid, axis: Axis): number =>
  (axis === 'rows' ? table.gridY : table.gridX).length - 1

const spanOf = (cell: TableRenderNode['cells'][number], axis: Axis): Span =>
  axis === 'rows'
    ? [cell.row, cell.row + (cell.rowSpan ?? 1) - 1]
    : [cell.col, cell.col + (cell.gridSpan ?? 1) - 1]

/** The rows or the columns the cells cover; all of them without any cell given. */
function coverOf(table: Grid, cells: readonly CellCoord[] | null, axis: Axis): Span {
  const spans = table.cells
    .filter((c) => cells?.some((at) => at.row === c.row && at.col === c.col))
    .map((c) => spanOf(c, axis))
  return spans.length
    ? [Math.min(...spans.map(([first]) => first)), Math.max(...spans.map(([, last]) => last))]
    : [0, countOf(table, axis) - 1]
}

export const targetIn = (table: TableRenderNode, cells: CellCoord[] | null): TableTarget => ({
  table,
  cells,
  rows: coverOf(table, cells, 'rows'),
  cols: coverOf(table, cells, 'cols'),
})

export function tableTarget({
  slide,
  selectedIds,
  tableSelection,
  editingCell,
}: Picked): TableTarget | null {
  const id = editingCell?.sourceId ?? (selectedIds.length === 1 ? selectedIds[0] : undefined)
  const table = slide?.nodes.find((n) => n.sourceId === id)
  if (table?.type !== 'table') return null
  if (editingCell) return targetIn(table, [{ row: editingCell.row, col: editingCell.col }])
  const picked = tableSelection?.sourceId === id ? tableSelection?.cells : null
  return targetIn(table, picked?.length ? picked : null)
}

/** The cells the target stands for, one by one */
export const cellsOf = ({ table, cells }: TableTarget): CellCoord[] =>
  cells ?? table.cells.map(({ row, col }) => ({ row, col }))

/**
 * Whether whole rows are picked, or whole columns: Backspace takes those out of the table. Neither
 * when it is every cell of the table, or none.
 */
export function wholeLines({ table, cells, rows, cols }: TableTarget): Axis | null {
  const all = (axis: Axis, [first, last]: Span) => last - first + 1 === countOf(table, axis)
  if (!cells || all('rows', rows) === all('cols', cols)) return null
  return all('cols', cols) ? 'rows' : 'cols'
}

/** The cells of these rows and columns as a selection; null when the table has none there. */
export function blockSelection(
  table: Grid & Pick<TableRenderNode, 'sourceId'>,
  { rows, cols }: Partial<Record<Axis, Span>>,
): TableCellSelection | null {
  const meets = (cell: TableRenderNode['cells'][number], axis: Axis, span?: Span) => {
    const [first, last] = spanOf(cell, axis)
    return !span || (first <= span[1] && last >= span[0])
  }
  const cells = table.cells
    .filter((c) => meets(c, 'rows', rows) && meets(c, 'cols', cols))
    .map(({ row, col }) => ({ row, col }))
    .sort((a, b) => a.row - b.row || a.col - b.col)
  if (!cells.length) return null
  return { sourceId: table.sourceId, anchor: cells[0]!, focus: cells[cells.length - 1]!, cells }
}

/**
 * Where an arrow takes the caret out of the cells picked: beside them, on the first of their rows or
 * columns. After the end of a row that is the next row, after the end of the table its last cell.
 */
export function cellBeside(
  { table, rows: [top, bottom], cols: [first, last] }: TableTarget,
  dir: CellNavDir,
): CellCoord {
  const has = ([from, to]: Span, line: number) => from <= line && line <= to
  const at = (row: number, col: number) =>
    table.cells.find((c) => has(spanOf(c, 'rows'), row) && has(spanOf(c, 'cols'), col))
  // the arrows go by what is seen, and a table from right to left is seen in the mirror
  const onwards = table.rtl ? 'left' : 'right'
  const cell =
    dir === 'up'
      ? at(top - 1, first)
      : dir === 'down'
        ? (at(bottom + 1, first) ?? at(bottom, last))
        : dir === onwards
          ? (at(top, last + 1) ?? at(bottom + 1, 0) ?? at(bottom, last))
          : undefined
  const { row, col } = cell ?? at(top, first) ?? table.cells[0]!
  return { row, col }
}

/** How high the rows covered are, or how wide the columns (px); null when they differ. */
export function sizeOf({ table, rows, cols }: TableTarget, axis: Axis): number | null {
  const grid = axis === 'rows' ? table.gridY : table.gridX
  const [first, last] = axis === 'rows' ? rows : cols
  const sizes = Array.from(
    { length: last - first + 1 },
    (_, i) => grid[first + i + 1]! - grid[first + i]!,
  )
  return sizes.every((size) => Math.abs(size - sizes[0]!) < 0.5) ? (sizes[0] ?? null) : null
}
