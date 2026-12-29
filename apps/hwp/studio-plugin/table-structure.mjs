/**
 * Rows and columns put into a table and taken out of it, cells split and merged, and a table cut
 * in two, the way Hancom Hangul 2024 does them. The engine moves the cells; what it leaves out is
 * what a reader sees:
 *
 * - the lines. A new row copies the row beside it, so one put below the last row left the table's
 *   thick outer line in the middle of the table, and deleting the last row took that line away;
 * - the merges. A column put beside a cell merged downwards came out as loose cells, one put to
 *   the right of a cell merged across went through it, and deleting at a merged cell took only its
 *   first row or column;
 * - the heights of a split cell, which the engine always cuts into equal parts.
 *
 * The rules were read from Hangul itself: about 1,400 edits on the tables of eleven real documents
 * (application forms, statistics, minutes, calendars) and on tables with known sizes, the same
 * edits in both editors, both results read back by Hangul (docs/plans/hwp-hancom-table-gap.md).
 *
 * The plans are pure functions over the table's cells; the commands read the table and write
 * inside one edit operation (one undo step). A table inside a cell or a text box comes with the
 * services that reach it (nestedTableCommand in hancom-keys.mjs), so the calls here are the body
 * table's.
 */
import { cellAt, cellLines, holdsCell, isRectangle, lastLine } from './table-grid.mjs'
import {
  drawnHeights,
  pathToCell,
  readCells,
  tableCells,
  tablePropsAt,
  textHeight,
} from './table-read.mjs'
import {
  HWPUNIT_PER_PX,
  MIN_CELL_SIZE,
  cellExtents,
  equalColumns,
  sharePlaces,
} from './table-sizes.mjs'

/** The number of rows (axis 'row') or columns ('col') a cell takes. */
const spanOf = (cell, axis) => Math.max(1, (axis === 'row' ? cell.rowSpan : cell.colSpan) || 1)
const startOf = (cell, axis) => (axis === 'row' ? cell.row : cell.col)
const endOf = (cell, axis) => startOf(cell, axis) + spanOf(cell, axis) - 1
const across = (axis) => (axis === 'row' ? 'col' : 'row')

const lineCount = (cells, axis) => (cells.length > 0 ? lastLine(cells, axis) + 1 : 0)

/** The cells along one row (axis 'row') or column, each once, from its start. */
function cellsAlong(cells, axis, line) {
  const cross = across(axis)
  return cells
    .filter((cell) => line >= startOf(cell, axis) && line <= endOf(cell, axis))
    .sort((a, b) => startOf(a, cross) - startOf(b, cross))
}

/** The side of a cell a row or column meets its neighbour with. */
const LOW = { row: 'borderTop', col: 'borderLeft' }
const HIGH = { row: 'borderBottom', col: 'borderRight' }

/**
 * A row (axis 'row') or column put beside line `line`, on its `before` side or after it.
 *
 * `cells` are the new line's cells: from/to on the other axis (a cell merged that way beside it is
 * merged the same way here), the cell it copies, and `like`, the side of that cell whose line is
 * drawn between the two. That is the copied cell's own line on the side the new line went in,
 * which puts two equal lines around it. At the table's edge the outer line belongs to the edge:
 * the new line takes it, and the line between the two is the copied cell's inner one.
 *
 * A merged cell the new line goes through grows instead (the engine does it) and gives no cell.
 */
export function insertPlan(cells, axis, line, before) {
  const last = lineCount(cells, axis) - 1
  const cross = across(axis)
  const outer = before ? line === 0 : line === last
  const plan = []
  for (const cell of cellsAlong(cells, axis, line)) {
    if (before ? startOf(cell, axis) < line : endOf(cell, axis) > line) continue
    plan.push({
      from: startOf(cell, cross),
      to: endOf(cell, cross),
      source: cell.cellIdx,
      like: before === outer ? HIGH[axis] : LOW[axis],
    })
  }
  return { at: before ? line : line + 1, cells: plan }
}

/**
 * Rows or columns taken away (`lines`, in rising order). When the table's first or last one goes,
 * the line that becomes the edge takes the outer line, place by place, from the cells that had it.
 */
export function deletePlan(cells, axis, lines) {
  const end = lineCount(cells, axis) - 1
  const all = lines.length > end
  return {
    all,
    low: !all && lines.includes(0) ? edgePlaces(cells, axis, 0) : [],
    high: !all && lines.includes(end) ? edgePlaces(cells, axis, end) : [],
  }
}

/** The cells along a table's edge line, as places on the other axis. */
const edgePlaces = (cells, axis, line) =>
  cellsAlong(cells, axis, line).map((cell) => ({
    from: startOf(cell, across(axis)),
    to: endOf(cell, across(axis)),
    source: cell.cellIdx,
  }))

/** How many of `total` rows each of `parts` pieces takes, the first ones the more. */
export function shareRows(total, parts) {
  const base = Math.floor(total / parts)
  const more = total - base * parts
  return Array.from({ length: parts }, (_, i) => base + (i < more ? 1 : 0))
}

/**
 * Lines on an axis moved so that the room between two of them is at least what is asked for
 * (`needs`: { from, to, room }); the lines after them move along. Old position → new.
 */
export function stretchLines(positions, needs) {
  const lines = [...new Set(positions)].sort((a, b) => a - b)
  const moved = new Map()
  lines.forEach((line, i) => {
    let to = i === 0 ? line : moved.get(lines[i - 1]) + (line - lines[i - 1])
    for (const need of needs) {
      if (need.to === line) to = Math.max(to, moved.get(need.from) + need.room)
    }
    moved.set(line, to)
  })
  return moved
}

/** Half a pixel: two places closer than this are one (HWPUNIT). */
export const NEAR = HWPUNIT_PER_PX / 2

/** How close Hangul brings an equal part's edge to a line that is there already (HWPUNIT). */
const SNAP = 50

/**
 * Where each cell lies down (`y`) and across (`x`) the table (HWPUNIT). Rows go by the heights
 * they draw at; one that draws at the height it stores keeps that number, since the drawn boxes
 * come rounded to a tenth of a pixel. Null when a line cannot be told.
 */
export function cellPlaces(cells) {
  const seen = cells.map((cell) => ({
    ...cell,
    drawnHeight:
      cell.drawnHeight === undefined || Math.abs(cell.drawnHeight - cell.height) < NEAR
        ? cell.height
        : cell.drawnHeight,
  }))
  const down = linePlaces(usedGrid(seen, 'row'), 'row')
  const over = linePlaces(usedGrid(cells, 'col'), 'col')
  if (!down || !over) return null
  if ([...down, ...over].some(([start, end]) => end <= start)) return null
  return cells.map((_, i) => ({ y: down[i], x: over[i] }))
}

/**
 * Each cell's start and end along an axis, with the lines in the order the grid has them. Two lines
 * a hair apart can come out the other way round, since the drawn boxes are rounded: those are one.
 */
function linePlaces(cells, axis) {
  const extents = cellExtents(cells, axis)
  if (!extents) return null
  const places = new Map()
  cells.forEach((cell, i) => {
    places.set(startOf(cell, axis), extents[i][0])
    places.set(endOf(cell, axis) + 1, extents[i][1])
  })
  let reached = -Infinity
  for (const line of [...places.keys()].sort((a, b) => a - b)) {
    reached = Math.max(reached, places.get(line))
    places.set(line, reached)
  }
  return cells.map((cell) => [places.get(startOf(cell, axis)), places.get(endOf(cell, axis) + 1)])
}

/**
 * How many rows (axis 'row') or columns the cells really have, and each one's first line and the
 * one it ends before, counted without the lines none of them starts or ends on.
 */
export function gridLines(cells, axis) {
  const grid = usedGrid(cells, axis)
  const of = grid.map((cell) => [startOf(cell, axis), endOf(cell, axis) + 1])
  return { count: lineCount(grid, axis), of }
}

/** The cells on a grid without the lines none of them starts or ends on: nothing says where those lie. */
function usedGrid(cells, axis) {
  const used = [...new Set(cells.flatMap((cell) => [startOf(cell, axis), endOf(cell, axis) + 1]))]
  const at = new Map(used.sort((a, b) => a - b).map((line, i) => [line, i]))
  return cells.map((cell) => {
    const start = at.get(startOf(cell, axis))
    const span = at.get(endOf(cell, axis) + 1) - start
    return axis === 'row'
      ? { ...cell, row: start, rowSpan: span }
      : { ...cell, col: start, colSpan: span }
  })
}

/**
 * The cells after an edit that cut some of them along one axis, told apart: each piece keeps what
 * is known of the cell it came from. The engine renumbers the grid as it splits, but along a line
 * the cut does not cross (a row for cells cut across, a column for cells cut down) the cells stay
 * in order, so they are told by counting. `items` are { cell, target, … }; the ones with `target`
 * became `parts` pieces, numbered in `key`.
 */
export function matchPieces(items, after, axis, parts, key) {
  const cross = across(axis)
  const onLines = (list, cellOf) => {
    const lines = []
    for (const entry of list) {
      const cell = cellOf(entry)
      for (let line = startOf(cell, cross); line <= endOf(cell, cross); line += 1) {
        ;(lines[line] ??= []).push(entry)
      }
    }
    for (const line of lines) {
      line?.sort((a, b) => startOf(cellOf(a), axis) - startOf(cellOf(b), axis))
    }
    return lines
  }
  const was = onLines(items, (item) => item.cell)
  const now = onLines(after, (cell) => cell)
  const found = new Map()
  now.forEach((line, i) => {
    const expected = (was[i] ?? []).flatMap((item) =>
      item.target ? Array.from({ length: parts }, (_, k) => ({ ...item, [key]: k })) : [item],
    )
    if (expected.length !== line.length) throw new Error('the split cells cannot be told apart')
    line.forEach((cell, k) => found.set(cell.cellIdx, expected[k]))
  })
  return after.map((cell) => ({ ...found.get(cell.cellIdx), cell }))
}

// ── Commands ───────────────────────────────────────────────────────────────────

/** A cell's own lines: a look laid over several cells (하나의 셀처럼 적용) is not the cell's. */
export const cellLook = (wasm, { sec, ppi, ci }, cellIdx) =>
  (wasm.getCellOwnProperties ?? wasm.getCellProperties).call(wasm, sec, ppi, ci, cellIdx) ?? {}

/** The calls that take an object out of a paragraph of a cell, one for each kind. */
const OBJECT_CALLS = [
  'deleteCellPictureControlByPath',
  'deleteCellShapeControlByPath',
  'deleteCellTableControlByPath',
]

