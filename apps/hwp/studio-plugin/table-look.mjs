/**
 * The lines, the fill and the diagonals of cells, as 셀 테두리/배경 shows and changes them.
 *
 * Hancom Hangul 2024 (looked at from outside, 2026-12-26: its own dialog on blocks of real forms
 * and on a table with a different line on every place, the results read back):
 *
 * - a block has six kinds of edges, its four outer ones and the inner ones down and across; one
 *   cell has the four. The dialog shows the first line along each;
 * - a kind of line, a width and a colour are shown when all those edges share it, and are empty
 *   otherwise. What is empty, and what nobody chose, is not written: choosing a width alone keeps
 *   every place's own kind and colour, and an edge without a line stays without one;
 * - only the edges whose buttons are down change. The cell beyond an outer edge takes the same
 *   choice into its own line there, unless it is merged past the block: then it keeps its line;
 * - a fill leaves the lines alone, and the diagonals leave both.
 *
 * 하나의 셀처럼 적용 draws over a block as if it were one cell (the engine's cell zone).
 */
import { cellLines, rangeOf } from './table-grid.mjs'
import { readCells } from './table-read.mjs'
import { cellLook, inBatch, lineOf, sameLine } from './table-structure.mjs'

/** The kinds of lines by the engine's number, with their names. */
export const LINE_TYPES = Object.freeze([
  [0, '없음', 'None'],
  [1, '실선', 'Solid'],
  [2, '파선', 'Dashes'],
  [3, '점선', 'Dots'],
  [4, '일점쇄선', 'Dash-dot'],
  [5, '이점쇄선', 'Dash-dot-dot'],
  [6, '긴 파선', 'Long dashes'],
  [7, '원형 점선', 'Round dots'],
  [8, '이중 실선', 'Double'],
  [9, '얇고 굵은 이중선', 'Thin and thick'],
  [10, '굵고 얇은 이중선', 'Thick and thin'],
  [11, '얇고 굵고 얇은 삼중선', 'Thin, thick, thin'],
])

/** The widths in millimetres; the engine counts them from 0. */
export const LINE_WIDTHS = Object.freeze([
  0.1, 0.12, 0.15, 0.2, 0.25, 0.3, 0.4, 0.5, 0.6, 0.7, 1, 1.5, 2, 3, 4, 5,
])

/** The hatches of a fill; −1 is none. */
export const HATCHES = Object.freeze([
  [-1, '없음', 'None'],
  [0, '가로줄', 'Horizontal'],
  [1, '세로줄', 'Vertical'],
  [2, '역대각선', 'Falling'],
  [3, '대각선', 'Rising'],
  [4, '격자', 'Grid'],
  [5, '대각선 격자', 'Diagonal grid'],
])

/** The edges a dialog can choose from: the outer four, then the inner ones down and across. */
export const EDGES = Object.freeze(['left', 'right', 'top', 'bottom', 'down', 'across'])
export const OUTER = EDGES.slice(0, 4)
export const INNER = EDGES.slice(4)

/** What all of them are, or null when they differ (or there are none). */
export function shared(values) {
  const [first] = values
  return values.length > 0 && values.every((value) => value === first) ? first : null
}

/** The outer edges with the side a cell lies on them with, and the side of a cell facing that. */
const SIDES = Object.freeze({
  right: { side: 'borderRight', facing: 'borderLeft', inner: 'down', axis: 'col', end: 1, step: 1 },
  bottom: {
    side: 'borderBottom',
    facing: 'borderTop',
    inner: 'across',
    axis: 'row',
    end: 1,
    step: 1,
  },
  left: { side: 'borderLeft', facing: 'borderRight', inner: 'down', axis: 'col', end: 0, step: -1 },
  top: {
    side: 'borderTop',
    facing: 'borderBottom',
    inner: 'across',
    axis: 'row',
    end: 0,
    step: -1,
  },
})
const OPPOSITE = Object.freeze({ left: 'right', right: 'left', top: 'bottom', bottom: 'top' })

const known = new WeakMap()

/** Gives the cells beyond an edge of a cell, each once: none at the table's own edge. */
function neighboursIn(all) {
  if (!known.has(all)) known.set(all, readNeighbours(all))
  return known.get(all)
}

