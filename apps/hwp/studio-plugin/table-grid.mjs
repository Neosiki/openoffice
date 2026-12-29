/**
 * A table's cells on its grid: the cell over a place, the rows and columns a cell or a cell block
 * takes, and where the keys go from cell to cell.
 *
 * The block and the keys are as Hancom Hangul 2024 has them, read from Hangul itself (2026-12-26):
 * its keys pressed in tables with cells merged across and downwards, and every block filled with a
 * colour to see which cells it was (docs/plans/hwp-hancom-table-gap.md).
 *
 * Pure functions over the cells ({ row, col, rowSpan, colSpan }); a place is { row, col }.
 */

const startOf = (cell, axis) => (axis === 'row' ? cell.row : cell.col)
const spanOf = (cell, axis) => Math.max(1, (axis === 'row' ? cell.rowSpan : cell.colSpan) || 1)

/** The rows (axis 'row') or columns ('col') a cell takes, first and last. */
export const cellLines = (cell, axis) => {
  const start = startOf(cell, axis)
  return [start, start + spanOf(cell, axis) - 1]
}

/** The cell lying over a row and a column, or undefined. */
export const cellAt = (cells, row, col) =>
  cells.find((cell) => {
    const [top, bottom] = cellLines(cell, 'row')
    const [left, right] = cellLines(cell, 'col')
    return row >= top && row <= bottom && col >= left && col <= right
  })

/** The last row or column of the table. */
export const lastLine = (cells, axis) =>
  cells.reduce((last, cell) => Math.max(last, cellLines(cell, axis)[1]), 0)

/** The rows and columns a list of cells covers. */
export const rangeOf = (cells) => ({
  startRow: Math.min(...cells.map((cell) => cell.row)),
  startCol: Math.min(...cells.map((cell) => cell.col)),
  endRow: Math.max(...cells.map((cell) => cellLines(cell, 'row')[1])),
  endCol: Math.max(...cells.map((cell) => cellLines(cell, 'col')[1])),
})

/**
 * The rows and columns of the block between two places: what the cells there cover together. A
 * cell merged past them in the middle does not widen the block.
 */
export const blockRange = (cells, anchor, focus) =>
  rangeOf(
    [anchor, focus].map(
      (place) => cellAt(cells, place.row, place.col) ?? { ...place, rowSpan: 1, colSpan: 1 },
    ),
  )

/** Whether a block over those rows and columns holds the cell: it does when the cell starts there. */
export const holdsCell = (range, cell) =>
  cell.row >= range.startRow &&
  cell.row <= range.endRow &&
  cell.col >= range.startCol &&
  cell.col <= range.endCol

/** Whether the block's cells make a rectangle: no cell is merged across its edge. */
export const isRectangle = (cells, range) =>
  cells.every((cell) => {
    const [top, bottom] = cellLines(cell, 'row')
    const [left, right] = cellLines(cell, 'col')
    const apart =
      top > range.endRow || bottom < range.startRow || left > range.endCol || right < range.startCol
    return apart || (holdsCell(range, cell) && bottom <= range.endRow && right <= range.endCol)
  })

/**
 * Whether cells can be made equally tall (axis 'row') or wide ('col') down (along) every line of
 * their block: a cell merged across several lines has to come out at the same place in each. With
 * four cells in one column and five in the next, one merged over both would not.
 */
export function sharesEvenly(cells, axis) {
  const cross = axis === 'row' ? 'col' : 'row'
  const along = new Map()
  for (const cell of cells) {
    const [first, last] = cellLines(cell, cross)
    for (let line = first; line <= last; line += 1) {
      if (!along.has(line)) along.set(line, [])
      along.get(line).push(cell)
    }
  }
  const places = new Map()
  for (const line of along.values()) {
    line.sort((a, b) => startOf(a, axis) - startOf(b, axis))
    for (const [i, cell] of line.entries()) {
      const place = [i / line.length, 1 / line.length]
      const known = places.get(cell)
      if (known && (known[0] !== place[0] || known[1] !== place[1])) return false
      places.set(cell, place)
    }
  }
  return true
}

/**
 * The place one step away from `place`, or null where the table ends. The step goes over the grid
 * and not over the cells in their order: the row walked along (or the column climbed) is kept
 * through a merged cell, so from A3 to the right through B2:C3 comes D3, and from C1 down through
 * it comes C4. `next` and `prev` go on into the row below and above; `home`, `end`, `top` and
 * `bottom` go to the ends of the row and the column the cell itself starts in.
 */
export function stepFrom(cells, place, step) {
  const cell = cellAt(cells, place.row, place.col)
  if (!cell) return null
  const lastRow = lastLine(cells, 'row')
  const lastCol = lastLine(cells, 'col')
  const [top, bottom] = cellLines(cell, 'row')
  const [left, right] = cellLines(cell, 'col')
  switch (step) {
    case 'next':
      if (right < lastCol) return { row: place.row, col: right + 1 }
      return place.row < lastRow ? { row: place.row + 1, col: 0 } : null
    case 'prev':
      if (left > 0) return { row: place.row, col: left - 1 }
      return place.row > 0 ? { row: place.row - 1, col: lastCol } : null
    case 'up':
      return top > 0 ? { row: top - 1, col: place.col } : null
    case 'down':
      return bottom < lastRow ? { row: bottom + 1, col: place.col } : null
    case 'home':
      return { row: top, col: 0 }
    case 'end':
      return { row: top, col: lastCol }
    case 'top':
      return { row: 0, col: left }
    case 'bottom':
      return { row: lastRow, col: left }
    default:
      return null
  }
}

/**
 * The two ends of the block over the whole column (axis 'col', F7) or row ('row', F8) of a place:
 * to its first cell, and from that one to the last. So a merged first cell takes the block with it.
 */
export function bandEnds(cells, place, axis) {
  const [toFirst, toLast] = axis === 'col' ? ['top', 'bottom'] : ['home', 'end']
  const first = stepFrom(cells, place, toFirst)
  const cell = first && cellAt(cells, first.row, first.col)
  if (!cell) return null
  const anchor = { row: cell.row, col: cell.col }
  return { anchor, focus: stepFrom(cells, anchor, toLast) }
}