const succeeds = (call) => {
  try {
    return JSON.parse(call())?.ok === true
  } catch {
    return false
  }
}

/**
 * Empties the cell at the end of a path, inside an edit, as Hangul does: its text and everything
 * that stands in it (pictures, tables, equations, notes, fields). One empty paragraph stays: the
 * last there was, with its shape and the look at its end. False when there was nothing to take out.
 */
export function emptyCell(wasm, sec, ppi, path) {
  const at = (cellParaIndex) =>
    JSON.stringify([...path.slice(0, -1), { ...path[path.length - 1], cellParaIndex }])
  const end = wasm.getCellParagraphCountByPath(sec, ppi, at(0)) - 1
  const length = wasm.getCellParagraphLengthByPath(sec, ppi, at(end), true)
  let changed = end > 0 || length > 0
  if (changed) {
    const style = wasm.getCellStyleAtByPath(sec, ppi, at(end))?.id
    const { paraShapeId } = wasm.getCellParaPropertiesAtByPath(sec, ppi, at(end))
    const { charShapeId } = wasm.getCellCharPropertiesAtByPath(sec, ppi, at(end), length)
    wasm.deleteRangeInCellByPath(sec, ppi, at(0), 0, 0, end, length, true)
    if (end > 0) {
      if (style !== undefined && wasm.getCellStyleAtByPath(sec, ppi, at(0))?.id !== style) {
        wasm.applyCellStyleByPath(sec, ppi, at(0), style)
      }
      wasm.setCellParaShapeIdByPath(sec, ppi, at(0), paraShapeId)
    }
    if (charShapeId !== undefined) {
      wasm.setCharShapeIdInCellByPath(sec, ppi, at(0), 0, 0, charShapeId)
    }
  }
  const { doc } = wasm
  // what takes no place among the letters is still there: a field, and what the text runs around
  while (succeeds(() => doc.removeFieldAtByPath(sec, ppi, at(0), 0))) changed = true
  while (OBJECT_CALLS.some((name) => succeeds(() => doc[name](sec, ppi, at(0), 0)))) changed = true
  return changed
}

/**
 * After something was taken out of cells: a row that was as tall as that is as low as the rest of
 * it asks, as in Hangul. The engine leaves it tall after an object, and in a table treated as a
 * character after whole paragraphs. Not in a batch.
 */
export function lowerRows(wasm, at, cellIdxs) {
  const { cells } = tableCells(wasm, at)
  const isTall = (cellIdx) => cells[cellIdx].drawnHeight - cells[cellIdx].height > NEAR
  if (!cellIdxs.some(isTall)) return
  measureAnew(wasm, at)
  settleHeights(wasm, at)
}

/** Empties cells, by their numbers, not in a batch. False when there was nothing in them. */
export function emptyCells(wasm, at, cellIdxs) {
  const { sec, ppi } = at
  const emptied = inBatch(wasm, () =>
    cellIdxs.filter((cellIdx) => emptyCell(wasm, sec, ppi, pathToCell(wasm, at, cellIdx))),
  )
  if (emptied.length === 0) return false
  lowerRows(wasm, at, emptied)
  return true
}

/** The line on one side of a cell, or null when the engine gives none. */
export const lineOf = (look, side) => {
  const line = look?.[side]
  return line ? { type: line.type, width: line.width, color: line.color } : null
}

export const sameLine = (a, b) =>
  !!a &&
  !!b &&
  a.type === b.type &&
  (a.type === 0 ||
    (a.width === b.width &&
      String(a.color ?? '').toLowerCase() === String(b.color ?? '').toLowerCase()))

/** Writes a line on one side of a cell when it has another; the neighbour's side follows. */
function drawLine(wasm, at, cellIdx, side, line) {
  if (!line || sameLine(lineOf(cellLook(wasm, at, cellIdx), side), line)) return
  wasm.setCellProperties(at.sec, at.ppi, at.ci, cellIdx, { [side]: line })
}

/**
 * Runs table edits with one page layout at the end instead of one for each. What is drawn can be
 * read only after it; the steps below that end in "in a batch" are run inside one.
 */
export const inBatch = (wasm, run) =>
  typeof wasm.runInBatch === 'function' ? wasm.runInBatch(run) : run()

const checked = (result, what) => {
  if (result?.ok === false) throw new Error(`failed to ${what}`)
  return result
}

/**
 * Puts `count` rows or columns in beside the cell at (row, col), inside an edit operation. They go
 * before the cell's first line or after its last, so a merged cell is not cut through. Returns the
 * line the first of them is on.
 */
export function insertLinesBeside(wasm, at, { row, col }, axis, before, count = 1) {
  const { sec, ppi, ci } = at
  const cells = readCells(wasm, at)
  const cell = cellAt(cells, row, col)
  if (!cell) throw new Error('no cell to insert beside')
  const [first, last] = cellLines(cell, axis)
  const line = before ? first : last
  const plan = insertPlan(cells, axis, line, before)
  // read before anything moves: the numbers of the copied cells change with the first new line
  const looks = plan.cells.map((piece) => lineOf(cellLook(wasm, at, piece.source), piece.like))
  // the copied cells lie on the other side of the new line
  const beside = before ? plan.at + 1 : plan.at - 1
  const was = rowHeights(wasm, at)
  const low = axis === 'row' ? leastStored(wasm, at, cells, line) : null
  const place = (list, line, cross) =>
    axis === 'row' ? cellAt(list, line, cross) : cellAt(list, cross, line)
  inBatch(wasm, () => {
    for (let i = 0; i < count; i += 1) {
      checked(
        axis === 'row'
          ? wasm.insertTableRow(sec, ppi, ci, line, !before)
          : wasm.insertTableColumn(sec, ppi, ci, line, !before),
        `insert a ${axis}`,
      )
      let made = readCells(wasm, at)
      let merged = false
      for (const piece of plan.cells) {
        if (piece.to === piece.from) continue
        const [r0, c0, r1, c1] =
          axis === 'row'
            ? [plan.at, piece.from, plan.at, piece.to]
            : [piece.from, plan.at, piece.to, plan.at]
        const now = cellAt(made, r0, c0)
        if (now && endOf(now, 'row') === r1 && endOf(now, 'col') === c1) continue
        checked(wasm.mergeTableCells(sec, ppi, ci, r0, c0, r1, c1), 'merge a new cell')
        merged = true
      }
      if (merged) made = readCells(wasm, at)
      plan.cells.forEach((piece, n) => {
        const now = place(made, plan.at, piece.from)
        const copied = place(made, beside, piece.from)
        // both sides of the line between them: the copy may have it while the copied cell does not
        if (now) drawLine(wasm, at, now.cellIdx, before ? HIGH[axis] : LOW[axis], looks[n])
        if (copied) drawLine(wasm, at, copied.cellIdx, before ? LOW[axis] : HIGH[axis], looks[n])
      })
      if (low !== null) lowerStored(wasm, at, made, plan.at, low)
    }
  })
  // the heights of the new rows are not known
  if (axis === 'row') was?.splice(plan.at, 0, ...Array(count).fill(null))
  settleHeights(wasm, at, was)
  return plan.at
}

/** The least height the cells of one row alone store: what a row copied from it gets in Hangul. */
function leastStored(wasm, { sec, ppi, ci }, cells, row) {
  const heights = cells
    .filter((cell) => cell.row === row && spanOf(cell, 'row') === 1)
    .map((cell) => wasm.getCellProperties(sec, ppi, ci, cell.cellIdx).height)
  return heights.length > 0 ? Math.max(MIN_CELL_SIZE, Math.min(...heights)) : null
}

/** Gives the cells of one row that store more than `height` that height. */
function lowerStored(wasm, at, cells, row, height) {
  const { sec, ppi, ci } = at
  const updates = cells
    .filter((cell) => cell.row === row && spanOf(cell, 'row') === 1)
    .map(({ cellIdx }) => ({
      cellIdx,
      heightDelta: height - wasm.getCellProperties(sec, ppi, ci, cellIdx).height,
    }))
    .filter(({ heightDelta }) => heightDelta < 0)
  if (updates.length > 0) {
    checked(wasm.resizeTableCells(sec, ppi, ci, updates), 'store the height')
  }
}

/** Draws the lines of a table's old edge along its new one, place by place, in a batch. */
function drawEdge(wasm, at, cells, axis, line, side, edges, looks) {
  for (const cell of cellsAlong(cells, axis, line)) {
    const from = startOf(cell, across(axis))
    const edge = edges.findIndex((one) => from >= one.from && from <= one.to)
    if (edge >= 0) drawLine(wasm, at, cell.cellIdx, side, looks[edge])
  }
}

/**
 * Takes rows or columns away, inside an edit operation: `lines` in rising order. The table's outer
 * line stays on its edge.
 */
export function deleteTableLines(wasm, at, axis, lines) {
  const { sec, ppi, ci } = at
  const plan = deletePlan(readCells(wasm, at), axis, lines)
  const looksOf = (edges, side) =>
    edges.map((edge) => lineOf(cellLook(wasm, at, edge.source), side))
  const low = looksOf(plan.low, LOW[axis])
  const high = looksOf(plan.high, HIGH[axis])
  const was = rowHeights(wasm, at)
  const narrower = axis === 'col' ? cutThrough(readCells(wasm, at), lines) : []
  inBatch(wasm, () => {
    for (const line of [...lines].reverse()) {
      checked(
        axis === 'row'
          ? wasm.deleteTableRow(sec, ppi, ci, line)
          : wasm.deleteTableColumn(sec, ppi, ci, line),
        `delete ${axis} ${line}`,
      )
    }
    const left = readCells(wasm, at)
    const end = lineCount(left, axis) - 1
    if (low.length > 0) drawEdge(wasm, at, left, axis, 0, LOW[axis], plan.low, low)
    if (high.length > 0) drawEdge(wasm, at, left, axis, end, HIGH[axis], plan.high, high)
    wrapCells(
      wasm,
      at,
      narrower.map(({ row, col }) => cellAt(left, row, col).cellIdx),
    )
  })
  dropUnusedLines(wasm, at)
  if (axis === 'col') settleRows(wasm, at, was)
  else
    settleHeights(
      wasm,
      at,
      was?.filter((_, row) => !lines.includes(row)),
    )
}

