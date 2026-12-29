/**
 * 표 뒤집기: a table mirrored, turned round, or with its rows and columns exchanged.
 *
 * Hancom Hangul 2024 does it six ways (its own dialog tried on a table that is alike on no two
 * sides, the results read back, 2026-12-26). In all of them
 *
 * - every cell goes to its new place with its text, merged as it was, with its lines on the sides
 *   they come to lie on and its diagonals and centre lines turned with it;
 * - title cells stay title cells wherever they go;
 * - margins stay on their sides, unless 여백 뒤집기 is ticked: then the cells' own and the table's
 *   turn too.
 *
 * One thing is not followed. Where rows become columns Hangul makes a column as wide as its row
 * stored to be tall, and a table with plain rows ends up with columns 4 mm wide. Here the table
 * keeps its width and its new columns share it equally.
 */
import { tableCells, tablePropsAt } from './table-read.mjs'
import { MIN_CELL_SIZE } from './table-sizes.mjs'
import {
  cellLook,
  cellPlaces,
  gridLines,
  inBatch,
  lineOf,
  measureAnew,
  placeColumns,
  placeRows,
  sameLine,
  settleHeights,
  settleRows,
  wrapCells,
} from './table-structure.mjs'

/**
 * What each way does: `turn` exchanges rows and columns, `over` puts left to right and `down` top
 * to bottom, in that order.
 */
export const FLIPS = Object.freeze({
  rows: { turn: false, over: false, down: true },
  cols: { turn: false, over: true, down: false },
  both: { turn: true, over: false, down: false },
  left: { turn: true, over: false, down: true },
  half: { turn: false, over: true, down: true },
  right: { turn: true, over: true, down: false },
})

/** Four sides, [left, right, top, bottom], where they are after a flip. */
export function turnedSides([left, right, top, bottom], { turn, over, down }) {
  const [l, r, t, b] = turn ? [top, bottom, left, right] : [left, right, top, bottom]
  return [...(over ? [r, l] : [l, r]), ...(down ? [b, t] : [t, b])]
}

/**
 * Where each cell lies after a flip: `x` and `y`, [start, end] in HWPUNIT, for `cells` that lie at
 * `places` now (table-structure.mjs cellPlaces).
 */
export function flippedPlaces(cells, places, { turn, over, down }) {
  let spots = places.map(({ x, y }) => ({ x, y }))
  if (turn) {
    const width = Math.max(...places.map(({ x }) => x[1]))
    const [rows, cols] = [gridLines(cells, 'row'), gridLines(cells, 'col')]
    const across = (line) => Math.round((width * line) / rows.count)
    // a row of the new table is as tall as the tallest of the old one was made
    const heights = cells.filter((_, i) => rows.of[i][1] - rows.of[i][0] === 1).map((c) => c.height)
    const tall = Math.max(MIN_CELL_SIZE, ...heights)
    spots = cells.map((_, i) => ({ x: rows.of[i].map(across), y: cols.of[i].map((n) => n * tall) }))
  }
  const [right, bottom] = ['x', 'y'].map((axis) => Math.max(...spots.map((spot) => spot[axis][1])))
  const mirrored = ([start, end], size) => [size - end, size - start]
  return spots.map(({ x, y }) => ({
    x: over ? mirrored(x, right) : x,
    y: down ? mirrored(y, bottom) : y,
  }))
}

const BORDERS = ['borderLeft', 'borderRight', 'borderTop', 'borderBottom']
const PADDINGS = ['paddingLeft', 'paddingRight', 'paddingTop', 'paddingBottom']
const named = (names, values) => Object.fromEntries(names.map((name, i) => [name, values[i]]))

/** What a cell's look becomes, or null when it is the same after the flip. */
export function turnedLook(look, flip) {
  const lines = BORDERS.map((side) => lineOf(look, side))
  const turned = turnedSides(lines, flip)
  const { diagonalSlash: rising, diagonalBackSlash: falling, centerLine: center } = look
  const change = {}
  if (lines.some((line, i) => line && !sameLine(line, turned[i]))) {
    Object.assign(change, named(BORDERS, turned))
  }
  // a mirror makes a falling line of a rising one; turned upside down as well it rises again
  if (flip.over !== flip.down && (rising || falling) && rising !== falling) {
    Object.assign(change, { diagonalSlash: falling, diagonalBackSlash: rising })
  }
  const other = { VERTICAL: 'HORIZONTAL', HORIZONTAL: 'VERTICAL' }[center]
  if (flip.turn && other) change.centerLine = other
  return Object.keys(change).length > 0 ? change : null
}

