/**
 * 셀 붙이기: copied cells put into a table, inside an edit operation.
 *
 * Cells copied from a table of Hangul, here or in Hancom's program, go in as Hancom Hangul 2024 puts
 * them (its own automation with a clipboard apart from the user's, 2026-12-26):
 *
 * - 위쪽·아래쪽에 끼워 넣기: every copied row becomes a row with its own widths, height, lines and
 *   fill. The table has the column lines of both then, and the last cells of the narrower of the
 *   two reach the edge of the wider one, as in 표 붙이기 (joinPlan);
 * - 왼쪽·오른쪽에 끼워 넣기: the copied columns keep their widths. Their rows go beside the table's one
 *   by one, and the last row of the one that has fewer reaches down to the end;
 * - neither is done where a merged cell lies across the place;
 * - 덮어쓰기: the cells take the copied contents with their character and paragraph shapes, and the
 *   copied lines, fill and margins. 내용만 덮어쓰기 leaves them their own. No cell changes its size,
 *   and what falls outside the table is dropped.
 *
 * Where cells are merged Hangul overwrites by the order the cells start in a row, which can put one
 * into another column. Here each goes as many cells to the right and down as it has beside and above.
 *
 * The clipboard's HTML leaves out much of what a cell holds (blank paragraphs, the spacing and the
 * width of letters, pictures), but the engine hands all of it on from one place of a document to
 * another. So the copied cells stand as a table after the last paragraph of the section while the
 * edit lasts (layDown), and their contents are taken from there.
 *
 * Cells copied elsewhere (a spreadsheet) have no look a table should take. Only their text goes in,
 * cell under cell, and new rows and columns are the table's own (insertLinesBeside).
 */
import { cellTextWidth } from './table-create.mjs'
import { cellAt } from './table-grid.mjs'
import { pathToCell, readCells, tableCells } from './table-read.mjs'
import { MIN_CELL_SIZE } from './table-sizes.mjs'
import {
  NEAR,
  cellLook,
  cellPlaces,
  crossesLine,
  emptyCell,
  gridLines,
  inBatch,
  insertLinesBeside,
  onLinesOf,
  placeColumns,
  placeRows,
  rewrapCells,
  rowHeights,
  settleHeights,
  settleRows,
  stretchLines,
} from './table-structure.mjs'

const lineAfter = ({ row, rowSpan, col, colSpan }, axis) =>
  axis === 'row' ? row + Math.max(1, rowSpan) : col + Math.max(1, colSpan)
const lineBeside = (cell, axis, before) =>
  before ? (axis === 'row' ? cell.row : cell.col) : lineAfter(cell, axis)
const last = (list) => list[list.length - 1]

const checked = (result, what) => {
  if (result?.ok === false) throw new Error(`failed to ${what}`)
  return result
}

// ── What was copied ────────────────────────────────────────────────────────────

/** The size of a copied row or column nothing tells. */
const UNKNOWN_SIZE = 1000

/**
 * Where the column lines of copied cells lie, from 0, or their row lines, and the lines each lies
 * between. Lines none of them starts or ends on are left out, as in Hangul.
 */
function copiedLines(cells, axis) {
  const { count, of } = gridLines(cells, axis)
  const sized = cells
    .map((cell, i) => ({ of: of[i], size: axis === 'row' ? cell.height : cell.width }))
    .filter(({ size }) => size > 0)
    .sort((a, b) => a.of[1] - a.of[0] - (b.of[1] - b.of[0]))
  const at = [0]
  for (let pass = 0; pass < count; pass += 1) {
    for (const { of: lines, size } of sized) {
      const [start, end] = lines.map((line) => at[line])
      if (start !== undefined && end === undefined) at[lines[1]] = start + size
      else if (start === undefined && end !== undefined) at[lines[0]] = end - size
    }
  }
  for (let line = 1; line <= count; line += 1) {
    if (!(at[line] > at[line - 1])) at[line] = at[line - 1] + UNKNOWN_SIZE
  }
  return { at, of }
}

/**
 * Copied cells ({ row, col, rowSpan, colSpan, width, height, … }) on a grid of their own: `rows` and
 * `cols` are where its lines lie, and each cell has the lines it lies between in place of its row
 * and column. `all` has the row lines with those no cell starts or ends on.
 */