function readNeighbours(all) {
  const over = new Map()
  for (const cell of all) {
    const [top, bottom] = cellLines(cell, 'row')
    const [left, right] = cellLines(cell, 'col')
    for (let row = top; row <= bottom; row += 1) {
      for (let col = left; col <= right; col += 1) over.set(`${row},${col}`, cell)
    }
  }
  return (cell, edge) => {
    const { axis, end, step } = SIDES[edge]
    const line = cellLines(cell, axis)[end] + step
    const [from, to] = cellLines(cell, axis === 'col' ? 'row' : 'col')
    const found = new Set()
    for (let cross = from; cross <= to; cross += 1) {
      const next = over.get(axis === 'col' ? `${cross},${line}` : `${line},${cross}`)
      if (next) found.add(next)
    }
    return [...found]
  }
}

/**
 * The sides of the cells of a block by the edge they lie on: edge → [{ cell, side }]. A side with
 * a cell of the block beyond it is an inner one, any other an outer one, so a block that a merged
 * cell sticks out of, or with a cell left out, has its edge where it ends. `all` are the table's
 * cells, `cells` those of the block.
 */
export function edgesOf(all, cells) {
  const held = new Set(cells.map((cell) => cell.cellIdx))
  const beyond = neighboursIn(all)
  const edges = new Map(EDGES.map((edge) => [edge, []]))
  const inOrder = [...cells].sort((a, b) => a.row - b.row || a.col - b.col)
  for (const cell of inOrder) {
    for (const [edge, { side, inner }] of Object.entries(SIDES)) {
      const within = beyond(cell, edge).some((next) => held.has(next.cellIdx))
      edges.get(within ? inner : edge).push({ cell, side })
    }
  }
  return edges
}

const colorOf = (value) => (typeof value === 'string' ? value.toLowerCase() : null)

/**
 * A side as a line. A place without one often stores white: drawn from that, a line that is put
 * there by its kind alone cannot be seen, as happens in Hangul. Such a place counts as black.
 */
const asLine = (line) => ({
  type: line?.type ?? 0,
  width: line?.width ?? 1,
  color: line?.type || colorOf(line?.color) !== '#ffffff' ? (line?.color ?? '#000000') : '#000000',
})

/** One line with what was chosen (`choice`: type, width, color; null or absent is not chosen). */
export function changedLine(line, choice) {
  const own = asLine(line)
  return {
    type: choice.type ?? own.type,
    width: choice.width ?? own.width,
    color: choice.color ?? own.color,
  }
}

/**
 * What the dialog opens with for these cells: the line seen on each edge there is, what those
 * lines share, the fill and the diagonals. What the cells do not share is null. Forms often keep a
 * line on one of the two cells it lies between, so an edge without one shows the neighbour's.
 */
export function readLook(wasm, at, cells) {
  const looks = new Map(cells.map((cell) => [cell.cellIdx, cellLook(wasm, at, cell.cellIdx)]))
  const all = readCells(wasm, at)
  const lines = {}
  for (const [edge, sides] of edgesOf(all, cells)) {
    if (sides.length === 0) continue
    const [{ cell, side }] = sides
    const own = lineOf(looks.get(cell.cellIdx), side)
    const [beyond] = own?.type ? [] : facingSides(all, cells, [edge])
    const other = beyond && lineOf(cellLook(wasm, at, beyond.cell.cellIdx), beyond.side)
    lines[edge] = asLine(own?.type || !other?.type ? own : other)
  }
  const each = [...looks.values()]
  return {
    lines,
    line: commonLine(Object.values(lines)),
    fill: fillOf(each),
    diagonal: diagonalOf(each),
  }
}

/** The kind, the width and the colour that lines share, each null when they do not. */
export const commonLine = (lines) => ({
  type: shared(lines.map((line) => line.type)),
  width: shared(lines.map((line) => line.width)),
  color: shared(lines.map((line) => colorOf(line.color))),
})

/** The fill cells share: `kind` is 'none', 'solid', 'gradient' or 'image', null when they differ. */
export function fillOf(looks) {
  const kind = shared(looks.map((look) => look.fillType ?? 'none'))
  const solid = looks.filter((look) => look.fillType === 'solid')
  // what a colour starts from where there is none, as in Hangul
  if (solid.length === 0) return { kind, face: '#ffffff', hatch: -1, hatchColor: '#000000' }
  return {
    kind,
    face: shared(solid.map((look) => colorOf(look.fillColor))),
    hatch: shared(solid.map((look) => (look.patternType >= 0 ? look.patternType : -1))),
    hatchColor: shared(solid.map((look) => colorOf(look.patternColor))),
  }
}

