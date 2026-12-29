/**
 * What the table commands read of a table from the engine: its cells, the sizes they store, how
 * tall they draw, and the room their margins need. A table inside a cell or a text box is read
 * the same way through the services that reach it (nestedTableCommand in hancom-keys.mjs).
 */
import { HWPUNIT_PER_PX, MIN_CELL_SIZE, leastCellWidth } from './table-sizes.mjs'

/** What the bridge of a table inside a cell or a text box is told by: it names the table under this. */
export const INNER_TABLE = Symbol('ieum inner table')

/** The steps to a paragraph of a cell of the table `at` names, by way of the cells it lies in. */
export function pathToCell(wasm, { ci }, cellIndex, cellParaIndex = 0) {
  const inner = wasm[INNER_TABLE]?.path ?? [{ controlIndex: ci }]
  const { controlIndex } = inner[inner.length - 1]
  return [...inner.slice(0, -1), { controlIndex, cellIndex, cellParaIndex }]
}

/** The table's cells with their numbers: row, col, rowSpan, colSpan. */
export function readCells(wasm, { sec, ppi, ci }) {
  const { cellCount } = wasm.getTableDimensions(sec, ppi, ci)
  return Array.from({ length: cellCount }, (_, cellIdx) => {
    const { row, col, rowSpan, colSpan } = wasm.getCellInfo(sec, ppi, ci, cellIdx)
    return { cellIdx, row, col, rowSpan, colSpan }
  })
}

const pageOf = (box) => box.pageIndex ?? 0

/**
 * The drawn boxes of the table's cells. Asked without a page the engine lays out every page before
 * the table's to look for it, about a second in a long document; `at.page`, a page the table is on,
 * makes it look there and on the pages around it.
 */
function tableBoxes(wasm, { sec, ppi, ci, page }) {
  // the bridge of a table inside a cell goes by its path already
  if (wasm[INNER_TABLE]) return wasm.getTableCellBboxes(sec, ppi, ci)
  const boxesFrom = (from) => wasm.getTableCellBboxes(sec, ppi, ci, from > 0 ? from : undefined)
  let boxes = []
  if (Number.isInteger(page) && page > 0) {
    boxes = boxesFrom(page)
    // back over the pages before, as long as the table is on the one asked from
    for (let from = page; from > 0 && boxes.some((box) => pageOf(box) <= from);) {
      from -= 1
      boxes = boxesFrom(from)
    }
  }
  return boxes.length > 0 ? boxes : boxesFrom(0)
}

/**
 * How tall each cell draws (HWPUNIT, cellIdx → height). A cell split over pages has a box on each,
 * and they add up; a title row drawn again on every page counts once. The two are told apart by
 * where the cell ended on the page before: only one that reaches the end of the table's part there
 * goes on.
 */
export function drawnHeights(wasm, at) {
  const pages = new Map()
  for (const box of tableBoxes(wasm, at)) {
    const page = pageOf(box)
    if (!pages.has(page)) pages.set(page, [])
    pages.get(page).push(box)
  }
  const drawn = new Map()
  const ended = new Set()
  for (const page of [...pages.keys()].sort((a, b) => a - b)) {
    const boxes = pages.get(page)
    const bottom = Math.max(...boxes.map((box) => box.y + box.h))
    for (const box of boxes) {
      if (ended.has(box.cellIdx)) continue
      drawn.set(box.cellIdx, (drawn.get(box.cellIdx) ?? 0) + box.h * HWPUNIT_PER_PX)
      if (box.y + box.h < bottom - 1) ended.add(box.cellIdx)
    }
  }
  return drawn
}

/** The margins a cell uses: its own when it has them (`applyInnerMargin`), the table's otherwise. */
const marginsOf = (props, table) => (props?.applyInnerMargin ? props : table)

/**
 * The least width of a cell (table-sizes.mjs), from the margins it uses. Undefined when the
 * table's margins cannot be read.
 */
export function leastWidthOf(props, table) {
  const from = marginsOf(props, table)
  if (!Number.isFinite(from?.paddingLeft) || !Number.isFinite(from?.paddingRight)) return undefined
  return leastCellWidth(from.paddingLeft, from.paddingRight)
}

/** What a cell stores at the least: its top and bottom margins, no lower than the engine's own. */
export function leastHeightOf(props, table) {
  const from = marginsOf(props, table)
  const sum = Math.max(0, from?.paddingTop ?? 0) + Math.max(0, from?.paddingBottom ?? 0)
  return Math.max(MIN_CELL_SIZE, sum)
}

/**
 * How tall a cell has to be for its text (HWPUNIT), told by where a caret stands at the beginning
 * and at the end of it. Null where that does not tell it: for text that is written downwards or
 * goes on on the next page. A picture or a table in the cell is not seen.
 */
export function textHeight(wasm, { sec, ppi, ci }, { cellIdx }, table) {
  try {
    const props = wasm.getCellProperties(sec, ppi, ci, cellIdx)
    if (props.textDirection) return null
    const para = wasm.getCellParagraphCount(sec, ppi, ci, cellIdx) - 1
    const length = wasm.getCellParagraphLength(sec, ppi, ci, cellIdx, para)
    const first = wasm.getCursorRectInCell(sec, ppi, ci, cellIdx, 0, 0)
    const last = wasm.getCursorRectInCell(sec, ppi, ci, cellIdx, para, length)
    if (first.pageIndex !== last.pageIndex) return null
    const { paddingTop = 0, paddingBottom = 0 } = marginsOf(props, table) ?? {}
    const text = (last.y + last.height - first.y) * HWPUNIT_PER_PX
    return Math.round(text + Math.max(0, paddingTop) + Math.max(0, paddingBottom))
  } catch {
    return null
  }
}

/** The table's own properties, or null where the engine does not give them. */
export function tablePropsAt(wasm, at) {
  try {
    return wasm.getTableProperties(at.sec, at.ppi, at.ci)
  } catch {
    return null
  }
}

/**
 * The table's cells with their stored sizes, least sizes and how tall each draws (HWPUNIT), and the
 * table's own properties. `at` names the table (sec, ppi, ci) and may name a page it is on.
 */
export function tableCells(wasm, at) {
  const dims = wasm.getTableDimensions(at.sec, at.ppi, at.ci)
  const table = tablePropsAt(wasm, at)
  let drawn = new Map()
  try {
    drawn = drawnHeights(wasm, at)
  } catch {
    // an engine without the query: the stored heights still answer
  }
  const cells = []
  for (let i = 0; i < dims.cellCount; i += 1) {
    const info = wasm.getCellInfo(at.sec, at.ppi, at.ci, i)
    const props = wasm.getCellProperties(at.sec, at.ppi, at.ci, i)
    const seen = drawn.get(i)
    cells.push({
      cellIdx: i,
      row: info.row,
      col: info.col,
      rowSpan: info.rowSpan,
      colSpan: info.colSpan,
      width: props.width,
      height: props.height,
      leastWidth: leastWidthOf(props, table),
      leastHeight: leastHeightOf(props, table),
      // a box is told to a tenth of a pixel, the stored height exactly
      drawnHeight:
        seen !== undefined && Math.abs(seen - props.height) < HWPUNIT_PER_PX / 2
          ? props.height
          : seen && Math.round(seen),
    })
  }
  return { dims, cells, table }
}