function copiedGrid(cells) {
  const [rows, cols] = ['row', 'col'].map((axis) => copiedLines(cells, axis))
  const all = cells.map((cell) => [cell.row, lineAfter(cell, 'row')])
  return {
    rows: rows.at,
    cols: cols.at,
    all: { count: Math.max(...all.map(([, end]) => end)), of: all },
    cells: cells.map((cell, i) => ({ ...cell, row: rows.of[i], col: cols.of[i] })),
  }
}

/** What else a copied cell brings where it takes a new place or the one of another, as in Hangul. */
const LOOK_KEYS = [
  'borderFillId',
  'applyInnerMargin',
  'paddingLeft',
  'paddingRight',
  'paddingTop',
  'paddingBottom',
  'verticalAlign',
  'textDirection',
  'isHeader',
  'cellProtect',
  'editableInForm',
]

/** The cells of the table laid down in a paragraph, with their sizes and looks, or null without one. */
function cellsLaid(wasm, at) {
  try {
    return readCells(wasm, at).map((cell) => {
      const props = cellLook(wasm, at, cell.cellIdx)
      const look = Object.fromEntries(
        LOOK_KEYS.filter((key) => props[key] !== undefined).map((key) => [key, props[key]]),
      )
      const { width, height, fieldName } = props
      return { ...cell, width, height, look, fieldName }
    })
  } catch {
    // no table in that paragraph
    return null
  }
}

/**
 * Gives cells the looks their HTML tells of. The engine draws a line in the cells on both sides of
 * it, Hangul in the one alone, so they get their own back after those beside them.
 */
function drawLooks(wasm, { sec, ppi, ci }, looks) {
  const own = looks.map(({ cellIdx, look }) => {
    if (Object.keys(look).length > 0) wasm.setCellProperties(sec, ppi, ci, cellIdx, look)
    return [cellIdx, cellLook(wasm, { sec, ppi, ci }, cellIdx).borderFillId]
  })
  for (const [cellIdx, borderFillId] of own) {
    if (borderFillId === undefined) continue
    wasm.setCellProperties(sec, ppi, ci, cellIdx, { borderFillId })
  }
}

/**
 * Lays copied cells down as a table after the last paragraph of a section, inside a batch.
 * `copied` is { cells, ways }: the cells the clipboard's HTML tells of (cellTableFromHtml), and how
 * a document can take them, best first: `paste(wasm, sec, para)` into an empty paragraph, and
 * `whole` when they come with their own looks and sizes. Null when no way makes these cells;
 * otherwise where the table is (`at`), whether it has the sizes its `grid` tells (`whole`),
 * `take(source, at, cellIdx)`, which puts the contents of one of its cells into a cell of a table, and
 * `takeAway(at)`, which has to be the last step of the batch, for the table that was edited.
 */
function layDown(wasm, sec, copied) {
  const from = wasm.getParagraphCount(sec)
  const drop = () => {
    for (let para = wasm.getParagraphCount(sec) - 1; para >= from; para -= 1) {
      wasm.doc.deleteParagraph(sec, para)
    }
  }
  const told = copiedGrid(copied.cells)
  const same = (a, b) => ['row', 'col'].every((axis) => a[axis].every((n, i) => n === b[axis][i]))
  for (const { whole, paste } of copied.ways) {
    wasm.doc.insertParagraph(sec, from)
    try {
      paste(wasm, sec, from)
    } catch {
      // the next way
    }
    for (let ppi = from; ppi < wasm.getParagraphCount(sec); ppi += 1) {
      const at = { sec, ppi, ci: 0 }
      let laid = cellsLaid(wasm, at)
      if (!laid) continue
      const there = copiedGrid(laid).cells
      const known = told.cells.map((cell) => ({
        ...cell,
        cellIdx: there.find((one) => same(one, cell))?.cellIdx,
      }))
      if (known.some(({ cellIdx }) => cellIdx === undefined)) break
      if (!whole) {
        drawLooks(wasm, at, known)
        const drawn = cellsLaid(wasm, at)
        laid = known.map(({ cellIdx, width, height, hole }) => ({
          ...drawn[cellIdx],
          width: width || drawn[cellIdx].width,
          height: height || MIN_CELL_SIZE,
          hole,
        }))
      }
      return {
        at,
        whole,
        // what is pasted from HTML comes without the rows no cell starts or ends on
        grid: { ...copiedGrid(laid), ...(!whole && { all: told.all }) },
        take: (source, target, cellIdx) =>
          takeContent(wasm, [sec, ppi, 0, source.cellIdx], target, cellIdx),
        takeAway({ ppi: para, ci }) {
          if (whole) keepCopy(wasm, at)
          drop()
          // with paragraphs gone in a batch the engine measures them alone anew at its end, and not
          // the table that was edited, unless something of that is set once more
          wasm.setTableProperties(sec, para, ci, {})
        },
      }
    }
    drop()
  }
  return null
}

