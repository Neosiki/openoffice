/**
 * Column widths and cell places for the table commands (table-commands.mjs, table-structure.mjs),
 * in a table that may hold merged cells. The engine stores a size per cell (`resizeTableCells`
 * changes each cell's own width), so a change is planned per grid column and every cell takes the
 * sum over the columns it spans. A merged cell across a moved boundary then takes +step and -step,
 * and stays as it is, which is what Hancom Hangul 2024 writes for the same keys (2026-10-31).
 *
 * Widths draw as stored. Heights do not: a row draws as tall as its text when that is taller, so
 * rows are planned from what they draw at (table-structure.mjs planRows).
 *
 * Pure functions; the commands read the cells and write the updates.
 */
import { holdsCell } from './table-grid.mjs'

/** The engine's least cell width or height (HWPUNIT); it raises anything below it. */
export const MIN_CELL_SIZE = 200

/**
 * What Hangul keeps of a cell's width between its left and right margins (HWPUNIT, 1 mm): its
 * size keys stop a column there, whatever the margins (Hancom Hangul 2024, 2026-12-19: margins of
 * 0, 500, 1020 and 1900 stop at 283, 783, 1303 and 2183). Rows need no such number: a row draws
 * no lower than its text.
 */
export const LEAST_CELL_ROOM = 283

/** The least width of a cell with these left and right margins. */
export const leastCellWidth = (left, right) =>
  Math.max(MIN_CELL_SIZE, Math.max(0, left) + Math.max(0, right) + LEAST_CELL_ROOM)

/** The least width a cell may shrink to; `leastWidth` is on the cells read from a document. */
const leastWidthOf = (cell) => Math.max(MIN_CELL_SIZE, cell.leastWidth ?? 0)

/** HWPUNIT per CSS pixel at 100%, the unit of the engine's cell boxes. */
export const HWPUNIT_PER_PX = 7200 / 96

const spanOf = (cell, axis) => (axis === 'col' ? cell.colSpan : cell.rowSpan)
const startOf = (cell, axis) => (axis === 'col' ? cell.col : cell.row)

/**
 * The width of each column of a table, from its cells ({ cellIdx, row, col, rowSpan, colSpan,
 * width, height, and drawnHeight in HWPUNIT when known }): read from the cells that lie in that
 * one column alone, with the widths of staggered columns, which have none, derived from the solved
 * column lines when every line can be told.
 */
export function gridOf(cells) {
  const colCount = Math.max(0, ...cells.map((c) => c.col + c.colSpan))
  const colWidth = Array(colCount).fill(undefined)
  for (const cell of cells) {
    if (cell.colSpan === 1) colWidth[cell.col] = Math.max(colWidth[cell.col] ?? 0, cell.width)
  }
  if (colWidth.some((w) => w === undefined)) {
    const lines = axisLines(cells, 'col')
    if (lines) {
      for (let c = 0; c < colCount; c += 1) {
        if (colWidth[c] === undefined && lines[c + 1] > lines[c]) {
          colWidth[c] = lines[c + 1] - lines[c]
        }
      }
    }
  }
  return { colCount, colWidth }
}

/**
 * The cell updates for per-column (axis 'col') or per-row ('row') changes: `deltas[i]` is the
 * change of column/row i (undefined or 0 leaves it). Each cell takes the sum over what it spans.
 */
export function spanUpdates(cells, axis, deltas) {
  const updates = []
  for (const cell of cells) {
    let change = 0
    for (let i = startOf(cell, axis); i < startOf(cell, axis) + spanOf(cell, axis); i += 1) {
      change += deltas[i] ?? 0
    }
    if (change === 0) continue
    updates.push(
      axis === 'col'
        ? { cellIdx: cell.cellIdx, widthDelta: change }
        : { cellIdx: cell.cellIdx, heightDelta: change },
    )
  }
  return updates
}

/**
 * The updates for a change of each column (`deltas`), made safe: no cell shrinks below its least
 * width (one already below it stays as it is; one the engine would raise to MIN_CELL_SIZE breaks
 * the sums of the cells beside it), and a staggered column without a cell of its own does not
 * shrink to nothing (resizeTableCells keeps the columns' order). The whole change is scaled back
 * until every cell and column stays valid; none when nothing can move.
 */