/** Where the cells lie that are merged over some of these columns and not gone with them. */
function cutThrough(cells, columns) {
  const gone = new Set(columns)
  return cells.flatMap((cell) => {
    const [first, last] = cellLines(cell, 'col')
    const own = Array.from({ length: last - first + 1 }, (_, i) => first + i)
    const kept = own.filter((col) => !gone.has(col))
    if (kept.length === 0 || kept.length === own.length) return []
    return [{ row: cell.row, col: kept[0] - columns.filter((col) => col < kept[0]).length }]
  })
}

/**
 * Merges a block into one cell, inside an edit operation. It takes its left and top lines from the
 * block's first cell and its right and bottom ones from the last, so its outline stays what the
 * block's was; the engine keeps all four of the first cell's, which are lines inside the block on
 * those two sides. The cells beside it keep their own.
 */
export function mergeCells(wasm, at, range) {
  const { sec, ppi, ci } = at
  const { startRow, startCol, endRow, endCol } = range
  const last = cellAt(readCells(wasm, at), endRow, endCol)
  const look = last ? cellLook(wasm, at, last.cellIdx) : null
  const was = rowHeights(wasm, at)
  const result = inBatch(wasm, () => {
    const answer = checked(
      wasm.mergeTableCells(sec, ppi, ci, startRow, startCol, endRow, endCol),
      'merge the cells',
    )
    const cells = readCells(wasm, at)
    const merged = cellAt(cells, startRow, startCol)
    if (!merged || !look) return answer
    const own = cellLook(wasm, at, merged.cellIdx)
    const sides = {}
    for (const side of ['borderRight', 'borderBottom']) {
      const line = lineOf(look, side)
      if (line && !sameLine(lineOf(own, side), line)) sides[side] = line
    }
    if (Object.keys(sides).length === 0) return answer
    const beside = cells
      .filter(
        (cell) => cell.row === endOf(merged, 'row') + 1 || cell.col === endOf(merged, 'col') + 1,
      )
      .map((cell) => [cell.cellIdx, cellLook(wasm, at, cell.cellIdx).borderFillId])
    wasm.setCellProperties(sec, ppi, ci, merged.cellIdx, sides)
    for (const [cellIdx, borderFillId] of beside) {
      if (borderFillId === undefined) continue
      if (cellLook(wasm, at, cellIdx).borderFillId === borderFillId) continue
      wasm.setCellProperties(sec, ppi, ci, cellIdx, { borderFillId })
    }
    return answer
  })
  dropUnusedLines(wasm, at)
  settleRows(wasm, at, was)
  return result
}

/** The rows (axis 'row') or columns no cell starts or ends on: Hangul does not keep one. */
export function unusedLines(cells, axis) {
  const used = new Set()
  for (const cell of cells) {
    used.add(startOf(cell, axis))
    used.add(endOf(cell, axis) + 1)
  }
  const unused = []
  for (let line = 0; line < lineCount(cells, axis); line += 1)
    if (!used.has(line)) unused.push(line)
  return unused
}

/**
 * Takes the grid lines out that no cell starts or ends on any more, as Hangul does: they show as
 * rows and columns nobody can put the caret in. Every cell keeps its place and its size.
 */
export function dropUnusedLines(wasm, at) {
  const grid = readCells(wasm, at)
  const down = unusedLines(grid, 'row').length > 0
  const over = unusedLines(grid, 'col').length > 0
  if (!down && !over) return
  const { cells } = tableCells(wasm, at)
  const places = cellPlaces(cells)
  if (!places) return
  const { sec, ppi, ci } = at
  inBatch(wasm, () => {
    // deleting such a line only takes it out of the cells that lie across it, with a share of their
    // size; the cells are put back at their places after that
    const unused = { row: unusedLines(grid, 'row'), col: unusedLines(grid, 'col') }
    for (const row of unused.row.reverse()) {
      checked(wasm.deleteTableRow(sec, ppi, ci, row), 'drop an unused row')
    }
    for (const col of unused.col.reverse()) {
      checked(wasm.deleteTableColumn(sec, ppi, ci, col), 'drop an unused column')
    }
    // no cell went, and they keep their order
    const items = readCells(wasm, at).map((cell, i) => ({
      cell,
      stored: cells[i].height,
      ...places[i],
    }))
    if (over) placeColumns(wasm, at, items)
    if (down) placeRows(wasm, at, items)
  })
}

/** Puts the cells where `x` says, in a batch; the engine makes the grid anew from their places. */
export function placeColumns(wasm, at, items) {
  checked(
    wasm.setTableCellExtents(
      at.sec,
      at.ppi,
      at.ci,
      false,
      items.map(({ cell, x }) => ({ cellIdx: cell.cellIdx, start: x[0], end: x[1] })),
    ),
    'place the columns',
  )
  renumber(wasm, at, items, (a, b) => a.cell.row - b.cell.row || a.x[0] - b.x[0])
}

/**
 * Wraps the text of cells to the width they have now, in a batch. The engine does that by itself
 * only where it changes a cell's width in its own way (resizeTableCells): a file keeps where its
 * lines end, and cells placed or left narrower by an edit went on with those.
 */
export function wrapCells(wasm, { sec, ppi, ci }, cellIdxs) {
  if (cellIdxs.length === 0) return
  // wider and back in one call: in two the columns could come apart in between
  const updates = cellIdxs.flatMap((cellIdx) => [
    { cellIdx, widthDelta: 1 },
    { cellIdx, widthDelta: -1 },
  ])
  checked(wasm.resizeTableCells(sec, ppi, ci, updates), 'wrap the text')
}

/** The cells' numbers and grid places after the engine placed them: it lists them in this order. */
function renumber(wasm, at, items, order) {
  const now = readCells(wasm, at)
  ;[...items].sort(order).forEach((item, i) => {
    item.cell = { ...item.cell, ...now[i] }
  })
}

/**
 * Changes what cells store of their height once they were placed, in a batch, and leaves the table
 * as tall as it is. The engine would take the height it stores for the table down with the rows',
 * and draw rows lower than what is in them to fit it (isPressed). When a column goes in or out it
 * does not: so one more at the end, `rows` tall, holds the rows up meanwhile.
 */
function storeHeights(wasm, at, updates, rows) {
  const { sec, ppi, ci } = at
  const { colCount } = wasm.getTableDimensions(sec, ppi, ci)
  checked(wasm.insertTableColumn(sec, ppi, ci, colCount - 1, true), 'hold the rows')
  const cells = readCells(wasm, at)
  const own = cells.filter((cell) => cell.col < colCount)
  const kept = updates.map(({ cellIdx, heightDelta }) => ({
    cellIdx: own[cellIdx].cellIdx,
    heightDelta,
  }))
  // it does not know how tall a row is that has no cell of its own
  const held = new Set(own.filter((cell) => spanOf(cell, 'row') === 1).map((cell) => cell.row))
  for (const { cellIdx, col, row } of cells) {
    if (col < colCount || held.has(row)) continue
    const { height } = wasm.getCellProperties(sec, ppi, ci, cellIdx)
    kept.push({ cellIdx, heightDelta: rows[row] - height })
  }
  checked(wasm.resizeTableCells(sec, ppi, ci, kept), 'store the heights')
  checked(wasm.deleteTableColumn(sec, ppi, ci, colCount), 'let the rows go')
}

/** Puts the cells where `y` says, in a batch, by the heights rows draw at. */
export function placeRows(wasm, at, items) {
  const { sec, ppi, ci } = at
  checked(
    wasm.setTableCellExtents(
      sec,
      ppi,
      ci,
      true,
      items.map(({ cell, y }) => ({ cellIdx: cell.cellIdx, start: y[0], end: y[1] })),
    ),
    'place the rows',
  )
  renumber(wasm, at, items, (a, b) => a.y[0] - b.y[0] || a.cell.col - b.cell.col)
  const kept = keptHeights(items)
  if (kept.length === 0) return
  const lines = [...new Set(items.flatMap(({ y }) => y))].sort((a, b) => a - b)
  const rows = lines.slice(1).map((line, i) => line - lines[i])
  storeHeights(wasm, at, kept, rows)
}

/**
 * Whether the engine draws rows lower than the places in `items`, because the height the table has
 * (the sum of what its rows store) is less than they need. In a table treated as a character it
 * presses all the rows to fit when they need more than a fiftieth and up to half as much again. In
 * any other it takes what is missing from the last row, when that is taller than its text asks.
 */
function isPressed(wasm, at, items, treatAsChar) {
  const bottom = Math.max(...items.map(({ y }) => y[1]))
  const drawn = bottom - Math.min(...items.map(({ y }) => y[0]))
  const { tableHeight } = tablePropsAt(wasm, at) ?? {}
  const missing = drawn - tableHeight
  if (treatAsChar) {
    return missing > Math.max(HWPUNIT_PER_PX, tableHeight / 60) && drawn < tableHeight * 1.55
  }
  const { sec, ppi, ci } = at
  const last = items.filter(({ cell, y }) => y[1] === bottom && spanOf(cell, 'row') === 1)
  const stored = last.map(({ cell }) => wasm.getCellProperties(sec, ppi, ci, cell.cellIdx).height)
  const size = last.length > 0 ? last[0].y[1] - last[0].y[0] : 0
  return missing >= NEAR && missing < size && Math.max(...stored) > size - NEAR
}

/**
 * Cells put at new places across the table (`plan`: { cellIdx, start, end }, the cells not in it
 * staying), inside an edit operation: their text wraps to the new widths, and the rows are as tall
 * as that asks. Every cell as it is numbered now, with the number it had (`from`); null when the
 * places of the cells cannot be told.
 */
export function sizeColumns(wasm, at, plan) {
  const { cells } = tableCells(wasm, at)
  const places = cellPlaces(cells)
  if (!places) return null
  const wanted = new Map(plan.map(({ cellIdx, start, end }) => [cellIdx, [start, end]]))
  const items = cells.map((cell, i) => {
    const x = wanted.get(cell.cellIdx) ?? places[i].x
    return { cell, from: cell.cellIdx, x, wraps: Math.abs(x[1] - x[0] - cell.width) >= 1 }
  })
  let placed = items
  wrapAnew(wasm, at, () => {
    // each time from the cells' numbers before it
    placed = items.map((item) => ({ ...item }))
    placeColumns(wasm, at, placed)
    const wraps = placed.filter((item) => item.wraps).map((item) => item.cell.cellIdx)
    wrapCells(wasm, at, wraps)
  })
  return placed.map(({ cell, from }) => ({ ...cell, from }))
}

/**
 * The same down the table: cells put at new places, those above and below the ones that change
 * keeping the height they stored. Null also when something in a cell that changed needs more than
 * its new height; the caller puts the table back then.
 */
