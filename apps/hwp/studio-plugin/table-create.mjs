/**
 * 표 만들기: a new table at the caret, as Hancom Hangul 2024 makes it (its own dialog and automation
 * looked at from outside, 2026-12-26):
 *
 * - the table has a paragraph of its own, treated as a character or not. An empty paragraph becomes
 *   it; one with text is divided at the caret, and what stands before and after stays even when
 *   that is nothing. After a table that would end the text or the cell comes an empty paragraph;
 * - 단에 맞춤 takes the width of the column or the cell, 문단에 맞춤 that of the paragraph, both less the
 *   table's outer margins, in columns of one width. A height is the whole table's, shared by its rows;
 * - it has thin black lines and no fill, breaks over pages and repeats its title rows.
 *
 * Left to itself the engine puts empty paragraphs beside the table, takes the width of the upright
 * page on one turned on its side or in columns, and the first definition with four solid lines it
 * finds in the document, however thick.
 */
import { HWPUNIT_PER_PX } from './table-sizes.mjs'
import { inBatch } from './table-structure.mjs'

/** The outer margin of a new table on each side, HWPUNIT. */
const OUTER_MARGIN = 283

/** A row with one line of 10 pt text, by which the dialog tells the height of a new table. */
export const PLAIN_ROW_HEIGHT = 1282

const THIN = Object.freeze({ type: 1, width: 1, color: '#000000' })
const PLAIN_LOOK = Object.freeze({
  borderLeft: THIN,
  borderRight: THIN,
  borderTop: THIN,
  borderBottom: THIN,
  fillType: 'none',
  diagonalSlash: 0,
  diagonalBackSlash: 0,
  centerLine: 'NONE',
})

const isPlain = (look) =>
  ['borderLeft', 'borderRight', 'borderTop', 'borderBottom'].every((side) => {
    const line = look?.[side]
    return line?.type === THIN.type && line.width === THIN.width && line.color === THIN.color
  }) &&
  look.fillType === 'none' &&
  !look.diagonalSlash &&
  !look.diagonalBackSlash &&
  (look.centerLine ?? 'NONE') === 'NONE'

/** The steps to the caret's cell, or null when the caret is in the body. */
function cellPathOf(pos) {
  if (pos.parentParaIndex === undefined) return null
  if (pos.cellPath?.length) return pos.cellPath.map((step) => ({ ...step }))
  const { controlIndex, cellIndex, cellParaIndex = 0 } = pos
  return [{ controlIndex, cellIndex, cellParaIndex }]
}

/** The same steps, to another paragraph of that cell. */
const toParagraph = (path, cellParaIndex) =>
  path.map((step, i) => (i === path.length - 1 ? { ...step, cellParaIndex } : step))

/** The width of the text column a place on a page lies in. */
function columnWidth(wasm, sec, rect) {
  const page = wasm.getPageInfo(rect?.pageIndex ?? 0)
  const columns = page.columns ?? []
  const holds = ({ x, width }) => rect?.x >= x - 1 && rect.x <= x + width + 1
  const column = columns.find(holds) ?? columns[0]
  const drawn = (column?.width ?? page.bodyRight - page.bodyLeft) * HWPUNIT_PER_PX
  // a page tells its columns to a tenth of a pixel; the definitions have them exact
  const paper = wasm.getPageDef(sec)
  const { columnCount = 1, spacing = 0 } = wasm.getColumnDef(sec)
  const body =
    (paper.landscape ? paper.height : paper.width) -
    paper.marginLeft -
    paper.marginRight -
    (paper.marginGutter ?? 0)
  const exact = [body, (body - spacing * (columnCount - 1)) / columnCount]
  return Math.floor(exact.find((width) => Math.abs(width - drawn) < 10) ?? drawn)
}

/** The width the text of the cell at the end of `path` has. */
export function cellTextWidth(wasm, sec, ppi, path) {
  const steps = JSON.stringify(path)
  const cell = wasm.getCellPropertiesByPath(sec, ppi, steps, path[path.length - 1].cellIndex)
  const margins = cell.applyInnerMargin ? cell : wasm.getTablePropertiesByPath(sec, ppi, path)
  return cell.width - margins.paddingLeft - margins.paddingRight
}

/** The width the text of the text box at the end of `path` has. Null for one of grouped objects. */
function boxTextWidth(wasm, sec, ppi, path) {
  const { controlIndex, cellIndex } = path[path.length - 1]
  const outer = path.slice(0, -1)
  const box =
    outer.length > 0
      ? wasm.getCellShapePropertiesByPath(sec, ppi, JSON.stringify(outer), controlIndex)
      : wasm.getShapeProperties(sec, ppi, controlIndex)
  const width = box.width - box.tbMarginLeft - box.tbMarginRight
  return cellIndex === 0 && width > 0 ? width : null
}