/** The engine's clipboard, which the contents went through one by one, holds the cells again. */
function keepCopy(wasm, { sec, ppi, ci }) {
  const { rowCount, colCount } = wasm.getTableDimensions(sec, ppi, ci)
  const path = JSON.stringify([{ controlIndex: ci, cellIndex: 0, cellParaIndex: 0 }])
  wasm.copyTableCellRangeByPath(sec, ppi, path, 0, 0, rowCount - 1, colCount - 1)
}

// ── Contents ───────────────────────────────────────────────────────────────────

/** Text in place of what a cell held, its lines as paragraphs. */
export function writeText(wasm, at, cellIdx, text) {
  const { sec, ppi } = at
  const paragraph = (n) => JSON.stringify(pathToCell(wasm, at, cellIdx, n))
  emptyCell(wasm, sec, ppi, pathToCell(wasm, at, cellIdx))
  const lines = text.split('\n')
  lines.forEach((line, i) => {
    if (i > 0) wasm.splitParagraphInCellByPath(sec, ppi, paragraph(i - 1), lines[i - 1].length)
    if (line) wasm.insertTextInCellByPath(sec, ppi, paragraph(i), 0, line)
  })
}

/**
 * What a cell of a body table (`from`: [sec, ppi, ci, cellIdx]) holds in place of what a cell of
 * the table `at` names does. The engine writes the first paragraph into the one that is there, which
 * keeps its style and shape, so that one gets them first.
 */
function takeContent(wasm, from, at, cellIdx) {
  const { sec, ppi } = at
  const path = pathToCell(wasm, at, cellIdx)
  const first = JSON.stringify(path)
  emptyCell(wasm, sec, ppi, path)
  const style = wasm.getCellStyleAt(...from, 0)?.id
  if (style !== undefined && wasm.getCellStyleAtByPath(sec, ppi, first)?.id !== style) {
    wasm.applyCellStyleByPath(sec, ppi, first, style)
  }
  const { paraShapeId } = wasm.getCellParaPropertiesAt(...from, 0)
  wasm.setCellParaShapeIdByPath(sec, ppi, first, paraShapeId)
  const end = wasm.getCellParagraphCount(...from) - 1
  wasm.copySelectionInCell(...from, 0, 0, end, wasm.getCellParagraphLength(...from, end))
  wasm.pasteInternalInCellByPath(sec, ppi, first, 0)
  if (wasm.getCellParagraphLength(...from, 0) > 0) return
  // the letters that will be typed into an empty paragraph
  const { charShapeId } = wasm.getCellCharPropertiesAt(...from, 0, 0)
  if (charShapeId !== undefined) {
    wasm.setCharShapeIdInCellByPath(sec, ppi, first, 0, 0, charShapeId)
  }
}

/** Gives a cell the look of a copied one. */
const setLook = (wasm, { sec, ppi, ci }, cellIdx, look) =>
  wasm.setCellProperties(sec, ppi, ci, cellIdx, look)

// ── New rows and columns ───────────────────────────────────────────────────────

/** Whether copied rows (axis 'row') or columns can go in before or after a cell. */
export const hasRoomBeside = (wasm, at, cell, axis, before) =>
  !crossesLine(readCells(wasm, at), axis, lineBeside(cell, axis, before))

/**
 * Where the row lines of a table (`lines`) lie once copied columns are beside it: the copied rows
 * (`between`: the lines each cell lies between, `count` of them) go to the table's one by one, and
 * every cell has room for its height.
 */