export function sizeRows(wasm, at, plan) {
  const { cells } = tableCells(wasm, at)
  const places = cellPlaces(cells)
  if (!places) return null
  const wanted = new Map(plan.map(({ cellIdx, start, end }) => [cellIdx, [start, end]]))
  const items = cells.map((cell, i) => {
    const was = places[i].y
    const y = wanted.get(cell.cellIdx) ?? was
    const target = y[0] !== was[0] || y[1] !== was[1]
    return { cell, from: cell.cellIdx, stored: cell.height, y, was, target }
  })
  inBatch(wasm, () => placeRows(wasm, at, items))
  settleRows(wasm, at)
  const drawn = drawnHeights(wasm, at)
  const over = ({ target, cell, y }) =>
    target && (drawn.get(cell.cellIdx) ?? 0) - (y[1] - y[0]) >= NEAR
  return items.some(over) ? null : items.map(({ cell, from }) => ({ ...cell, from }))
}

/**
 * Columns made wider or narrower with the table (`updates` for resizeTableCells), inside an edit
 * operation: the rows are as tall as the text then asks.
 */
export function resizeColumns(wasm, at, updates) {
  wrapAnew(wasm, at, () => {
    checked(wasm.resizeTableCells(at.sec, at.ppi, at.ci, updates), 'size the columns')
  })
}

/**
 * Runs an edit, in a batch, that lets text wrap at another width, and gives the rows whose text
 * asks for another height by it that height. In a table treated as a character the engine would
 * let no row draw lower than before, and press them all when they ask for more than the table
 * stores (settleRows): so they are placed by what they ask, and those that ask for what they did
 * before stay as they were. The edit runs twice there, the first time only to measure.
 */
function wrapAnew(wasm, at, edit) {
  const { cells, table } = tableCells(wasm, at)
  if (!table?.treatAsChar) {
    inBatch(wasm, edit)
    settleHeights(wasm, at)
    return
  }
  const was = heightsOfRows(gridLines(cells, 'row'), cellPlaces(cells))
  // no cell is lower than MIN_CELL_SIZE once its width was changed
  const before = isAsStored(cells, was)
    ? was.map((height) => Math.max(height, MIN_CELL_SIZE))
    : askedHeights(wasm, at, cells)
  const after = askedHeights(wasm, at, cells, edit)
  if (!after) {
    inBatch(wasm, edit)
    return
  }
  const known = was?.length === after.length && before?.length === after.length
  const isSame = (height, row) => known && Math.abs(height - before[row]) < NEAR
  const heights = after.map((height, row) => (isSame(height, row) ? was[row] : height))
  standRows(wasm, at, cells, heights, edit)
}

/** Whether every row draws (`heights`) as tall as its own cells store. Then it asks for that too. */
function isAsStored(cells, heights) {
  if (!heights) return false
  const { of } = gridLines(cells, 'row')
  const stored = heights.map(() => null)
  cells.forEach((cell, i) => {
    const [first, end] = of[i]
    if (end - first === 1) stored[first] = Math.max(stored[first] ?? 0, cell.height)
  })
  return stored.every((height, row) => height !== null && Math.abs(height - heights[row]) < NEAR)
}

/**
 * A cell merged downwards asks for a little more in a table treated as a character than while its
 * rows are free (freeRows), which shows only once they were placed (settleHeights).
 */
function settleMerged(wasm, at, cells) {
  if (cells.some((cell) => spanOf(cell, 'row') > 1)) settleHeights(wasm, at)
}

/**
 * For a moment (forAMoment), in a batch: a table that is not treated as a character and has one row
 * more at its top. Its rows then draw as their cells and what is in them ask, without the engine's
 * own say (measureAnew, settleRows). Its cells' numbers come after those of that row.
 */
function freeRows(wasm, { sec, ppi, ci }) {
  wasm.setTableProperties(sec, ppi, ci, { treatAsChar: false })
  checked(wasm.insertTableRow(sec, ppi, ci, 0, false), 'measure the rows')
}

/** The heights of the rows `cells` had, read while they are free. */
function freeHeights(wasm, at, cells) {
  const now = tableCells(wasm, at).cells
  const own = now.length - cells.length
  return askedRows(now.slice(own), cellPlaces(now)?.slice(own))
}

/**
 * How tall rows ask to be, from what they draw at (`places`, cellPlaces). The last one may be drawn
 * lower than its cells store, to make up for the others (isPressed).
 */
function askedRows(cells, places) {
  const lines = gridLines(cells, 'row')
  const heights = heightsOfRows(lines, places)
  if (!heights) return null
  const stored = cells
    .filter((_, i) => lines.of[i][0] === lines.count - 1)
    .map((cell) => cell.height)
  heights[lines.count - 1] = Math.max(heights[lines.count - 1], ...stored)
  return heights
}

/**
 * How tall a row is that keeps the engine from pressing the others (askedHeights). It presses the
 * rows of a table treated as a character when they ask for a fiftieth to a half more than the table
 * stores: with this row in it, no table's rows ask for that much more.
 */
const ROOM = 100_000 * HWPUNIT_PER_PX

/**
 * What the rows ask for by their cells and what is in them, after an `edit` of the columns when
 * there is one. The engine would make them fit the height the table stores. So that is measured
 * with one very tall row more at the bottom, and with the table treated as a character: in any
 * other the last row makes up for the rest (isPressed).
 */
const askedHeights = (wasm, at, cells, edit = null) =>
  forAMoment(wasm, at, () => {
    const { sec, ppi, ci } = at
    inBatch(wasm, () => {
      edit?.()
      wasm.setTableProperties(sec, ppi, ci, { treatAsChar: true })
      const { rowCount } = wasm.getTableDimensions(sec, ppi, ci)
      checked(wasm.insertTableRow(sec, ppi, ci, rowCount - 1, true), 'measure the rows')
      const added = readCells(wasm, at).filter((cell) => cell.row === rowCount)
      const updates = added.map(({ cellIdx }) => ({ cellIdx, heightDelta: ROOM }))
      checked(wasm.resizeTableCells(sec, ppi, ci, updates), 'measure the rows')
    })
    const own = tableCells(wasm, at).cells.slice(0, cells.length)
    return askedRows(own, cellPlaces(own))
  })

/**
 * Rows of a table treated as a character at the heights they are to have, after an `edit` of the
 * columns when there is one (wrapAnew). One that is to be lower than it was drawn before gets there
 * once the document is measured anew. When they draw at other heights after all they are placed at
 * those, for the table to store the height it has.
 */
function standRows(wasm, at, cells, heights, edit = null) {
  const place = (own, rows) => placeRows(wasm, at, atHeights(own, gridLines(own, 'row'), rows))
  const look = () => {
    const { cells: own, table } = tableCells(wasm, at)
    return { own, table, drawn: heightsOfRows(gridLines(own, 'row'), cellPlaces(own)) }
  }
  inBatch(wasm, () => {
    edit?.()
    const now = edit ? readCells(wasm, at) : cells
    place(
      cells.map((cell, i) => ({ ...now[i], height: cell.height })),
      heights,
    )
  })
  let now = look()
  if (isTallerThan(now.drawn, heights)) {
    measureAnew(wasm, at)
    now = look()
  }
  const total = now.drawn?.reduce((sum, height) => sum + height, 0)
  if (Math.abs(now.table?.tableHeight - total) >= NEAR) {
    inBatch(wasm, () => place(now.own, now.drawn))
  }
}

/** Whether a row draws taller (`drawn`, rowHeights) than it is to be, or it cannot be told. */
const isTallerThan = (drawn, heights) =>
  !drawn?.every((height, row) => height - heights[row] < NEAR)

/**
 * How tall each cell has to be for what is in it, text or not: as tall as its rows are once no cell
 * says anything itself. That is the tallest of a row for each of its cells, and a merged cell gets
 * no less than what its rows need without it. Null when it cannot be told.
 *
 * What a cell merged downwards needs beyond its other rows goes to its last one, which then does not
 * tell what the cells of that row alone need. `low` has the rows that are to get lower and how low
 * (row → height); such a row that seems not to let it is looked at again with room for the merged
 * cell above it.
 */
const neededHeights = (wasm, at, cells, low = new Map()) =>
  forAMoment(wasm, at, () => readNeeds(wasm, at, cells, low))

function readNeeds(wasm, at, cells, low) {
  const { sec, ppi, ci } = at
  const { of } = gridLines(cells, 'row')
  let before = 0
  const store = (changes) => {
    const updates = changes.map(([i, heightDelta]) => ({ cellIdx: before + i, heightDelta }))
    checked(wasm.resizeTableCells(sec, ppi, ci, updates), 'measure the rows')
  }
  inBatch(wasm, () => {
    freeRows(wasm, at)
    before = readCells(wasm, at).length - cells.length
    store(cells.map((cell, i) => [i, MIN_CELL_SIZE - cell.height]))
  })
  const asked = freeHeights(wasm, at, cells)
  if (!asked) return null
  const needs = of.map(([first, end]) =>
    asked.slice(first, end).reduce((sum, height) => sum + height, 0),
  )
  const isOwn = ([first, end]) => end - first === 1
  const again = new Set()
  const room = new Map()
  of.forEach((lines, i) => {
    const [first, end] = lines
    const last = end - 1
    if (isOwn(lines) || !(asked[last] > (low.get(last) ?? Infinity))) return
    const above = of.findIndex((other) => isOwn(other) && other[0] >= first && other[0] < last)
    if (above < 0) return
    room.set(above, Math.max(room.get(above) ?? 0, needs[i]))
    again.add(last)
  })
  if (again.size > 0) {
    inBatch(wasm, () => store([...room]))
    const seen = freeHeights(wasm, at, cells)
    of.forEach((lines, i) => {
      if (isOwn(lines) && again.has(lines[0]))
        needs[i] = Math.min(needs[i], seen?.[lines[0]] ?? needs[i])
    })
  }
  return needs
}

/**
 * The heights of a table's rows once some are taller or lower (`changes`, row → by how much); with
 * `against`, the row that gives way to a single one or takes what it leaves, the table keeps its
 * height.
 * `cells` say which rows they lie over (`first` up to `end`) and how tall what is in them is
 * (`need`), `was` how tall the rows are. As in Hangul:
 *
 * - no row gets lower than what is in one of its cells. The last step goes only as far as that;
 * - a cell merged over several rows holds them all once it is no taller than its text. While it
 *   still is, each row takes the whole step, and the cell's last row makes up for what that is too
 *   much;
 * - the line between two rows (`against`) stops where a cell on the side that shrinks has no more
 *   room, merged ones too.
 */