function safeUpdates(cells, grid, deltas) {
  let scale = 1
  const limit = (size, least, change) => {
    if (change < 0) scale = Math.min(scale, Math.max(0, size - least) / -change)
  }
  for (const cell of cells) {
    const own = deltas.slice(cell.col, cell.col + cell.colSpan)
    limit(
      cell.width,
      leastWidthOf(cell),
      own.reduce((sum, delta) => sum + (delta ?? 0), 0),
    )
  }
  grid.colWidth.forEach((width, col) => {
    const alone = cells.some((cell) => cell.col === col && cell.colSpan === 1)
    if (!alone) limit(width ?? 0, 1, deltas[col] ?? 0)
  })
  if (scale <= 0) return []
  const safe = scale < 1 ? deltas.map((delta) => Math.trunc((delta ?? 0) * scale)) : deltas
  return spanUpdates(cells, 'col', safe)
}

/**
 * Hangul's Ctrl+arrow and Ctrl+drag: columns, which need not lie together, get wider or narrower
 * (`changes`, column → HWPUNIT) and the table with them.
 */
export function changeColumns(cells, changes) {
  const grid = gridOf(cells)
  const deltas = grid.colWidth.map((width, col) =>
    width === undefined ? undefined : changes.get(col),
  )
  return safeUpdates(cells, grid, deltas)
}

/** `total` shared out over lines by their sizes: line → its share, whole and adding up. */
export function shareBySize(lines, sizeOf, total) {
  const sum = lines.reduce((all, line) => all + sizeOf(line), 0)
  const shares = new Map()
  let taken = 0
  let given = 0
  for (const line of lines) {
    taken += sizeOf(line)
    const upTo = Math.round((total * taken) / sum)
    shares.set(line, upTo - given)
    given = upTo
  }
  return shares
}

/**
 * Hangul's Alt+arrow: the line after column `last` moves by the step, that column taking the change
 * and the one after it the opposite, so the table keeps its size. A merged cell across the line
 * stays as it is. Nothing at the table's edge.
 */
export function moveColumnLine(cells, last, step) {
  const grid = gridOf(cells)
  if (grid.colWidth[last] === undefined || grid.colWidth[last + 1] === undefined) return []
  const deltas = Array(grid.colCount).fill(undefined)
  deltas[last] = step
  deltas[last + 1] = -step
  return safeUpdates(cells, grid, deltas)
}

/** Solved grid line coordinates along an axis (HWPUNIT from the table's edge), or null. */
function axisLines(cells, axis) {
  const start = (c) => (axis === 'col' ? c.col : c.row)
  const span = (c) => (axis === 'col' ? c.colSpan : c.rowSpan)
  const size = (c) => (axis === 'col' ? c.width : (c.drawnHeight ?? c.height))
  const count = Math.max(0, ...cells.map((c) => start(c) + span(c)))
  const lines = Array(count + 1).fill(undefined)
  lines[0] = 0
  const ordered = [...cells].sort((a, b) => span(a) - span(b) || start(a) - start(b))
  for (let grown = true; grown;) {
    grown = false
    for (const cell of ordered) {
      const s = start(cell)
      const e = s + span(cell)
      if (lines[s] !== undefined && lines[e] === undefined) {
        lines[e] = lines[s] + size(cell)
        grown = true
      } else if (lines[s] === undefined && lines[e] !== undefined) {
        lines[s] = lines[e] - size(cell)
        grown = true
      }
    }
  }
  if (lines.some((line) => line === undefined)) return null
  return lines
}

/**
 * Each cell's start and end along an axis (HWPUNIT from the table's edge), from the cells' sizes:
 * every grid line is the end of a cell that starts on the line before it. For heights the size is
 * the drawn height (`drawnHeight`, falling back to the stored one). Null when a line cannot be told.
 */
export function cellExtents(cells, axis) {
  const lines = axisLines(cells, axis)
  if (!lines) return null
  return cells.map((c) => [lines[startOf(c, axis)], lines[startOf(c, axis) + spanOf(c, axis)]])
}

/**
 * Hangul's W (셀 너비를 같게), as Hancom Hangul 2024 writes it (2026-10-31): the cells that lie in
 * each row come out equally wide across the row. Where rows hold different numbers of cells the
 * lines no longer meet and the grid splits, as in Hangul (a 3×3 table whose top row merges A and B
 * gets four columns). A cell spanning several rows takes its place from the first of them; the
 * cells of a later row share what is left around it.
 *
 * With `range` (a block's { startRow, startCol, endRow, endCol }) only the cells inside it are
 * sized, as Hangul's help has it ("셀 블록으로 설정한 셀들의 너비가 같아집니다"): the same rule
 * within the block, which keeps its outer edges, and every other cell stays where it is.
 *
 * The new starts and ends of the cells sized ([{ cellIdx, start, end }]), [] when nothing changes,
 * null when the cells cannot be placed.
 */