function linesBeside(lines, cells, between, count) {
  const own = lines.length - 1
  const from = lines[own - 1]
  const more = Array.from({ length: Math.max(0, count - own) + 1 }, (_, i) => from + i + 1)
  const all = count > own ? [...lines.slice(0, own), ...more] : lines
  const needs = [
    // the table's last row, which reaches down over the ones it did not have
    { from, to: last(all), room: lines[own] - from },
    ...all.slice(1).map((line, i) => ({ from: all[i], to: line, room: MIN_CELL_SIZE })),
    ...cells.map(({ height }, i) => {
      const [start, end] = between[i]
      return { from: all[start], to: end === count ? last(all) : all[end], room: height }
    }),
  ]
  const moved = stretchLines(all, needs)
  return all.map((line) => moved.get(line))
}

/** Where every cell lies once copied rows are in at a line: the table's own and the copied ones. */
function spotsWithRows(places, grid, copied, line) {
  const edge = Math.max(...places.map(({ x }) => x[1]))
  const right = Math.max(edge, last(copied.cols))
  const starts = places.findIndex((_, i) => grid.row[i][0] === line)
  const top = starts >= 0 ? places[starts].y[0] : Math.max(...places.map(({ y }) => y[1]))
  const onTable = onLinesOf(places.flatMap(({ x }) => x))
  const put = (move) =>
    copied.cells.map(({ row, col }) => ({
      x: [
        move(copied.cols[col[0]]),
        col[1] === copied.cols.length - 1 ? right : move(copied.cols[col[1]]),
      ],
      y: row.map((n) => top + copied.rows[n]),
    }))
  const near = put(onTable)
  return {
    old: places.map(({ x, y }, i) => ({
      x: [x[0], x[1] === edge ? right : x[1]],
      y: y.map((n) => (grid.row[i][0] >= line ? n + last(copied.rows) : n)),
    })),
    // a cell narrower than what the eye tells apart keeps its place
    fresh: near.some(({ x }) => x[1] <= x[0]) ? put((n) => n) : near,
  }
}

/** The same with copied columns, whose rows are `between` those lines, `count` of them. */
function spotsWithColumns(places, grid, copied, line, { between, count }) {
  const starts = places.findIndex((_, i) => grid.col[i][0] === line)
  const left = starts >= 0 ? places[starts].x[0] : Math.max(...places.map(({ x }) => x[1]))
  const lines = []
  places.forEach(({ y }, i) => grid.row[i].forEach((n, k) => (lines[n] = y[k])))
  const rows = linesBeside(lines, copied.cells, between, count)
  const down = ([from, to], end) => [rows[from], to === end ? last(rows) : rows[to]]
  return {
    old: places.map(({ x }, i) => ({
      x: x.map((n) => (grid.col[i][0] >= line ? n + last(copied.cols) : n)),
      y: down(grid.row[i], lines.length - 1),
    })),
    fresh: copied.cells.map(({ col }, i) => ({
      x: col.map((n) => left + copied.cols[n]),
      y: down(between[i], count),
    })),
  }
}

/**
 * Cells for the copied ones at a line of the table, in a batch: one row or column goes in, is made a
 * single cell, and that is split into as many as were copied. They are put in their places after
 * this. Returns them in the copied ones' order, and the table's own in the order they had.
 */