export function planRows(cells, was, changes, against = null) {
  const wanted = [...was]
  const covers = (cell, row) => row >= cell.first && row < cell.end
  const sizeOf = (cell, heights) =>
    heights.slice(cell.first, cell.end).reduce((sum, height) => sum + height, 0)
  const roomOf = (cell) => Math.max(0, sizeOf(cell, was) - cell.need)
  if (against !== null) {
    const [[row, step]] = changes
    const [grows, shrinks] = step > 0 ? [row, against] : [against, row]
    const giving = cells.filter((cell) => covers(cell, shrinks) && !covers(cell, grows))
    const least = Math.max(0, was[shrinks] - MIN_CELL_SIZE)
    const by = Math.min(Math.abs(step), least, ...giving.map(roomOf))
    wanted[grows] += by
    wanted[shrinks] -= by
    return wanted
  }
  const isMerged = (cell) => cell.end - cell.first > 1
  const full = cells.filter((cell) => isMerged(cell) && roomOf(cell) < NEAR)
  for (const [row, step] of changes) {
    const own = cells.filter((cell) => !isMerged(cell) && covers(cell, row))
    const least = Math.max(MIN_CELL_SIZE, ...own.map((cell) => cell.need))
    const held = step < 0 && full.some((cell) => covers(cell, row))
    if (!held) wanted[row] = Math.max(Math.min(was[row], least), was[row] + step)
  }
  const lower = cells.filter(
    (cell) =>
      isMerged(cell) && was.some((height, row) => covers(cell, row) && wanted[row] < height),
  )
  for (const cell of lower.sort((a, b) => a.end - b.end)) {
    wanted[cell.end - 1] += Math.max(0, cell.need - sizeOf(cell, wanted))
  }
  return wanted
}

/**
 * Rows made taller or lower from what they draw at (`changes`, row → by how much), inside an edit
 * operation; the others stay as they are, and with `against` the table does (planRows). True when
 * they moved. Null when not, and then the table may have to be put back.
 */
export function resizeRows(wasm, at, changes, against = null) {
  const { cells } = tableCells(wasm, at)
  const lines = gridLines(cells, 'row')
  const places = cellPlaces(cells)
  const was = heightsOfRows(lines, places)
  if (!was) return null
  // the rows by the lines cells start or end on, which is what can be placed
  const known = new Map()
  cells.forEach((cell, i) => {
    known.set(cell.row, lines.of[i][0])
    known.set(cell.row + spanOf(cell, 'row'), lines.of[i][1])
  })
  const lineOfRow = (row) => {
    let start = row
    while (start > 0 && !known.has(start)) start -= 1
    return known.get(start)
  }
  const sized = new Map([...changes].map(([row, step]) => [lineOfRow(row), step]))
  const other = against === null ? null : lineOfRow(against)
  // the rows that get lower, and how low
  const low = new Map()
  for (const [row, step] of sized) {
    if (step < 0) low.set(row, was[row] + step)
    else if (other !== null) low.set(other, was[other] - step)
  }
  const needs = low.size > 0 ? neededHeights(wasm, at, cells, low) : cells.map(() => 0)
  if (!needs) return null
  const spans = lines.of.map(([first, end], i) => ({ first, end, need: needs[i] }))
  const place = (wanted) => {
    const items = atHeights(cells, lines, wanted).map((item, i) => {
      const { first, end } = spans[i]
      const target = wanted.some((height, row) => row >= first && row < end && height !== was[row])
      return { ...item, was: places[i].y, target }
    })
    inBatch(wasm, () => placeRows(wasm, at, items))
    if (low.size > 0) measureAnew(wasm, at)
    settleMerged(wasm, at, cells)
  }
  const isSame = (heights) => heights.every((height, row) => Math.abs(height - was[row]) < NEAR)
  const wanted = planRows(spans, was, sized, other)
  if (isSame(wanted)) return null
  place(wanted)
  if (low.size === 0) return true
  // a table in a cell asks for a little more once its cell says how tall it is
  const came = rowHeights(wasm, at)
  const isHeld = (row) => came[row] - wanted[row] >= NEAR
  if (came?.length !== was.length || !came.some((_, row) => isHeld(row))) return true
  for (const span of spans) {
    const own = came.slice(span.first, span.end)
    if (own.some((_, i) => isHeld(span.first + i))) {
      span.need = Math.max(
        span.need,
        own.reduce((sum, height) => sum + height, 0),
      )
    }
  }
  const again = planRows(spans, was, sized, other)
  if (isSame(again)) return null
  place(again)
  return true
}

/**
 * The heights to give back after the cells were placed by what they draw at. A cell held up by its
 * text stores less than it draws at; left at the drawn height it would not shrink again when the
 * text goes. So the cells above and below the edited ones (`target`), whose size is what it was
 * (`was`), get the height they stored (`stored`), and so does one merged over rows that have cells
 * of their own, with what it grew by. The others beside the edited cells keep the drawn height:
 * rows cut at different places in different columns come out right only when every cell across them
 * says how tall it is.
 */
export function keptHeights(items) {
  const lines = [...new Set(items.flatMap(({ y }) => y))].sort((a, b) => a - b)
  const rowOf = new Map(lines.map((line, i) => [line, i]))
  const isMerged = ({ y }) => rowOf.get(y[1]) - rowOf.get(y[0]) > 1
  const own = new Set(items.filter((item) => !isMerged(item)).map(({ y }) => y[0]))
  // merged cells say nothing then that the rows do not
  const isHeld = own.size === lines.length - 1
  const isLoose = (item) => isHeld && isMerged(item)
  const edited = items.filter((item) => item.target && !isLoose(item))
  const top = Math.min(...edited.map(({ y }) => y[0]))
  const bottom = Math.max(...edited.map(({ y }) => y[1]))
  return items.flatMap((item) => {
    const { cell, y, was = y, stored } = item
    if (stored === undefined) return []
    const size = y[1] - y[0]
    const grown = size - (was[1] - was[0])
    const apart = edited.length === 0 || y[1] <= top || y[0] >= bottom
    if (!(apart && grown === 0) && !isLoose(item)) return []
    const height = Math.max(MIN_CELL_SIZE, stored + grown)
    return height === size ? [] : [{ cellIdx: cell.cellIdx, heightDelta: height - size }]
  })
}

/**
 * Does something to a table for a moment, to see what comes of it (`look`, whose answer it gives),
 * and puts the paragraph of the body that holds the table back as it was. The engine lays the
 * document out from the start then, as if it was opened. Not in a batch.
 */
function forAMoment(wasm, { sec, ppi }, look) {
  const before = wasm.captureDeleteRange(sec, ppi, ppi)
  try {
    return look()
  } finally {
    wasm.restoreDeleteFragment(before)
  }
}

/**
 * The engine lets no row of a table treated as a character draw lower than the row in its place did
 * before, as long as the table has as many rows. In any other table it lets a row whose own text
 * got shorter, but not one that lost a cell or has none of its own. Where a row was drawn on the way
 * to where it is now (the table flipped, cells split and tried) that keeps it too tall. Laying the
 * document out from the start makes the engine forget, for every table in it. Not in a batch.
 */
export const measureAnew = (wasm, at) => forAMoment(wasm, at, () => {})

/** The heights the table's rows draw at, or null when they cannot be told. */
export function rowHeights(wasm, at) {
  const { cells } = tableCells(wasm, at)
  return heightsOfRows(gridLines(cells, 'row'), cellPlaces(cells))
}

/** How tall the table draws, or undefined when that cannot be told. */
export const totalHeight = (wasm, at) =>
  rowHeights(wasm, at)?.reduce((sum, height) => sum + height, 0)

/** The heights of the rows from the cells' places (cellPlaces). */
function heightsOfRows({ count, of }, places) {
  if (!places) return null
  const ends = []
  of.forEach((lines, i) => lines.forEach((line, k) => (ends[line] = places[i].y[k])))
  return Array.from({ length: count }, (_, row) => ends[row + 1] - ends[row])
}

/** The cells at rows that are as tall as `heights`, to place them there (placeRows). */
function atHeights(cells, { of }, heights) {
  const ends = [0]
  // two lines at one place would be a single one, and what a cell block or the caret goes by another
  for (const height of heights) ends.push(ends[ends.length - 1] + Math.max(Math.round(height), 1))
  return cells.map((cell, i) => ({ cell, stored: cell.height, y: of[i].map((line) => ends[line]) }))
}

/**
 * The last step of an edit after which a row can only be taller, or the table was measured anew.
 * Where the engine would press the rows (isPressed) they are placed at what they draw at. In a table
 * treated as a character what is drawn is pressed already then, so its rows are put right by what
 * they ask (settleRows, with the heights before the edit). Such a table has to store the height it
 * draws at: the line it stands in goes by that. Not in a batch, like the next one.
 */
export function settleHeights(wasm, at, was = null) {
  const { cells, table } = tableCells(wasm, at)
  const heights = askedRows(cells, cellPlaces(cells))
  if (!heights) return
  const items = atHeights(cells, gridLines(cells, 'row'), heights)
  const pressed = isPressed(wasm, at, items, table?.treatAsChar)
  if (table?.treatAsChar) {
    const isLow = (cell) => spanOf(cell, 'row') === 1 && cell.height - cell.drawnHeight >= NEAR
    const total = heights.reduce((sum, height) => sum + height, 0)
    const isOff = Math.abs(total - table.tableHeight) >= NEAR
    if (pressed || cells.some(isLow)) settleRows(wasm, at, was)
    else if (isOff) standRows(wasm, at, cells, heights)
  } else if (pressed) {
    inBatch(wasm, () => placeRows(wasm, at, items))
  }
}

/** Whether a row holds no cell of its own, only ones merged over it and its neighbours. */
function hasLooseRow({ count, of }) {
  const own = new Set(of.filter(([start, end]) => end - start === 1).map(([start]) => start))
  return own.size < count
}

/**
 * The last step of an edit that leaves some text narrower, or gone, or rows lower: columns taken
 * out, cells merged across, a table turned. In a table treated as a character the engine keeps the
 * lines such text had until the file is opened again, lets no row draw lower than before, and
 * presses them all (isPressed): its rows are placed as their text and their cells ask. `was` are the
 * heights before the edit (rowHeights). In any other table a row stays too tall that lost the cell
 * it was as tall as, or that has none of its own.
 */