/** The diagonals cells share. `falling` is \ and `rising` is /, as the engine's three bits. */
export function diagonalOf(looks) {
  const drawn = looks.filter(
    (look) => look.diagonalSlash || look.diagonalBackSlash || centerOf(look) !== 'NONE',
  )
  return {
    falling: shared(looks.map((look) => look.diagonalBackSlash ?? 0)),
    rising: shared(looks.map((look) => look.diagonalSlash ?? 0)),
    center: shared(looks.map(centerOf)),
    // a cell without a diagonal says nothing about the line of one
    line:
      drawn.length > 0
        ? {
            type: shared(drawn.map((look) => look.diagonalLine)),
            width: shared(drawn.map((look) => look.diagonalWidth)),
            color: shared(drawn.map((look) => colorOf(look.diagonalColor))),
          }
        : { type: 1, width: 0, color: '#000000' },
  }
}

const centerOf = (look) => look.centerLine ?? 'NONE'

/**
 * The properties for the engine of what was chosen in the background tab: `kind` 'none' or
 * 'solid', and for a solid one the parts that were chosen. Null when there is nothing to write.
 */
export function fillProps({ kind, face, hatch, hatchColor }) {
  if (kind === 'none') return { fillType: 'none' }
  if (kind !== 'solid') return null
  return {
    fillType: 'solid',
    ...(face !== null && { fillColor: face }),
    ...(hatch !== null && { patternType: hatch }),
    ...(hatchColor !== null && { patternColor: hatchColor }),
  }
}

/**
 * The properties of the diagonals: `falling`, `rising` and `center` as they are to be, null where
 * a cell keeps its own, with their line. A centre line and diagonals leave each other out, as in
 * Hangul.
 */
export function diagonalProps({ falling, rising, center, line }) {
  const props = {
    ...(falling !== null && { diagonalBackSlash: falling }),
    ...(rising !== null && { diagonalSlash: rising }),
    ...(center !== null && { centerLine: center }),
    ...(line?.type != null && { diagonalLine: line.type }),
    ...(line?.width != null && { diagonalWidth: line.width }),
    ...(line?.color != null && { diagonalColor: line.color }),
  }
  if (center !== null && center !== 'NONE') {
    Object.assign(props, { diagonalSlash: 0, diagonalBackSlash: 0 })
  } else if (falling || rising) {
    props.centerLine = 'NONE'
  }
  return props
}

/**
 * The cells beyond the pressed outer edges of a block, with the side that faces it: [{ cell, side }].
 * Only those that lie along the block from end to end; one merged past it is left out.
 */
export function facingSides(all, cells, pressed) {
  const held = new Set(cells.map((cell) => cell.cellIdx))
  const beyond = neighboursIn(all)
  return pressed.flatMap((edge) => {
    if (!SIDES[edge]) return []
    const found = new Set(cells.flatMap((cell) => beyond(cell, edge)))
    return [...found]
      .filter(
        (cell) =>
          !held.has(cell.cellIdx) &&
          beyond(cell, OPPOSITE[edge]).every((next) => held.has(next.cellIdx)),
      )
      .map((cell) => ({ cell, side: SIDES[edge].facing }))
  })
}

/**
 * What is to be written into the cells: `lines`, what was chosen for each edge ({ left: { type,
 * width, color }, … }, see changedLine), and `props` (fillProps, diagonalProps) into every one of
 * them. Only cells in which something changes are in it, so what is left alone keeps its own
 * definition in the file. Null when nothing changes.
 */
export function planLook(wasm, at, cells, { lines = {}, props = {} }) {
  const all = readCells(wasm, at)
  const had = new Map(all.map((cell) => [cell.cellIdx, cellLook(wasm, at, cell.cellIdx)]))
  const changes = new Map()
  const change = (cell) => {
    if (!changes.has(cell.cellIdx)) changes.set(cell.cellIdx, {})
    return changes.get(cell.cellIdx)
  }
  if (Object.keys(props).length > 0) for (const cell of cells) Object.assign(change(cell), props)
  const edges = edgesOf(all, cells)
  for (const [edge, line] of Object.entries(lines)) {
    for (const { cell, side } of [...(edges.get(edge) ?? []), ...facingSides(all, cells, [edge])]) {
      const own = lineOf(had.get(cell.cellIdx), side)
      const next = changedLine(own, line)
      // a width or a colour on a place without a line shows nothing
      if (own && (sameLine(own, next) || (own.type === 0 && next.type === 0))) continue
      change(cell)[side] = next
    }
  }
  return changes.size > 0 ? { had, changes } : null
}