function makeCells(wasm, { sec, ppi, ci }, count, { axis, line, before }, copied) {
  const at = { sec, ppi, ci }
  const isRow = axis === 'row'
  // on the grid of the copied cells alone, whatever rows of the table they come to lie beside
  const [rows, cols] = [copied.rows.length - 1, copied.cols.length - 1]
  const beside = before ? line : line - 1
  if (isRow) checked(wasm.insertTableRow(sec, ppi, ci, beside, !before), 'insert a row')
  else checked(wasm.insertTableColumn(sec, ppi, ci, beside, !before), 'insert a column')
  const made = readCells(wasm, at).filter((cell) => (isRow ? cell.row : cell.col) === line)
  if (made.length > 1) {
    const far = Math.max(...made.map((cell) => lineAfter(cell, isRow ? 'col' : 'row'))) - 1
    const range = isRow ? [line, 0, line, far] : [0, line, far, line]
    checked(wasm.mergeTableCells(sec, ppi, ci, ...range), 'make one cell')
  }
  if (rows * cols > 1) {
    const [row, col] = isRow ? [line, 0] : [0, line]
    const split = wasm.splitTableCellInto(sec, ppi, ci, row, col, rows, cols, true, false)
    checked(split, 'split the new cell')
  }
  const isNew = ({ row, col }) =>
    isRow ? row >= line && row < line + rows : col >= line && col < line + cols
  const units = readCells(wasm, at)
    .filter(isNew)
    .sort((a, b) => a.row - b.row || a.col - b.col)
  if (units.length !== rows * cols) throw new Error('the new cells cannot be told')
  for (const { row, col } of copied.cells) {
    const [first, end] = [units[row[0] * cols + col[0]], units[(row[1] - 1) * cols + col[1] - 1]]
    if (first === end) continue
    const to = [lineAfter(end, 'row') - 1, lineAfter(end, 'col') - 1]
    checked(wasm.mergeTableCells(sec, ppi, ci, first.row, first.col, ...to), 'merge new cells')
  }
  const now = readCells(wasm, at)
  const old = now.filter((cell) => !isNew(cell))
  if (old.length !== count) throw new Error('the cells of the table cannot be told')
  const fresh = copied.cells.map(({ row, col }) => {
    const unit = units[row[0] * cols + col[0]]
    return cellAt(now, unit.row, unit.col)
  })
  return { old, fresh }
}

/**
 * Puts copied cells (layDown) in as new rows (axis 'row') or columns before or after a cell. Returns
 * the number each cell of the table has now by the one it had, or null when a merged cell lies
 * across the place (hasRoomBeside), the places of the cells cannot be told or the copied cells
 * cannot be laid down; the table is as it was then.
 */
export function insertCopied(wasm, at, cell, axis, before, copied) {
  const { cells } = tableCells(wasm, at)
  const line = lineBeside(cell, axis, before)
  const places = cellPlaces(cells)
  if (!places || crossesLine(cells, axis, line)) return null
  const { count, of } = gridLines(cells, 'row')
  const grid = { row: of, col: gridLines(cells, 'col').of }
  const heights = axis === 'row' ? rowHeights(wasm, at) : null
  let items = null
  inBatch(wasm, () => {
    const laid = layDown(wasm, at.sec, copied)
    if (!laid) return
    const source = laid.grid
    // Hangul leaves the unused lines of the copied rows out only when the table has not that many
    const rows =
      source.all.count <= count
        ? { between: source.all.of, count: source.all.count }
        : { between: source.cells.map(({ row }) => row), count: source.rows.length - 1 }
    const spots =
      axis === 'row'
        ? spotsWithRows(places, grid, source, line)
        : spotsWithColumns(places, grid, source, line, rows)
    const made = makeCells(wasm, at, cells.length, { axis, line, before }, source)
    items = [
      ...cells.map(({ cellIdx, height, width }, i) => {
        const { x, y } = spots.old[i]
        const wraps = Math.abs(x[1] - x[0] - width) >= NEAR
        return { cell: made.old[i], from: cellIdx, stored: height, was: places[i].y, x, y, wraps }
      }),
      ...source.cells.map((one, i) => ({
        cell: made.fresh[i],
        source: one,
        target: true,
        ...spots.fresh[i],
      })),
    ]
    placeColumns(wasm, at, items)
    placeRows(wasm, at, items)
    // how tall the new rows are is not known
    heights?.splice(line, 0, ...Array(source.rows.length - 1).fill(null))
    for (const { cell: made, source: one } of items.filter((item) => item.source)) {
      const { look, fieldName } = one
      setLook(wasm, at, made.cellIdx, fieldName ? { ...look, fieldName } : look)
      laid.take(one, at, made.cellIdx)
    }
    laid.takeAway(at)
  })
  if (!items) return null
  settleHeights(wasm, at, heights)
  const own = items.filter(({ source }) => !source)
  rewrapCells(
    wasm,
    at,
    own.filter(({ wraps }) => wraps).map((item) => item.cell.cellIdx),
  )
  return new Map(own.map((item) => [item.from, item.cell.cellIdx]))
}

// ── Over the cells that are there ──────────────────────────────────────────────