export function settleRows(wasm, at, was = null) {
  const { cells, table } = tableCells(wasm, at)
  if (table?.treatAsChar) {
    const asked = askedHeights(wasm, at, cells)
    if (asked) standRows(wasm, at, cells, keptRows(asked, was))
    return
  }
  const isTall = (cell) => spanOf(cell, 'row') === 1 && cell.drawnHeight - cell.height >= NEAR
  if (cells.some(isTall) || hasLooseRow(gridLines(cells, 'row'))) fillLess(wasm, at)
  settleHeights(wasm, at)
}

/**
 * Lets the rows of a table that is not treated as a character be as low as they ask: those that
 * were as tall as something that is gone, and all of them where the table stores more than they ask,
 * which the engine shares out among them.
 */
function fillLess(wasm, at) {
  measureAnew(wasm, at)
  const { cells, table } = tableCells(wasm, at)
  const drawn = rowHeights(wasm, at)
  const total = drawn?.reduce((sum, height) => sum + height, 0)
  if (!(Math.abs(total - table?.tableHeight) < NEAR)) return
  const asked = askedHeights(wasm, at, cells)
  if (asked?.some((height, row) => drawn[row] - height >= NEAR)) standRows(wasm, at, cells, asked)
}

/**
 * The heights rows ask for after an edit (`asked`), with those of the rows it did not touch as they
 * were (`was`). The engine draws a table a little lower or taller than its rows ask, to fill the
 * height the file gives it, so what tells such a row is the share most rows got of what they ask.
 */
export function keptRows(asked, was) {
  if (was?.length !== asked.length) return asked
  const shareOf = (row) => (was[row] === null ? null : was[row] / asked[row])
  const shares = asked.map((_, row) => shareOf(row)).filter((share) => share !== null)
  const alike = (a, b) => a !== null && Math.abs(a / b - 1) < 0.03
  const middle = [...shares].sort((a, b) => a - b)[Math.floor(shares.length / 2)]
  const most = shares.filter((share) => alike(share, middle)).length * 2 > shares.length
  const share = shares.length > 2 && most ? middle : (shares.find((own) => alike(own, 1)) ?? 1)
  return asked.map((height, row) => (alike(shareOf(row), share) ? was[row] : height))
}

/**
 * The block of the cells marked as targets when they fill it: every cell that starts there is one
 * and none is merged across its edge, past which the engine would cut cells as well. Or null.
 */
function targetRange(items) {
  const cells = items.map((item) => item.cell)
  const targets = items.filter((item) => item.target).map((item) => item.cell)
  const range = {
    startRow: Math.min(...targets.map((cell) => cell.row)),
    startCol: Math.min(...targets.map((cell) => cell.col)),
    endRow: Math.max(...targets.map((cell) => endOf(cell, 'row'))),
    endCol: Math.max(...targets.map((cell) => endOf(cell, 'col'))),
  }
  const filled = items.every((item) => !!item.target === holdsCell(range, item.cell))
  return filled && isRectangle(cells, range) ? range : null
}

/**
 * Cuts the target cells across into `cols` equal parts, each at least as wide as a cell can be, in
 * a batch.
 */
function splitAcross(wasm, at, items, cols, placed) {
  const { sec, ppi, ci } = at
  const range = targetRange(items)
  if (range) {
    const { startRow, startCol, endRow, endCol } = range
    checked(
      wasm.splitTableCellsInRange(sec, ppi, ci, startRow, startCol, endRow, endCol, 1, cols, true),
      'split the cells',
    )
  } else {
    // from the right: a cut moves only the columns after it
    const cells = items.filter((item) => item.target).map((item) => item.cell)
    for (const cell of cells.sort((a, b) => b.col - a.col)) {
      checked(
        wasm.splitTableCellInto(sec, ppi, ci, cell.row, cell.col, 1, cols, true, false),
        'split a cell',
      )
    }
  }
  const pieces = matchPieces(items, readCells(wasm, at), 'col', cols, 'over')
  if (!placed) return pieces
  const needs = []
  for (const { target, x, source } of items) {
    const room = cols * (source.leastWidth ?? MIN_CELL_SIZE)
    if (target && room > x[1] - x[0]) needs.push({ from: x[0], to: x[1], room })
  }
  const moved = stretchLines(
    items.flatMap((item) => item.x),
    needs,
  )
  for (const piece of pieces) {
    const [start, end] = [moved.get(piece.x[0]), moved.get(piece.x[1])]
    const part = Math.floor((end - start) / cols)
    piece.x = !piece.target
      ? [start, end]
      : [start + part * piece.over, piece.over === cols - 1 ? end : start + part * (piece.over + 1)]
  }
  // the engine puts the cuts at the same places; it is asked again when the table has to grow or
  // two cells of a column came out a unit apart (their stored widths differ), which made a sliver
  const lines = new Set(pieces.flatMap((piece) => piece.x)).size - 1
  if (needs.length > 0 || lines !== wasm.getTableDimensions(sec, ppi, ci).colCount) {
    placeColumns(wasm, at, pieces)
  }
  return pieces
}

/** Cuts the target cells down into `rows` parts, in a batch; how tall they are is the caller's. */
function cutDown(wasm, at, items, rows) {
  const { sec, ppi, ci } = at
  const starts = [
    ...new Set(items.filter((item) => item.target).map((item) => item.cell.row)),
  ].sort((a, b) => b - a)
  // from the last row: a cut moves only the rows after it
  for (const row of starts) {
    const inRow = items.filter((item) => item.cell.row === row)
    const cells = inRow.filter((item) => item.target).map((item) => item.cell)
    const first = Math.min(...cells.map((cell) => cell.col))
    const last = Math.max(...cells.map((cell) => cell.col))
    if (inRow.filter(({ cell }) => cell.col >= first && cell.col <= last).length === cells.length) {
      checked(
        wasm.splitTableCellsInRange(sec, ppi, ci, row, first, row, last, rows, 1, true),
        'split the cells',
      )
      continue
    }
    for (const cell of cells) {
      checked(
        wasm.splitTableCellInto(sec, ppi, ci, row, cell.col, rows, 1, true, false),
        'split a cell',
      )
    }
  }
  // a piece has no height of its own yet to go back to
  return matchPieces(items, readCells(wasm, at), 'row', rows, 'down').map((item) =>
    item.target ? { ...item, stored: undefined } : item,
  )
}

/**
 * How a cell's rows go to its `rows` pieces when their heights are not asked to be equal. As long
 * as it has rows enough the pieces take them whole, the first ones the more. Otherwise each takes
 * one but the last, whose row is cut into the pieces still missing: `tail`, where every one is as
 * low as its text lets it be and the last keeps what is left. `lines` are the row lines the cell
 * covers, its edges among them.
 */
export function rowsForPieces(lines, rows) {
  const own = lines.length - 1
  if (rows <= own) {
    const cuts = [lines[0]]
    let taken = 0
    for (const share of shareRows(own, rows)) cuts.push(lines[(taken += share)])
    return { cuts, tail: null }
  }
  return {
    cuts: lines.slice(0, -1),
    tail: { from: lines[own - 1], to: lines[own], parts: rows - own + 1 },
  }
}

/**
 * Every row of the table as low as it goes, one unit each, so that it draws as tall as its text.
 * All of them, not the cut ones alone: a table treated as a character that comes out up to half as
 * tall again as it says is pressed to fit (isPressed), and then nothing drawn there is true.
 */
function rankRows(pieces) {
  const order = [...new Set(pieces.flatMap((piece) => piece.y))].sort((a, b) => a - b)
  const rank = new Map(order.map((line, i) => [line, i]))
  for (const piece of pieces) piece.y = piece.y.map((line) => rank.get(line))
}

/**
 * Where the target cells' pieces go when they are cut down where the text and the rows there say
 * (rowsForPieces). How tall a text comes out is known only once it is drawn, so every row of the
 * table is first put as low as it goes (`probe`), and `settle` places the cells after that.
 */
function planDown(items, pieces, rows) {
  // every row line of the table lies at the start or the end of some cell
  const lines = [...new Set(items.flatMap((item) => item.y))].sort((a, b) => a - b)
  const plans = new Map()
  for (const { target, source, y } of items) {
    if (!target || plans.has(source)) continue
    const own = lines.filter((line) => line >= y[0] && line <= y[1])
    plans.set(source, rowsForPieces(own, rows))
  }
  // the rows to cut, each once: cells beside each other share the lines in it
  const tails = new Map()
  for (const { tail } of plans.values()) {
    if (tail) tails.set(tail.from, Math.max(tail.parts, tails.get(tail.from) ?? 0))
  }
  const place = (inTail, moved = new Map(lines.map((line) => [line, line]))) => {
    for (const piece of pieces) {
      piece.was ??= piece.y
      const plan = piece.target ? plans.get(piece.source) : null
      if (!plan) {
        piece.y = piece.was.map((line) => moved.get(line))
        continue
      }
      const { cuts, tail } = plan
      const whole = cuts.length - 1
      const cut = (k) => {
        if (k <= whole) return moved.get(cuts[k])
        return k === rows ? moved.get(tail.to) : moved.get(tail.from) + inTail(tail, k - whole)
      }
      piece.y = [cut(piece.down), cut(piece.down + 1)]
    }
  }
  return {
    probe() {
      place((_tail, k) => k)
      rankRows(pieces)
    },
    settle(drawn) {
      const heights = new Map([...tails].map(([from, parts]) => [from, Array(parts).fill(0)]))
      const needs = []
      for (const { target, source, down, cell } of pieces) {
        if (!target) continue
        const { cuts, tail } = plans.get(source)
        const text = Math.ceil(drawn.get(cell.cellIdx) ?? 0)
        const k = down - (cuts.length - 1)
        if (k < 0) {
          // whole rows, which may be too low for the text now that it has fewer of them
          needs.push({ from: cuts[down], to: cuts[down + 1], room: text })
          continue
        }
        const own = heights.get(tail.from)
        own[k] = Math.max(own[k], text, source.leastHeight ?? MIN_CELL_SIZE)
      }
      const above = (tail, k) =>
        heights
          .get(tail.from)
          .slice(0, k)
          .reduce((sum, height) => sum + height, 0)
      // the last piece takes what is left of the row, and the row grows when that is too little
      for (const { tail } of plans.values()) {
        if (tail) needs.push({ ...tail, room: above(tail, tail.parts) })
      }
      place(above, stretchLines(lines, needs))
    },
  }
}

/** How often the equal parts are placed again to make room for what is in them (equalRows). */
const EQUAL_PASSES = 8