export function equalColumns(cells, range = null) {
  const extents = cellExtents(cells, 'col')
  if (!extents) return null
  const sized = cells.map((cell, i) => i).filter((i) => !range || holdsCell(range, cells[i]))
  if (sized.length === 0) return []
  const next = sharePlaces(
    sized.map((i) => cells[i]),
    sized.map((i) => extents[i]),
    'col',
    {
      firstLine: Math.min(...sized.map((i) => cells[i].row)),
      lineEnd: Math.max(...sized.map((i) => cells[i].row + cells[i].rowSpan)),
      origin: Math.min(...sized.map((i) => extents[i][0])),
      total: Math.max(...sized.map((i) => extents[i][1])),
    },
  )
  const moved = next.some((place, k) =>
    place.some((line, n) => Math.abs(line - extents[sized[k]][n]) >= HWPUNIT_PER_PX / 2),
  )
  if (!moved) return []
  return sized.map((i, k) => ({ cellIdx: cells[i].cellIdx, start: next[k][0], end: next[k][1] }))
}

/**
 * The cells of a block (`extents`, their places now, give the order) shared out equally between
 * `origin` and `total`, line by line across the axis (`firstLine` up to `lineEnd`). A cell placed
 * by an earlier line keeps that place, and the others of the line share the room around it. Each
 * cell's new [start, end].
 */
export function sharePlaces(cells, extents, axis, { firstLine, lineEnd, origin, total }) {
  const crossStart = (c) => (axis === 'col' ? c.row : c.col)
  const crossSpan = (c) => (axis === 'col' ? c.rowSpan : c.colSpan)
  const placed = new Map()
  for (let line = firstLine; line < lineEnd; line += 1) {
    const members = cells
      .map((cell, i) => ({ cell, i, start: extents[i][0] }))
      .filter(({ cell }) => line >= crossStart(cell) && line < crossStart(cell) + crossSpan(cell))
      .sort((a, b) => a.start - b.start)
    // runs of cells not yet placed, each sharing the room between the placed cells around it
    let from = origin
    let run = []
    const share = (to) => {
      const room = to - from
      run.forEach(({ i }, k) => {
        const start = from + Math.round((room * k) / run.length)
        const end = from + Math.round((room * (k + 1)) / run.length)
        placed.set(i, [start, end])
      })
      run = []
    }
    for (const member of members) {
      const fixed = placed.get(member.i)
      if (!fixed) {
        run.push(member)
        continue
      }
      share(fixed[0])
      from = fixed[1]
    }
    share(total)
  }
  // sharing rounds each run on its own, so one boundary can come out a unit apart in two lines;
  // boundaries closer than half a pixel are the same line. Only the block's cells are looked at:
  // one outside it keeps what it stores, even where its edge lies a little off the block's lines
  const raw = cells.map((_, i) => placed.get(i) ?? extents[i])
  const snapped = new Map()
  let line
  for (const value of [...new Set(raw.flat())].sort((a, b) => a - b)) {
    if (line === undefined || value - line >= HWPUNIT_PER_PX / 2) line = value
    snapped.set(value, line)
  }
  return raw.map(([start, end]) => [snapped.get(start), snapped.get(end)])
}

const cellContaining = (cells, point) => {
  if (!point) return -1
  return cells.findIndex(
    (c) =>
      point.row >= c.row &&
      point.row < c.row + c.rowSpan &&
      point.col >= c.col &&
      point.col < c.col + c.colSpan,
  )
}

/**
 * Hangul's Shift+arrow on a cell block (single cell or multi-cell), measured on Hancom Hangul
 * 2024: the moving boundary is the right (axis 'col') or bottom (axis 'row') edge of the block's
 * focus cell (falling back to the block's end cell). Every cell in the block whose edge lies on
 * that boundary moves by `step`, and every adjacent neighbour on the far side of that boundary
 * moves oppositely, keeping the table's outer size fixed while splitting or re-aligning the grid.
 *
 * Returns every cell's start and end ([{ cellIdx, start, end }]) for setTableCellExtents, or null
 * where Hangul refuses: the table's outer edge (nothing beyond to give way), a neighbour reaching
 * past the moving cells' cross-axis span, or a moved cell with no room left to shrink. The edge
 * stops where a shrinking cell reaches the least size `leastOf` has for it: its least width, or
 * the height of its text.
 */