/** The cell `steps` cells to the right (axis 'col') of one or down from it; undefined past the edge. */
function cellFrom(cells, start, axis, steps) {
  let cell = start
  for (let i = 0; i < steps && cell; i += 1) {
    const next = lineAfter(cell, axis)
    cell = axis === 'col' ? cellAt(cells, cell.row, next) : cellAt(cells, next, cell.col)
  }
  return cell
}

/**
 * The cell each copied one goes over, the first over `start`: as many cells to the right and down
 * from there as it has beside and above it. { target, source } each, and how many have none.
 */
function pairsFrom(cells, start, copied) {
  const lies = ([from, to], line) => from <= line && line < to
  const pairs = new Map()
  let outside = 0
  for (const source of copied) {
    const { row, col, hole } = source
    if (hole) continue
    const across = copied.filter((one) => lies(one.row, row[0]) && one.col[0] < col[0])
    const above = copied.filter((one) => lies(one.col, col[0]) && one.row[0] < row[0])
    const beside = cellFrom(cells, start, 'col', across.length)
    const target = cellFrom(cells, beside, 'row', above.length)
    if (target && !pairs.has(target.cellIdx)) pairs.set(target.cellIdx, { target, source })
    else outside += 1
  }
  return { pairs: [...pairs.values()], outside }
}

/**
 * Copied cells (layDown) over the table's, the first over `cell`: their contents, and with `look`
 * their lines, fill and margins. One copied cell goes over every cell of `each`, where given, and
 * none goes over what `skips` tells. Returns how many had no cell to go to, or null when the copied
 * cells cannot be laid down; the table is as it was then.
 */
export function overwriteCells(wasm, at, cell, copied, { look = false, each, skips } = {}) {
  const cells = readCells(wasm, at)
  let outside = null
  inBatch(wasm, () => {
    const laid = layDown(wasm, at.sec, copied)
    if (!laid) return
    const sources = laid.grid.cells
    const found =
      each && sources.length === 1
        ? { pairs: each.map((target) => ({ target, source: sources[0] })), outside: 0 }
        : pairsFrom(cells, cellAt(cells, cell.row, cell.col), sources)
    const pairs = found.pairs.filter(({ target }) => !skips?.(target))
    outside = found.outside
    for (const { target, source } of pairs) {
      if (look) setLook(wasm, at, target.cellIdx, source.look)
      laid.take(source, at, target.cellIdx)
    }
    laid.takeAway(at)
  })
  if (outside !== null) settleRows(wasm, at)
  return outside
}

// ── As a table of their own ─────────────────────────────────────────────────────

/** The outer margin of a table copied cells make, HWPUNIT (Hangul 2024, measured). */
const PASTED_MARGIN = 141

/**
 * How such a table stands in the text, as in Hangul: like a new one, on lines of its own at the
 * left, wherever the table the cells are from does (over the text, at a place on the paper). Only
 * 글자처럼 취급 is kept.
 */
export const PASTED_TABLE = Object.freeze({
  outerLeft: PASTED_MARGIN,
  outerRight: PASTED_MARGIN,
  outerTop: PASTED_MARGIN,
  outerBottom: PASTED_MARGIN,
  textWrap: 'TopAndBottom',
  horzRelTo: 'Column',
  horzAlign: 'Left',
  horzOffset: 0,
  vertRelTo: 'Para',
  vertAlign: 'Top',
  vertOffset: 0,
})

/** Gives a table laid down from HTML the sizes that tells of, no wider than `room` where it tells none. */
function sizeLaid(wasm, { at, grid }, room) {
  const width = last(grid.cols)
  const scale = room > 0 && width > room ? room / width : 1
  const cols = []
  for (const line of grid.cols) {
    const least = cols.length > 0 ? last(cols) + MIN_CELL_SIZE : 0
    cols.push(Math.max(least, Math.round(line * scale)))
  }
  const items = grid.cells.map(({ cellIdx, row, col }) => ({
    cell: { cellIdx, row: row[0], col: col[0] },
    target: true,
    x: col.map((n) => cols[n]),
    y: row.map((n) => grid.rows[n]),
  }))
  placeColumns(wasm, at, items)
  placeRows(wasm, at, items)
}