/**
 * Gives every cell its lines and diagonals turned, in the batch. Cells with one definition get one
 * again. The engine hands a line written on a side to the cell beside it, so all of them are given
 * theirs by number at the end.
 */
function turnLooks(wasm, { sec, ppi, ci }, cells, flip) {
  const at = { sec, ppi, ci }
  const idOf = (cellIdx) => cellLook(wasm, at, cellIdx).borderFillId
  const turned = new Map()
  const wanted = cells.map(({ cellIdx }) => {
    const look = cellLook(wasm, at, cellIdx)
    return { cellIdx, look, id: look.borderFillId }
  })
  for (const { cellIdx, look, id } of wanted) {
    if (!id || turned.has(id)) continue
    const change = turnedLook(look, flip)
    if (change) wasm.setCellProperties(sec, ppi, ci, cellIdx, { borderFillId: id, ...change })
    turned.set(id, change ? idOf(cellIdx) : id)
  }
  for (const { cellIdx, id } of wanted) {
    const borderFillId = turned.get(id)
    if (borderFillId && idOf(cellIdx) !== borderFillId) {
      wasm.setCellProperties(sec, ppi, ci, cellIdx, { borderFillId })
    }
  }
}

/** 여백 뒤집기: the margins of the cells that have their own, and the table's, in the batch. */
function turnMargins(wasm, { sec, ppi, ci }, cells, flip) {
  const turned = (props) => {
    const sides = PADDINGS.map((side) => props[side])
    const next = turnedSides(sides, flip)
    return next.some((size, i) => size !== sides[i]) ? named(PADDINGS, next) : null
  }
  for (const { cellIdx } of cells) {
    const props = wasm.getCellProperties(sec, ppi, ci, cellIdx)
    const change = props.applyInnerMargin ? turned(props) : null
    if (change) wasm.setCellProperties(sec, ppi, ci, cellIdx, { applyInnerMargin: true, ...change })
  }
  const change = turned(tablePropsAt(wasm, { sec, ppi, ci }) ?? {})
  if (change) wasm.setTableProperties(sec, ppi, ci, change)
}

/** Whether a border over several cells as one (하나의 셀처럼 적용) lies on the table. */
export function hasZones(wasm, { sec, ppi, ci }, cells) {
  if (typeof wasm.getCellOwnProperties !== 'function') return false
  return cells.some(({ cellIdx }) => {
    const seen = wasm.getCellProperties(sec, ppi, ci, cellIdx).borderFillId
    return seen !== cellLook(wasm, { sec, ppi, ci }, cellIdx).borderFillId
  })
}

/**
 * Flips a table, inside an edit operation, one of the FLIPS ways and with its `margins` when asked.
 * Returns each cell's number now by the one it had, or null when the places cannot be told.
 */
export function flipTable(wasm, at, way, { margins = false } = {}) {
  const flip = FLIPS[way]
  const { cells, table } = tableCells(wasm, at)
  const places = cellPlaces(cells)
  if (!places) return null
  const spots = flippedPlaces(cells, places, flip)
  const items = cells.map((cell, i) => ({ cell, ...spots[i], from: cell.cellIdx }))
  if (!flip.turn) items.forEach((item, i) => (item.stored = cells[i].height))
  inBatch(wasm, () => {
    if (flip.turn || flip.over) placeColumns(wasm, at, items)
    if (flip.turn || flip.down) placeRows(wasm, at, items)
    const placed = items.map(({ cell }) => cell)
    if (flip.turn) {
      wrapCells(
        wasm,
        at,
        placed.map(({ cellIdx }) => cellIdx),
      )
    }
    turnLooks(wasm, at, placed, flip)
    if (margins) turnMargins(wasm, at, placed, flip)
  })
  if (flip.turn && table?.treatAsChar) settleRows(wasm, at)
  else if (flip.turn || flip.down) measureAnew(wasm, at)
  // what the text asks at its new width can be more than the rows were placed at
  if (flip.turn && !table?.treatAsChar) settleHeights(wasm, at)
  return new Map(items.map(({ from, cell }) => [from, cell.cellIdx]))
}