/**
 * Makes the cells of a block equally tall down each of its columns, by the heights they draw at,
 * inside an edit operation: Hangul's 셀 높이를 같게 on a block. The block keeps its height; when a
 * text needs more than its share it grows until every share holds it, and the rows below move down.
 *
 * `items` are the cells with their places, `target` on the block's. What a picture or a table in a
 * cell needs is found by trying, while the table is not treated as a character: there the engine
 * shows what is in a cell at its full height.
 */
function equalRows(wasm, at, items, table) {
  const { sec, ppi, ci } = at
  const cells = items.map(({ source }) => source)
  const needs = neededHeights(wasm, at, cells)
  if (!needs) return false
  const texts = tallTexts(wasm, at, items, needs, table)
  const plan = equalPlan(items, texts)
  const isKnown = plan.block.every(({ source }) => texts[source.cellIdx] !== null)
  const place = (least) => {
    plan.place(least)
    inBatch(wasm, () => placeRows(wasm, at, items))
  }
  const tryHeights = () => {
    let least = plan.forTexts()
    wasm.setTableProperties(sec, ppi, ci, { treatAsChar: false })
    for (let pass = 0; pass < EQUAL_PASSES; pass += 1) {
      place(least)
      const needed = plan.needed(cellPlaces(tableCells(wasm, at).cells))
      if (needed <= Math.max(least, plan.height)) break
      least = needed
    }
    return least
  }
  const now = items.map(({ cell }) => cell)
  const least = isKnown ? plan.forTexts() : forAMoment(wasm, at, tryHeights)
  items.forEach((item, i) => (item.cell = now[i]))
  place(least)
  if (isKnown) {
    measureAnew(wasm, at)
    settleMerged(wasm, at, cells)
  } else {
    settleRows(wasm, at)
  }
  return true
}

/**
 * How tall the cells of a block have to be (by the cell's number), from what neededHeights says for
 * the tallest cell of each row (`needs`). Only for cells that may
 * need more than an equal share of the block is their own text measured, a slow thing in a long
 * document. Null for those in a row that is held up by something else than a text.
 */
function tallTexts(wasm, at, items, needs, table) {
  const cells = items.map(({ source }) => source)
  const { of, count } = gridLines(cells, 'row')
  const share = equalPlan(items)
  const texts = [...needs]
  const isTall = (item, i) => item.target && share.room([item], () => needs[i]) > share.height
  const lasts = new Set(items.flatMap((item, i) => (isTall(item, i) ? [of[i][1] - 1] : [])))
  if (lasts.size === 0) return texts
  // what the rows ask, from the cells that lie in one of them alone
  const asked = Array(count).fill(0)
  of.forEach(([first, end], i) => {
    if (end - first === 1) asked[first] = Math.max(asked[first], needs[i])
  })
  for (const last of lasts) {
    const ending = items.flatMap((item, i) => (of[i][1] - 1 === last ? [i] : []))
    const own = ending.map((i) => textHeight(wasm, at, cells[i], table))
    const above = (i) => asked.slice(of[i][0], last).reduce((sum, height) => sum + height, 0)
    const explained = Math.max(...ending.map((i, k) => (own[k] ?? 0) - above(i)))
    const heldUp = asked[last] - explained >= 2 * HWPUNIT_PER_PX
    ending.forEach((i, k) => (texts[i] = heldUp ? null : own[k]))
  }
  return texts
}

/**
 * The equal parts of a block (the targets among `items`), its cells keeping the order they have
 * now. An edge that comes within a hair of a line of the cells beside the block goes onto it, as in
 * Hangul: without that the table gets rows too thin to see.
 */
function equalPlan(items, texts = []) {
  const block = items.filter((item) => item.target)
  const outside = items.filter((item) => !item.target)
  for (const item of items) item.was ??= item.y
  const top = Math.min(...block.map((item) => item.was[0]))
  const bottom = Math.max(...block.map((item) => item.was[1]))
  const beside = [...new Set(outside.flatMap((item) => item.was))].filter(
    (line) => line > top && line < bottom,
  )
  const order = block.map((item) => item.y)
  return {
    block,
    height: bottom - top,
    /** How tall the block has to be for the texts whose height is known. */
    forTexts() {
      const known = block.filter(({ source }) => texts[source.cellIdx])
      return this.room(known, ({ source }) => texts[source.cellIdx])
    },
    /**
     * How tall it has to be for what else is in its cells (a picture, a table), from where they
     * came out (`seen`, cellPlaces). The engine makes the last row of a cell taller that does not
     * hold what is in it. So in a row that came out too tall one of the cells that end there is
     * held up, and which one is not known: the block grows by the least of them, and what is still
     * short shows the next time. None needs more than it had.
     */
    needed(seen) {
      const lines = new Map()
      for (const { cell, y } of items) {
        y.forEach((line, i) => lines.set(line, seen?.[cell.cellIdx].y[i]))
      }
      const rows = [...lines.keys()].sort((a, b) => a - b)
      const needs = rows.slice(1).map((end, i) => {
        const taller = lines.get(end) - lines.get(rows[i]) - (end - rows[i])
        const ending = block.filter((item) => item.y[1] === end && !texts[item.source.cellIdx])
        if (!(taller >= NEAR) || ending.length === 0) return 0
        const heightOf = ({ cell, was }) => {
          const [from, to] = seen[cell.cellIdx].y
          return Math.min(to - from, was[1] - was[0])
        }
        return Math.min(...ending.map((item) => this.room([item], heightOf)))
      })
      return Math.round(Math.max(0, ...needs))
    },
    /** The height of the block at which its columns hold these cells, each `heightOf` tall. */
    room: (held, heightOf) =>
      Math.max(
        0,
        ...held.map((item) => {
          const { cell } = item
          const sharing = block.filter(
            (other) => other.cell.col <= cell.col && cell.col <= endOf(other.cell, 'col'),
          )
          return heightOf(item) * sharing.length
        }),
      ),
    place(least) {
      const moved = stretchLines(
        items.flatMap((item) => item.was),
        [{ from: top, to: bottom, room: Math.max(bottom - top, least) }],
      )
      const [origin, total] = [moved.get(top), moved.get(bottom)]
      const placed = sharePlaces(
        block.map(({ cell }) => cell),
        order,
        'row',
        {
          firstLine: Math.min(...block.map((item) => item.cell.col)),
          lineEnd: Math.max(...block.map((item) => endOf(item.cell, 'col'))) + 1,
          origin,
          total,
        },
      )
      const onto = (line) =>
        line === origin || line === total
          ? line
          : (beside.find((one) => Math.abs(one - line) < SNAP) ?? line)
      block.forEach((item, i) => {
        item.y = placed[i].map(onto)
      })
      for (const item of outside) item.y = item.was.map((line) => moved.get(line))
    },
  }
}

/**
 * 줄 높이를 같게 나누기: where the pieces go when they are to be equally tall (`probe` and `settle`
 * as in planDown). The pieces of a whole block share the block's height, those of loose cells each
 * their own cell's. No piece gets lower than the text of the cell it came from needs; when the cell
 * is cut across as well (`cols`), its text runs over more lines than it did, and only the piece
 * that holds it grows, as in Hangul.
 */
function planEqual(items, pieces, rows, cols) {
  const block = targetRange(items) !== null
  for (const piece of pieces) piece.was = piece.y
  return {
    /** Every piece but the last gets a row of its own at the top of its cell. */
    probe() {
      for (const piece of pieces) {
        if (!piece.target) continue
        const [start, end] = piece.was
        piece.y = [start + piece.down, piece.down === rows - 1 ? end : start + piece.down + 1]
      }
      rankRows(pieces)
    },
    settle(drawn) {
      const texts = new Map()
      for (const { target, source, down, cell } of pieces) {
        if (!target || down === rows - 1) continue
        const text = Math.ceil(drawn.get(cell.cellIdx) ?? 0)
        const own = texts.get(source) ?? { first: 0, rest: 0 }
        if (down === 0) own.first = Math.max(own.first, text)
        else own.rest = Math.max(own.rest, text)
        texts.set(source, own)
      }
      for (const piece of pieces) {
        const [start, end] = piece.was
        const part = (end - start) / rows
        // equal parts of its own cell, which give the order down the block
        piece.y = piece.target
          ? [start + part * piece.down, start + part * (piece.down + 1)]
          : piece.was
      }
      const heightOf = ({ source }) => {
        const { first, rest } = texts.get(source)
        return cols > 1 ? rest : Math.max(first, rest)
      }
      const share = (group) => {
        const plan = equalPlan(group)
        plan.place(plan.room(plan.block, heightOf))
      }
      if (block) {
        share(pieces)
      } else {
        for (const source of texts.keys()) {
          // the pieces of the cells already done lie beside this one's, which has moved with them
          const now = pieces.map((piece) => ({ ...piece, target: piece.source === source }))
          const own = now.filter((piece) => piece.target).flatMap((piece) => piece.y)
          const place = [Math.min(...own), Math.max(...own)]
          for (const piece of now) piece.was = piece.target ? place : piece.y
          share(now)
          now.forEach((item, i) => {
            pieces[i].y = item.y
          })
        }
      }
      const needs = pieces
        .filter((piece) => piece.target && piece.down === 0)
        .map(({ source, y }) => ({ from: y[0], to: y[1], room: texts.get(source).first }))
      const moved = stretchLines(
        pieces.flatMap((piece) => piece.y),
        needs,
      )
      for (const piece of pieces) piece.y = piece.y.map((line) => moved.get(line))
    },
  }
}

/**
 * 셀 높이를 같게 on a block of cells (`inBlock` over the table's cells), inside an edit operation.
 * Every cell of the table as it is numbered now, with the number it had (`from`) and whether it is
 * one of the block's. Undefined when the cells are equal already, and then nothing was touched; null
 * when it cannot be done, and the table has to be put back.
 */
export function equalizeBlockRows(wasm, at, inBlock) {
  const { cells, table } = tableCells(wasm, at)
  const places = cellPlaces(cells)
  if (!places) return null
  const items = cells.map((cell, i) => {
    const target = inBlock(cell)
    return { cell, source: cell, target, stored: target ? undefined : cell.height, ...places[i] }
  })
  // what the rows draw at holds every text, so equal parts of that need nothing more
  const plan = equalPlan(items.map((item) => ({ ...item })))
  plan.place(0)
  if (!hasMoved(plan.block)) return undefined
  if (!equalRows(wasm, at, items, table) || !hasMoved(items)) return null
  return items.map(({ cell, source, target }) => ({
    ...cell,
    from: source.cellIdx,
    inBlock: target,
  }))
}