/**
 * The widths a table can fit where the caret is (HWPUNIT): the column's, the cell's or the text
 * box's, and the paragraph's within that. `rect` is where the caret is drawn. Null where the width
 * cannot be told.
 */
export function fittingWidths(wasm, pos, rect) {
  const { sectionIndex: sec, parentParaIndex: ppi } = pos
  const path = cellPathOf(pos)
  const holderWidth = pos.isTextBox ? boxTextWidth : cellTextWidth
  const all = path ? holderWidth(wasm, sec, ppi, path) : columnWidth(wasm, sec, rect)
  if (all === null) return null
  const shape = path
    ? wasm.getCellParaPropertiesAtByPath(sec, ppi, JSON.stringify(path))
    : wasm.getParaPropertiesAt(sec, pos.paragraphIndex)
  const margins = Math.max(0, shape.marginLeftPx ?? 0) + Math.max(0, shape.marginRightPx ?? 0)
  const column = Math.max(1, all - 2 * OUTER_MARGIN)
  return { column, paragraph: Math.max(1, column - Math.round(margins * HWPUNIT_PER_PX)) }
}

/** `total` in `count` whole parts that add up to it. */
const parts = (total, count) =>
  Array.from({ length: count }, (_, i) => {
    const edge = (n) => Math.round((total * n) / count)
    return Math.max(1, edge(i + 1) - edge(i))
  })

/**
 * Makes the cells' text the document's plain one (바탕글, its first style) and not the caret's: the
 * engine gives them the shapes of the paragraph the table goes into, so that one is plain while
 * `make` runs. `text` reads and writes the shapes of a paragraph.
 */
function withPlainText(wasm, text, para, make) {
  const plain = wasm.getStyleList()?.[0]
  if (!plain) return make()
  const own = text.shapes(para)
  text.setShapes(para, plain)
  const made = make()
  // the table's paragraph is the caret's still, and so is the empty one made with it
  for (const n of made.paragraphs) text.setShapes(n, own)
  return made
}

/**
 * The table in a paragraph of the body, with the paragraphs around it put right. `edit` is handed
 * the table before the document is laid out again, to say how it looks and stands.
 */
function createInBody(wasm, pos, options, edit) {
  const { sectionIndex: sec, charOffset } = pos
  const length = (para) => wasm.getParagraphLength(sec, para, true)
  const text = {
    shapes: (para) => ({
      id: wasm.getStyleAt(sec, para)?.id,
      paraShapeId: wasm.getParaPropertiesAt(sec, para).paraShapeId,
      charShapeId: wasm.getCharPropertiesAt(sec, para, 0).charShapeId,
    }),
    setShapes(para, { id, paraShapeId, charShapeId }) {
      if (id !== undefined && wasm.getStyleAt(sec, para)?.id !== id) wasm.applyStyle(sec, para, id)
      wasm.setParaShapeId(sec, para, paraShapeId)
      wasm.setCharShapeId(sec, para, 0, length(para), charShapeId)
    },
  }
  let para = pos.paragraphIndex
  if (length(para) > 0) {
    // not in the batch: the engine lays the text after a paragraph divided in one out wrong
    wasm.splitParagraph(sec, para, charOffset)
    wasm.splitParagraph(sec, para, length(para))
    para += 1
  }
  return inBatch(wasm, () => {
    const { paraIdx, controlIdx } = withPlainText(wasm, text, para, () => {
      const made = wasm.createTableEx({ sectionIdx: sec, paraIdx: para, charOffset: 0, ...options })
      if (!made?.ok) throw new Error('the engine made no table')
      const after = made.paraIdx + 1
      // every table gets an empty paragraph after it; only one that ends the text needs it
      const spare = after + 1 < wasm.getParagraphCount(sec)
      if (spare) wasm.doc?.deleteParagraph?.(sec, after)
      return { ...made, paragraphs: spare ? [made.paraIdx] : [made.paraIdx, after] }
    })
    edit({
      look: () => wasm.getCellProperties(sec, paraIdx, controlIdx, 0),
      change: (props) => wasm.setTableProperties(sec, paraIdx, controlIdx, props),
    })
    const cellPath = [{ controlIndex: controlIdx, cellIndex: 0, cellParaIndex: 0 }]
    const cell = { ...cellPath[0], cellPath }
    return {
      sectionIndex: sec,
      paragraphIndex: 0,
      charOffset: 0,
      parentParaIndex: paraIdx,
      ...cell,
    }
  })
}