/**
 * 셀 안에 표로 넣기: copied cells in a cell as a table, among the letters of a paragraph and at
 * their own widths. False when they cannot be laid down; the cell is as it was then.
 */
export function nestCopied(wasm, at, { cellIndex, cellParaIndex = 0, charOffset = 0 }, copied) {
  const { sec, ppi } = at
  const path = pathToCell(wasm, at, cellIndex, cellParaIndex)
  const inner = cellTextWidth(wasm, sec, ppi, path) - 2 * PASTED_MARGIN
  let done = false
  inBatch(wasm, () => {
    const laid = layDown(wasm, sec, copied)
    if (!laid) return
    if (!laid.whole) sizeLaid(wasm, laid, copied.cells.every(({ width }) => width) ? 0 : inner)
    wasm.setTableProperties(sec, laid.at.ppi, laid.at.ci, {
      ...PASTED_TABLE,
      // it breaks over pages and repeats its title rows, which HTML does not tell
      ...(!laid.whole && { pageBreak: 2, repeatHeader: true }),
    })
    wasm.copyControl(sec, laid.at.ppi, laid.at.ci)
    wasm.pasteInternalInCellByPath(sec, ppi, JSON.stringify(path), charOffset)
    laid.takeAway(at)
    done = true
  })
  if (done) settleRows(wasm, at)
  return done
}

// ── Cells copied elsewhere ─────────────────────────────────────────────────────

/** Whether two places are two cells of the table, to be merged. */
function mergeOver(wasm, { sec, ppi, ci }, from, to) {
  const cells = readCells(wasm, { sec, ppi, ci })
  const isCell = ({ row, col }) => cells.some((cell) => cell.row === row && cell.col === col)
  if (!isCell(from) || !isCell(to)) return
  try {
    wasm.mergeTableCells(sec, ppi, ci, from.row, from.col, to.row, to.col)
  } catch {
    // a merge the engine refuses leaves the new cells as they are
  }
}

/**
 * Writes values (`grid`, rows of texts; null where a merged copied cell reached) over the cells from
 * a place on. A merged cell takes the value of its first place. Returns how many fell outside.
 */
function writeValues(wasm, at, grid, row, col) {
  const cells = readCells(wasm, at)
  const numbers = new Map(cells.map((cell) => [`${cell.row},${cell.col}`, cell.cellIdx]))
  const [rows, cols] = ['row', 'col'].map((axis) =>
    Math.max(...cells.map((cell) => lineAfter(cell, axis))),
  )
  let outside = 0
  grid.forEach((values, down) =>
    values.forEach((value, across) => {
      if (value === null) return
      if (row + down >= rows || col + across >= cols) {
        outside += 1
        return
      }
      const cellIdx = numbers.get(`${row + down},${col + across}`)
      if (cellIdx !== undefined) writeText(wasm, at, cellIdx, value)
    }),
  )
  return outside
}

export function overwriteValues(wasm, at, cell, grid) {
  const outside = inBatch(wasm, () => writeValues(wasm, at, grid, cell.row, cell.col))
  settleRows(wasm, at)
  return outside
}

/**
 * New rows or columns of the table's own beside a cell for as many as were copied, filled from the
 * first column (row) on. The last value reaches over the rest of each. Returns the line the first is
 * on and how many values fell outside.
 */
export function insertValues(wasm, at, cell, axis, before, grid) {
  const isRow = axis === 'row'
  const [rows, cols] = [grid.length, grid[0].length]
  const line = insertLinesBeside(wasm, at, cell, axis, before, isRow ? rows : cols)
  const outside = inBatch(wasm, () => {
    const cells = readCells(wasm, at)
    const far = Math.max(...cells.map((one) => lineAfter(one, isRow ? 'col' : 'row'))) - 1
    for (let i = 0; i < (isRow ? rows : cols); i += 1) {
      const place = (cross) =>
        isRow ? { row: line + i, col: cross } : { row: cross, col: line + i }
      const least = (isRow ? cols : rows) - 1
      if (least < far) mergeOver(wasm, at, place(least), place(far))
    }
    return writeValues(wasm, at, grid, isRow ? line : 0, isRow ? 0 : line)
  })
  settleHeights(wasm, at)
  return { line, outside }
}