/** Whether any of these cells lies elsewhere than it did (`was`). */
const hasMoved = (items) =>
  items.some(({ y, was = y }) => y.some((line, i) => Math.abs(line - was[i]) >= NEAR))

/**
 * 셀 너비를 같게 on a block, inside an edit operation: the cells of each of its rows as wide as one
 * another between the block's outer edges (table-sizes.mjs equalColumns); without a `range` over
 * the whole table. As equalizeBlockRows answers.
 */
export function equalizeBlockColumns(wasm, at, range = null) {
  const { cells } = tableCells(wasm, at)
  const plan = equalColumns(cells, range)
  if (!plan?.length) return undefined
  const inBlock = new Set(
    cells.filter((cell) => !range || holdsCell(range, cell)).map((c) => c.cellIdx),
  )
  const placed = sizeColumns(wasm, at, plan)
  return placed && placed.map((cell) => ({ ...cell, inBlock: inBlock.has(cell.from) }))
}

/**
 * Draws the lines between the pieces of the split cells, in a batch: the split cell's own bottom
 * and right ones. In the table's last row or column (`last`), whose line there is the table's outer
 * one, its top and left ones.
 */
function drawBetween(wasm, at, items, looks, last, rows, cols) {
  for (const { target, source, cell, down, over } of items) {
    if (!target) continue
    const look = looks.get(source)
    const between = {
      row: lineOf(look, endOf(source, 'row') === last.row ? LOW.row : HIGH.row),
      col: lineOf(look, endOf(source, 'col') === last.col ? LOW.col : HIGH.col),
    }
    const sides = {}
    const want = (side, line) => {
      if (line && !sameLine(lineOf(look, side), line)) sides[side] = line
    }
    if (down > 0) want(LOW.row, between.row)
    if (down < rows - 1) want(HIGH.row, between.row)
    if (over > 0) want(LOW.col, between.col)
    if (over < cols - 1) want(HIGH.col, between.col)
    if (Object.keys(sides).length > 0) {
      wasm.setCellProperties(at.sec, at.ppi, at.ci, cell.cellIdx, sides)
    }
  }
}

/**
 * Splits cells into `rows` × `cols`, inside an edit operation. Widths come out equal. Heights go by
 * rowsForPieces, or with `equalHeight` every piece of the block gets the same.
 *
 * Returns the cells the pieces became, as { cellIdx, row, col, rowSpan, colSpan, from, down, over }
 * (`from` the split cell's old number).
 */
export function splitCells(wasm, at, targets, { rows, cols, equalHeight = false }) {
  const { cells, table } = tableCells(wasm, at)
  const treatAsChar = table?.treatAsChar
  const places = cellPlaces(cells)
  const chosen = new Set(targets)
  const was = heightsOfRows(gridLines(cells, 'row'), places)
  const last = { row: lineCount(cells, 'row') - 1, col: lineCount(cells, 'col') - 1 }
  const whole = cells.map((cell, i) => ({
    cell,
    source: cell,
    target: chosen.has(cell.cellIdx),
    stored: cell.height,
    over: 0,
    down: 0,
    ...places?.[i],
  }))
  const looks = new Map(
    whole.filter((item) => item.target).map(({ cell }) => [cell, cellLook(wasm, at, cell.cellIdx)]),
  )
  let items = whole
  let plan = null
  inBatch(wasm, () => {
    if (cols > 1) items = splitAcross(wasm, at, items, cols, !!places)
    const before = items
    if (rows > 1) items = cutDown(wasm, at, items, rows)
    drawBetween(wasm, at, items, looks, last, rows, cols)
    if (rows === 1 || !places) return
    plan = equalHeight ? planEqual(before, items, rows, cols) : planDown(before, items, rows)
    plan.probe()
    placeRows(wasm, at, items)
  })
  if (plan) {
    plan.settle(drawnHeights(wasm, at))
    inBatch(wasm, () => placeRows(wasm, at, items))
    const { cells: now } = tableCells(wasm, at)
    if (treatAsChar || hasLooseRow(gridLines(now, 'row'))) measureAnew(wasm, at)
  } else {
    settleHeights(wasm, at, was)
  }
  return items
    .filter((item) => item.target)
    .map(({ source, cell: { cellIdx, row, col, rowSpan, colSpan }, down, over }) => ({
      cellIdx,
      row,
      col,
      rowSpan,
      colSpan,
      from: source.cellIdx,
      down,
      over,
    }))
}

/** Whether a merged cell lies across the line before a row (axis 'row') or a column. */
export const crossesLine = (cells, axis, line) =>
  cells.some((cell) => startOf(cell, axis) < line && endOf(cell, axis) >= line)

/** Whether a cell merged downwards lies across the line above `row`: Hangul does not cut there. */
export const crossesRow = (cells, row) => crossesLine(cells, 'row', row)

/** An edge as the one of `edges` it is to the eye, or as it is. */
export function onLinesOf(edges) {
  const lines = [...new Set(edges)]
  return (edge) => lines.find((line) => Math.abs(line - edge) < NEAR) ?? edge
}

/**
 * Wraps the text of cells that got another width to it, and lets their rows be as tall as that asks.
 * Not in a batch.
 */
export function rewrapCells(wasm, at, cellIdxs) {
  if (cellIdxs.length > 0) wrapAnew(wasm, at, () => wrapCells(wasm, at, cellIdxs))
}

/**
 * Cuts a table in two above `row`, inside an edit operation: the upper one takes the table's
 * bottom line along its new edge, and each keeps only the rows and columns its cells use. `cut`
 * has the engine do it and says where the new table is, as { wasm, at }; that is returned.
 */
export function cutTable(wasm, at, row, cut) {
  const { cells, table } = tableCells(wasm, at)
  const places = cellPlaces(cells)
  const edges = edgePlaces(cells, 'row', lineCount(cells, 'row') - 1)
  const looks = edges.map((edge) => lineOf(cellLook(wasm, at, edge.source), HIGH.row))
  const upper = cells
    .map((cell, i) => ({ cell, ...places?.[i] }))
    .filter(({ cell }) => cell.row < row)
  const lower = cells
    .map((cell, i) => ({ cell, ...places?.[i] }))
    .filter(({ cell }) => cell.row >= row)
  const below = inBatch(wasm, () => {
    const made = cut()
    drawEdge(wasm, at, readCells(wasm, at), 'row', row - 1, HIGH.row, edges, looks)
    if (places) {
      settleCut(wasm, at, upper, table?.treatAsChar)
      settleCut(made.wasm, made.at, lower, table?.treatAsChar)
    }
    return made
  })
  dropUnusedLines(wasm, at)
  dropUnusedLines(below.wasm, below.at)
  return below
}

/**
 * One of the two tables a cut left, in the batch: the engine gives it the sum of the heights its
 * rows store, and one treated as a character is pressed to that where its text needs more
 * (isPressed). There its rows are placed at what they drew at before.
 */
function settleCut(wasm, at, items, treatAsChar) {
  const top = Math.min(...items.map(({ y }) => y[0]))
  const now = readCells(wasm, at)
  const placed = items.map(({ cell, y }, i) => ({
    cell: now[i],
    stored: cell.height,
    y: y.map((line) => line - top),
  }))
  if (isPressed(wasm, at, placed, treatAsChar)) placeRows(wasm, at, placed)
}

/**
 * How a table and the one `below` it, as { wasm, at }, go together: 표 붙이기. Both keep their column
 * lines, so the joined one has those of the two, and the last cells of the narrower one reach the
 * edge of the wider one, as in Hangul. A line of the lower table that is one of the upper's to the
 * eye becomes that one. `regrids` says whether the joined table has other lines than one of the two.
 * Null when they cannot be told.
 */
export function joinPlan(wasm, at, below) {
  const [upper, lower] = [
    [wasm, at],
    [below.wasm, below.at],
  ].map(([bridge, place]) => {
    const { cells, table } = tableCells(bridge, place)
    const places = cellPlaces(cells)
    if (!places) return null
    const [right, bottom] = ['x', 'y'].map((axis) => Math.max(...places.map((p) => p[axis][1])))
    return { cells, table, places, right, bottom, lines: new Set(places.flatMap(({ x }) => x)) }
  })
  if (!upper || !lower) return null
  const right = Math.max(upper.right, lower.right)
  const put = ({ places, right: own }, line, down) =>
    places.map(({ x, y }) => ({
      x: [line(x[0]), x[1] === own ? right : line(x[1])],
      y: y.map((edge) => edge + down),
    }))
  let rows = put(lower, onLinesOf(upper.lines), upper.bottom)
  // a cell narrower than what the eye tells apart
  if (rows.some(({ x }) => x[1] <= x[0])) rows = put(lower, (edge) => edge, upper.bottom)
  const spots = [...put(upper, (edge) => edge, 0), ...rows]
  const cells = [...upper.cells, ...lower.cells]
  const items = spots.map((spot, i) => ({
    ...spot,
    cell: cells[i],
    stored: cells[i].height,
    wider: Math.abs(spot.x[1] - spot.x[0] - cells[i].width),
  }))
  const lines = new Set(items.flatMap(({ x }) => x)).size
  const regrids = lines !== upper.lines.size || lines !== lower.lines.size
  return { items, regrids, treatAsChar: upper.table?.treatAsChar }
}

/**
 * Puts the cells of two tables the engine has just joined where a plan of joinPlan has them, inside
 * the same edit operation. The engine puts the lower one's column n under the upper one's column n,
 * whatever their widths, and what it writes of tables with different numbers of columns Hangul
 * reads as a single cell.
 */
export function layJoined(wasm, at, { items, regrids, treatAsChar }) {
  inBatch(wasm, () => {
    // the upper table's cells come first, then the lower one's
    readCells(wasm, at).forEach((cell, i) => (items[i].cell = cell))
    if (regrids || items.some(({ wider }) => wider >= 1)) placeColumns(wasm, at, items)
    if (isPressed(wasm, at, items, treatAsChar)) placeRows(wasm, at, items)
  })
  const wraps = items.filter(({ wider }) => wider >= NEAR).map(({ cell }) => cell.cellIdx)
  if (wraps.length > 0) {
    rewrapCells(wasm, at, wraps)
    return
  }
  // the engine wraps a merged cell to the width its columns had for a moment
  const heights = heightsOfRows(gridLines(readCells(wasm, at), 'row'), items)
  if (isTallerThan(rowHeights(wasm, at), heights)) measureAnew(wasm, at)
}