export function moveBlockEdge(cells, axis, range, step, focus = null, leastOf = undefined) {
  const extents = cellExtents(cells, axis)
  if (!extents || !range) return null
  let focusIdx = cellContaining(cells, focus)
  if (focusIdx < 0) focusIdx = cellContaining(cells, { row: range.endRow, col: range.endCol })
  if (focusIdx < 0) focusIdx = cellContaining(cells, { row: range.startRow, col: range.startCol })
  if (focusIdx < 0) return null

  const edge = extents[focusIdx][1]
  const crossStart = (c) => (axis === 'col' ? c.row : c.col)
  const crossEnd = (c) => crossStart(c) + (axis === 'col' ? c.rowSpan : c.colSpan)
  const inside = (c) => holdsCell(range, c)

  const before = []
  const coveredByBefore = new Set()
  for (let i = 0; i < cells.length; i += 1) {
    if (!inside(cells[i])) continue
    if (Math.abs(extents[i][1] - edge) >= HWPUNIT_PER_PX / 2) continue
    before.push(i)
    for (let k = crossStart(cells[i]); k < crossEnd(cells[i]); k += 1) coveredByBefore.add(k)
  }
  if (before.length === 0) return null

  const after = []
  const coveredByAfter = new Set()
  for (let j = 0; j < cells.length; j += 1) {
    if (Math.abs(extents[j][0] - edge) >= HWPUNIT_PER_PX / 2) continue
    const s = crossStart(cells[j])
    const e = crossEnd(cells[j])
    let overlaps = false
    let fitsInside = true
    for (let k = s; k < e; k += 1) {
      if (coveredByBefore.has(k)) overlaps = true
      else fitsInside = false
    }
    if (!overlaps) continue
    if (!fitsInside) return null
    after.push(j)
    for (let k = s; k < e; k += 1) coveredByAfter.add(k)
  }
  if (after.length === 0) return null
  for (const k of coveredByBefore) {
    if (!coveredByAfter.has(k)) return null
  }

  let newEdge = edge + step
  for (const [s, e] of extents) {
    for (const line of [s, e]) {
      if (Math.abs(line - edge) < HWPUNIT_PER_PX / 2) continue
      if (Math.abs(line - newEdge) < HWPUNIT_PER_PX / 2) {
        newEdge = line
        break
      }
    }
  }
  const leastSize = leastOf ?? (axis === 'col' ? leastWidthOf : () => MIN_CELL_SIZE)
  for (const i of step < 0 ? before : after) {
    const [s, e] = extents[i]
    const least = Math.max(MIN_CELL_SIZE, leastSize(cells[i]))
    newEdge =
      step < 0
        ? Math.max(newEdge, Math.min(edge, s + least))
        : Math.min(newEdge, Math.max(edge, e - least))
  }
  if (Math.abs(newEdge - edge) < HWPUNIT_PER_PX / 2) return null

  const next = extents.map(([s, e]) => [s, e])
  for (const i of before) next[i][1] = newEdge
  for (const j of after) next[j][0] = newEdge
  for (const i of before) {
    if (next[i][1] - next[i][0] < MIN_CELL_SIZE) return null
  }
  for (const j of after) {
    if (next[j][1] - next[j][0] < MIN_CELL_SIZE) return null
  }
  return cells.map((c, i) => ({ cellIdx: c.cellIdx, start: next[i][0], end: next[i][1] }))
}

/**
 * How far a dragged line may go (`{ min, max }`, page px): no further than where a cell it narrows
 * reaches its least size. `boxes` are the drawn cells the line touches ({ x, w } along the drag),
 * `leastPx` the least size of one; a cell already below it does not narrow more. Narrows `bounds`.
 */
export function lineDragBounds(boxes, pos, leastPx, bounds) {
  let { min, max } = bounds
  for (const box of boxes) {
    const least = leastPx(box)
    if (!Number.isFinite(least)) continue
    const right = box.x + box.w
    if (Math.abs(right - pos) <= 1) min = Math.max(min, Math.min(pos, box.x + least))
    else if (Math.abs(box.x - pos) <= 1) max = Math.min(max, Math.max(pos, right - least))
  }
  return { min, max }
}