/**
 * Takes out the empty paragraph the engine leaves after a table in a cell, also where another
 * follows; true when it did. There is no call for that: the two are joined, and the text keeps its
 * own style and shape.
 */
function dropSpareInCell(wasm, sec, ppi, at, spare) {
  const next = spare + 1
  if (next >= wasm.getCellParagraphCountByPath(sec, ppi, at(0))) return false
  wasm.mergeParagraphInCellByPath(sec, ppi, at(next))
  return true
}

/** The same in a paragraph of a cell or a text box, at whatever depth. */
function createInCell(wasm, pos, path, options, edit) {
  const { sectionIndex: sec, parentParaIndex: ppi, charOffset } = pos
  const at = (para) => JSON.stringify(toParagraph(path, para))
  const length = (para) => wasm.getCellParagraphLengthByPath(sec, ppi, at(para), true)
  const text = {
    shapes: (para) => ({
      id: wasm.getCellStyleAtByPath(sec, ppi, at(para))?.id,
      paraShapeId: wasm.getCellParaPropertiesAtByPath(sec, ppi, at(para)).paraShapeId,
      charShapeId: wasm.getCellCharPropertiesAtByPath(sec, ppi, at(para), 0).charShapeId,
    }),
    setShapes(para, { id, paraShapeId, charShapeId }) {
      if (id !== undefined && wasm.getCellStyleAtByPath(sec, ppi, at(para))?.id !== id) {
        wasm.applyCellStyleByPath(sec, ppi, at(para), id)
      }
      wasm.setCellParaShapeIdByPath(sec, ppi, at(para), paraShapeId)
      wasm.setCharShapeIdInCellByPath(sec, ppi, at(para), 0, length(para), charShapeId)
    },
  }
  let para = path[path.length - 1].cellParaIndex
  if (length(para) > 0) {
    wasm.splitParagraphInCellByPath(sec, ppi, at(para), charOffset)
    wasm.splitParagraphInCellByPath(sec, ppi, at(para), length(para))
    para += 1
  }
  // one by one: in a batch the engine gives the row around the table another height
  const { cellPath } = withPlainText(wasm, text, para, () => {
    const table = wasm.createTableInCellByPath(sec, ppi, toParagraph(path, para), 0, options)
    if (!table?.ok) throw new Error('the engine made no table')
    const spare = dropSpareInCell(wasm, sec, ppi, at, table.cellParaIdx + 1)
    const paragraphs = spare ? [table.cellParaIdx] : [table.cellParaIdx, table.cellParaIdx + 1]
    return { ...table, paragraphs }
  })
  edit({
    look: () => wasm.getCellPropertiesByPath(sec, ppi, JSON.stringify(cellPath), 0),
    change: (props) => wasm.setTablePropertiesByPath(sec, ppi, cellPath, props),
  })
  const { paragraphIndex } = pos
  const cell = { ...cellPath[0], cellPath }
  return { sectionIndex: sec, paragraphIndex, charOffset: 0, parentParaIndex: ppi, ...cell }
}

/**
 * Makes the table, inside an edit operation, and says where the caret goes: into its first cell.
 * `spec` is { rows, cols, treatAsChar, width, height, fitsParagraph }: the whole width, the whole
 * height (null for one line to a row) and whether the width was the paragraph's.
 */
export function createTableAt(wasm, pos, spec) {
  const { rows, cols, treatAsChar = false, width, height = null, fitsParagraph = false } = spec
  const path = cellPathOf(pos)
  const options = {
    rowCount: rows,
    colCount: cols,
    // in the body the engine would put it into the caret's line, with rows that cannot get lower
    treatAsChar: treatAsChar && path !== null,
    colWidths: Array(cols).fill(Math.max(1, Math.floor(width / cols))),
    ...(height !== null && { rowHeights: parts(height, rows) }),
  }
  const edit = (table) =>
    table.change({
      ...(treatAsChar && !options.treatAsChar && { treatAsChar: true }),
      pageBreak: 2,
      repeatHeader: true,
      restrictInPage: true,
      horzRelTo: fitsParagraph ? 'Para' : 'Column',
      ...(!isPlain(table.look()) && PLAIN_LOOK),
    })
  return path
    ? createInCell(wasm, pos, path, options, edit)
    : createInBody(wasm, pos, options, edit)
}