/**
 * Writes a plan of planLook, inside an edit operation. The engine gives a line written on one side
 * to the neighbour's side as well, whatever that had and however far it reaches. So every cell is
 * worked out from the definition it had, and at the end each one, the neighbours too, is given its
 * own by number.
 */
export function drawLook(wasm, at, { had, changes }) {
  const { sec, ppi, ci } = at
  inBatch(wasm, () => {
    const wanted = new Map([...had].map(([cellIdx, look]) => [cellIdx, look.borderFillId]))
    for (const [cellIdx, own] of changes) {
      const { borderFillId } = had.get(cellIdx)
      wasm.setCellProperties(sec, ppi, ci, cellIdx, {
        ...(borderFillId && { borderFillId }),
        ...own,
      })
      wanted.set(cellIdx, cellLook(wasm, at, cellIdx).borderFillId)
    }
    for (const [cellIdx, borderFillId] of wanted) {
      if (!borderFillId || cellLook(wasm, at, cellIdx).borderFillId === borderFillId) continue
      wasm.setCellProperties(sec, ppi, ci, cellIdx, { borderFillId })
    }
  })
}

/**
 * The look a zone over a block has now, or null when there is none: 하나의 셀처럼 적용 draws there.
 * The engine tells a covered cell's look with the zone's over it, and its own beside that.
 */
export function readZone(wasm, at, cells) {
  const { sec, ppi, ci } = at
  const seen = wasm.getCellProperties(sec, ppi, ci, cells[0].cellIdx)
  const own = cellLook(wasm, at, cells[0].cellIdx)
  if (!seen?.borderFillId || seen.borderFillId === own.borderFillId) return null
  return seen
}

/** What the dialog opens with for a block taken as one cell: the zone's look, or none at all. */
export function readZoneLook(wasm, at, cells) {
  const zone = readZone(wasm, at, cells) ?? {}
  const lines = Object.fromEntries(
    OUTER.map((edge) => [edge, asLine(lineOf(zone, ZONE_SIDE[edge]))]),
  )
  return {
    lines,
    line: commonLine(Object.values(lines)),
    fill: fillOf([zone]),
    diagonal: diagonalOf([zone]),
  }
}

/** The same of a table's own border and fill (getTableProperties). */
export function readTableLook(table) {
  const lines = Object.fromEntries(
    OUTER.map((edge) => [edge, asLine(lineOf(table, ZONE_SIDE[edge]))]),
  )
  return { lines, line: commonLine(Object.values(lines)), fill: fillOf([table]) }
}

const ZONE_SIDE = Object.freeze({
  left: 'borderLeft',
  right: 'borderRight',
  top: 'borderTop',
  bottom: 'borderBottom',
})

/**
 * 하나의 셀처럼 적용: the lines on the outer edges of the block, its fill and its diagonals, as the
 * properties of one zone over it. The cells keep their own beneath, as in Hangul. Null for nothing.
 */
export function planZone(wasm, at, cells, { lines = {}, props = {} }) {
  const zone = readZone(wasm, at, cells)
  const sides = {}
  for (const [edge, line] of Object.entries(lines)) {
    const side = ZONE_SIDE[edge]
    if (side) sides[side] = changedLine(zone ? lineOf(zone, side) : null, line)
  }
  if (Object.keys(sides).length === 0 && Object.keys(props).length === 0) return null
  // a new zone starts from nothing; left to itself the engine draws thin lines round it
  const none = { type: 0, width: 0, color: '#000000' }
  const start = zone
    ? { borderFillId: zone.borderFillId }
    : Object.fromEntries(Object.values(ZONE_SIDE).map((side) => [side, none]))
  return { range: rangeOf(cells), props: { ...start, ...sides, ...props } }
}

/** Writes a plan of planZone, inside an edit operation. */
export function drawZone(wasm, { sec, ppi, ci }, { range, props }) {
  wasm.setCellZoneProperties(sec, ppi, ci, range, props)
}
