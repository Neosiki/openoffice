/**
 * The keys that go from cell to cell and pick cells in a table, as Hancom Hangul 2024 has them:
 * Tab and Alt+arrow with the caret in a cell, and in a cell block (F5) the arrows, Tab, Home, End,
 * PageUp and PageDown, F5 and F3 for the next kind of block, F7 and F8 for a whole column or row,
 * Enter and Esc to go back to the text. Where they lead is table-grid.mjs.
 *
 * hancom-keys.mjs calls these from the studio's key handling and hands over what is its own: the
 * way to a table inside a cell or a text box, and the command that adds a row.
 */
import { bandEnds, cellAt, stepFrom } from './table-grid.mjs'
import { readCells } from './table-read.mjs'

/** The arrows as steps over the grid. */
export const ARROW_STEPS = Object.freeze({
  ArrowRight: 'next',
  ArrowLeft: 'prev',
  ArrowUp: 'up',
  ArrowDown: 'down',
})

/** The keys that move a cell block, or its end once F5 was pressed twice. */
export const BLOCK_STEPS = Object.freeze({
  ...ARROW_STEPS,
  Home: 'home',
  End: 'end',
  PageUp: 'top',
  PageDown: 'bottom',
})

const EDGE_KEYS = new Set(['Home', 'End', 'PageUp', 'PageDown'])

/** Whether a key would put a character into the text (or switch how the next ones go in). */
export function typesText(e) {
  if (e.ctrlKey || e.metaKey || e.altKey) return false
  return e.key === 'Insert' || e.key === 'Process' || e.keyCode === 229 || e.key?.length === 1
}

/**
 * Keys Hangul does nothing with in a cell block, which stays: a character, and the keys that go
 * to the edges of a line or of the document. The studio closed the block and typed into one cell.
 */
export const ignoredInBlock = (e) => EDGE_KEYS.has(e.key) || typesText(e)

export function createTableKeys(host) {
  /** The place on the grid the keys walked to, for as long as the caret stays in that cell. */
  const walked = new WeakMap()

  const tableKey = ({ at, cellPath }) =>
    JSON.stringify([
      at.sec,
      at.ppi,
      at.ci,
      (cellPath ?? []).map((step, i, path) =>
        i < path.length - 1
          ? [step.controlIndex, step.cellIndex, step.cellParaIndex]
          : step.controlIndex,
      ),
    ])

  /** The caret at the start or the end of a cell of the table. */
  function enterCell(ih, { at, cellPath }, cellIdx, where) {
    const { cursor } = ih
    cursor.clearSelection?.()
    cursor.resetPreferredX?.()
    cursor.moveToCellByIndex(at.sec, at.ppi, at.ci, cellPath, cellIdx, where)
    cursor.updateRect?.()
  }

  /**
   * The caret one step on (table-grid.mjs stepFrom): to the start of the cell after or below, to
   * the end of the text in the one before or above. False at the table's end, where the caret
   * stays; undefined when the table cannot be read.
   */
  function walkCaret(ih, step) {
    const here = host.caretTable(ih)
    if (!here) return undefined
    const cells = readCells(here.wasm, here.at)
    const own = cells[here.cellIdx]
    if (!own) return undefined
    const table = tableKey(here)
    const before = walked.get(ih)
    const place = before?.table === table && before.cellIdx === own.cellIdx ? before.place : own
    const next = stepFrom(cells, place, step)
    if (!next) return false
    const { cellIdx } = cellAt(cells, next.row, next.col)
    enterCell(ih, here, cellIdx, step === 'prev' || step === 'up' ? 'end' : 'start')
    walked.set(ih, { table, cellIdx, place: next })
    ih.selectionRenderer?.clear?.()
    ih.updateCaret?.()
    return true
  }

  /** The cell block with the cells of its table, or null when there is none. */
  function blockAt(ih) {
    const cursor = ih?.cursor
    if (!cursor?.isInCellSelectionMode?.()) return null
    const cells = cursor.getResolvedCellSelection?.()?.cells
    const focus = cursor.getCellSelectionFocus?.()
    const table = cursor.getCellTableContext?.()
    if (!cells?.length || !focus || !table) return null
    const at = { sec: table.sec, ppi: table.ppi, ci: table.ci }
    return { cursor, cells, focus, at, cellPath: table.cellPath }
  }

  /** The view over the block's moving end, which the caret does not show. */
  function showBlock(ih, block, place) {
    const { at, cellPath, cells } = block
    const cellIdx = cells.indexOf(cellAt(cells, place.row, place.col))
    try {
      const rect =
        (cellPath?.length ?? 0) > 1
          ? ih.wasm.getCursorRectByPath(
              at.sec,
              at.ppi,
              JSON.stringify([
                ...cellPath.slice(0, -1),
                { ...cellPath.at(-1), cellIndex: cellIdx, cellParaIndex: 0 },
              ]),
              0,
            )
          : ih.wasm.getCursorRectInCell(at.sec, at.ppi, at.ci, cellIdx, 0, 0)
      if (rect) ih.scrollCaretIntoView?.(rect)
    } catch {
      // a cell that is not laid out yet: the view stays where it is
    }
    ih.caret?.hide?.()
    ih.updateCellSelection?.()
  }

  /** One cell alone as the block, with the caret in it. */
  function pickCell(ih, block, place) {
    const { cursor, cells } = block
    enterCell(ih, block, cells.indexOf(cellAt(cells, place.row, place.col)), 'start')
    cursor.setCellSelectionAnchor(place.row, place.col)
    ih.emitCursorFormatState?.()
    showBlock(ih, block, place)
  }

  /** A block from one place to another, whose end the keys move. */
  function pickBlock(ih, block, anchor, focus) {
    const { cursor } = block
    cursor.setCellSelectionAnchor(anchor.row, anchor.col)
    cursor.advanceCellSelectionPhase()
    cursor.setCellSelectionFocus(focus.row, focus.col)
    showBlock(ih, block, focus)
  }

  /** An arrow, Tab, Home, End, PageUp or PageDown in a block: one cell goes, a larger one grows. */
  function moveBlock(ih, step) {
    const block = blockAt(ih)
    if (!block) return
    const { cursor, cells, focus } = block
    const next = stepFrom(cells, focus, step)
    if (!next) return
    const phase = cursor.getCellSelectionPhase()
    if (phase === 1) pickCell(ih, block, next)
    // the whole table (F5 three times) goes on as a block from its first cell
    else if (phase === 3) pickBlock(ih, block, { row: 0, col: 0 }, next)
    else {
      cursor.setCellSelectionFocus(next.row, next.col)
      showBlock(ih, block, next)
    }
  }

  /** F5 or F3 in a block: one cell, a block that grows, the whole table, and its last cell again. */
  function nextBlock(ih) {
    const block = blockAt(ih)
    if (!block) return
    const { cursor, cells, focus } = block
    if (cursor.getCellSelectionPhase() < 3) {
      cursor.advanceCellSelectionPhase()
      showBlock(ih, block, cursor.getCellSelectionFocus())
      return
    }
    const { row, col } = cellAt(cells, focus.row, focus.col)
    pickCell(ih, block, { row, col })
  }

  /** F7 (axis 'col') and F8 ('row') in a block: the whole column or row of its moving end. */
  function pickBand(ih, axis) {
    const block = blockAt(ih)
    const ends = block && bandEnds(block.cells, block.focus, axis)
    if (ends) pickBlock(ih, block, ends.anchor, ends.focus)
  }

  /** Back to the text: the caret at the start of the cell the block's moving end is on. */
  function leaveBlock(ih) {
    const block = blockAt(ih)
    ih.cursor.exitCellSelectionMode()
    ih.cellSelectionRenderer?.clear?.()
    if (block) {
      const { cells, focus } = block
      enterCell(ih, block, cells.indexOf(cellAt(cells, focus.row, focus.col)), 'start')
    }
    ih.updateCaret?.()
  }

  return { walkCaret, moveBlock, nextBlock, pickBand, leaveBlock }
}
