/**
 * 표 만들기, 줄/칸 추가하기 and 지우기, 셀 나누기 and 합치기, 표 나누기 and 붙이기, 표 뒤집기 and what the two big
 * dialogs change, and 셀 붙이기, as commands: what the caret or the cell block names, the edit
 * (table-create.mjs, table-structure.mjs, table-flip.mjs, table-paste.mjs, table-look.mjs) as one
 * undo step, and where the caret and the block are after it. The caret and the block go where Hancom
 * Hangul 2024 leaves them.
 *
 * Hangul puts rows in and takes them out at one cell only; with a block of several cells its
 * commands are off. Here they work on the whole block (issue #1036).
 *
 * `host` is hancom-keys.mjs: its messages, its language and its answer to whether the table can be
 * reached. The services of a table inside a cell or a text box reach that table (nestedTableCommand
 * there), so nothing here has to know which it is but 표 나누기 and 표 붙이기, whose second table has a
 * path of its own.
 */
import { createTableAt, fittingWidths } from './table-create.mjs'
import { flipTable, hasZones } from './table-flip.mjs'
import {
  cellAt,
  cellLines,
  holdsCell,
  isRectangle,
  lastLine,
  rangeOf,
  sharesEvenly,
} from './table-grid.mjs'
import { keepInLine } from './table-line.mjs'
import {
  changedLine,
  drawLook,
  drawZone,
  planLook,
  planZone,
  readLook,
  readTableLook,
  readZoneLook,
  shared,
} from './table-look.mjs'
import {
  hasRoomBeside,
  insertCopied,
  insertValues,
  nestCopied,
  overwriteCells,
  overwriteValues,
} from './table-paste.mjs'
import { drawnHeights, readCells, tableCells, tablePropsAt, textHeight } from './table-read.mjs'
import {
  NEAR,
  cellLook,
  crossesRow,
  cutTable,
  deleteTableLines,
  equalizeBlockColumns,
  equalizeBlockRows,
  inBatch,
  insertLinesBeside,
  joinPlan,
  layJoined,
  lineOf,
  mergeCells,
  resizeColumns,
  resizeRows,
  rowHeights,
  sizeColumns,
  sizeRows,
  splitCells,
} from './table-structure.mjs'
import {
  HWPUNIT_PER_PX,
  changeColumns,
  gridOf,
  moveBlockEdge,
  moveColumnLine,
  shareBySize,
} from './table-sizes.mjs'

/** The most rows or columns one command puts in or splits into (Hangul: 63). */
export const MOST_LINES = 63

/** Where a caret is once the cells moved: the cell over (row, col), at its start or as it was. */
function caretIn(wasm, at, pos, row, col, keepPlace) {
  const cells = readCells(wasm, at)
  const [lastRow, lastCol] = [lastLine(cells, 'row'), lastLine(cells, 'col')]
  const hit = cellAt(cells, Math.min(row, lastRow), Math.min(col, lastCol)) ?? cells[0]
  const cellIndex = hit.cellIdx
  const depth = (pos.cellPath?.length ?? 0) - 1
  const start = keepPlace
    ? {}
    : { paragraphIndex: 0, charOffset: 0, cellParaIndex: 0, cursorRect: undefined }
  return {
    ...pos,
    ...start,
    cellIndex,
    cellPath: pos.cellPath?.map((step, i) =>
      i === depth
        ? { ...step, cellIndex, ...(keepPlace ? {} : { cellParaIndex: 0 }) }
        : { ...step },
    ),
  }
}

/** The choices of 셀 붙이기 that put rows or columns in, and where: the axis and whether before the cell. */
const PASTE_SIDES = Object.freeze({
  up: ['row', true],
  down: ['row', false],
  left: ['col', true],
  right: ['col', false],
})

/** The corners of a block over those rows and columns. */
const cornersOf = ({ startRow, startCol, endRow, endCol }) => ({
  anchor: { row: startRow, col: startCol },
  focus: { row: endRow, col: endCol },
})

/**
 * The rows (axis 'row') or columns ('col') a cell block takes, first to last: every line with a
 * cell the block holds (`excluded`, "row,col" keys, are the cells Ctrl+click took out of it), and
 * past the last one the lines that are nothing but the block's own merged cells there. A line
 * with a cell of its own beside a merged one is not selected, so it is not taken. One cell alone
 * takes every line it covers, as in Hangul.
 */
export function cellBlockLines(cells, range, axis, excluded = new Set()) {
  const rows = axis === 'row'
  const [first, last] = rows ? [range.startRow, range.endRow] : [range.startCol, range.endCol]
  const [from, to] = rows ? [range.startCol, range.endCol] : [range.startRow, range.endRow]
  const at = (line, cross) => (rows ? cellAt(cells, line, cross) : cellAt(cells, cross, line))
  if (first === last && from === to) {
    const cell = at(first, from)
    const [a, b] = cell ? cellLines(cell, axis) : [first, first]
    return Array.from({ length: b - a + 1 }, (_, i) => a + i)
  }
  const crosses = Array.from({ length: to - from + 1 }, (_, i) => from + i)
  const held = (cell) => holdsCell(range, cell) && !excluded.has(`${cell.row},${cell.col}`)
  const lines = []
  for (let line = first; line <= last; line += 1) {
    const found = crosses.map((cross) => at(line, cross))
    if (found.some((cell) => !cell || held(cell))) lines.push(line)
  }
  for (let line = last + 1; ; line += 1) {
    const found = crosses.map((cross) => at(line, cross))
    if (!found.every((cell) => cell && cellLines(cell, axis)[0] <= last && held(cell))) return lines
    lines.push(line)
  }
}

/** One press of a size key (HWPUNIT, 1 mm), as in Hangul. */
const SIZE_STEP = 283

/** The axis a direction key sizes along, and by how much. */
const sizing = (direction) => ({
  axis: direction === 'left' || direction === 'right' ? 'col' : 'row',
  step: direction === 'right' || direction === 'down' ? SIZE_STEP : -SIZE_STEP,
})

/** The sides of a table by the edges of the border dialog. */
const SIDES = Object.freeze({
  left: 'borderLeft',
  right: 'borderRight',
  top: 'borderTop',
  bottom: 'borderBottom',
})

/** What an engine call says when it refuses, or null when it does not. */
function refusalOf(call) {
  try {
    call()
    return null
  } catch (error) {
    return String(error?.message ?? error)
  }
}

export function createTableCommands(host) {
  const say = (ko, en) => host.tellUser(host.korean() ? ko : en)

  /** The table the command is about, its cells, and the caret and the cell block in it. */
  function tableAt(services) {
    const ih = services?.getInputHandler?.()
    const cursor = ih?.cursor
    const pos = ih?.getCursorPosition?.()
    if (!ih || !pos) return null
    const inBlock =
      cursor?.isInCellSelectionMode?.() === true && !cursor.isProtectedCellSelectionMode?.()
    const held = inBlock ? cursor.getCellTableContext?.() : null
    const sec = held?.sec ?? pos.sectionIndex
    const ppi = held?.ppi ?? pos.parentParaIndex
    const ci = held?.ci ?? pos.controlIndex
    if (ppi === undefined || ci === undefined) return null
    if (host.outsideScope(services.wasm, held?.cellPath ?? pos.cellPath)) return null
    const page = cursor?.getRect?.()?.pageIndex ?? pos.cursorRect?.pageIndex
    const at = Number.isInteger(page) ? { sec, ppi, ci, page } : { sec, ppi, ci }
    const cells = readCells(services.wasm, at)
    const caret = cells[pos.cellIndex]
    const range = held ? cursor.getSelectedCellRange?.() : null
    const block = range
      ? {
          range,
          excluded: cursor.getExcludedCells?.() ?? new Set(),
          state: cursor.captureCellSelection?.() ?? null,
        }
      : null
    if (!block && !caret) return null
    return { ih, cursor, pos, at, cells, caret, block }
  }

  /**
   * One undo step. `edit` gets the bridge and says where the caret goes; undoing brings the block
   * back. Null says that nothing may change after all: the document is put back as it was, without
   * an undo step (to throw would have the studio tell of a failed command). Undefined says the same
   * of an edit that touched nothing yet. False then, and when it failed.
   */
  function run({ ih, block, at }, operationType, edit) {
    let done = false
    try {
      ih.executeOperation({
        kind: 'snapshot',
        operationType,
        operation(wasm) {
          const before = wasm.saveSnapshot()
          try {
            const caret = at ? keepInLine(wasm, at, () => edit(wasm)) : edit(wasm)
            done = Boolean(caret)
            if (caret === null) wasm.restoreSnapshot(before)
            return caret ?? null
          } finally {
            wasm.discardSnapshot(before)
          }
        },
        selectionBefore: block?.state ? { mode: 'cellBlock', state: block.state } : null,
      })
    } catch (error) {
      console.warn(`[table] ${operationType} failed:`, error)
      return false
    }
    return done
  }

  /** The table picked as an object, in tableAt's shape; no cell of it is chosen. */
  function objectAt(services) {
    const ih = services?.getInputHandler?.()
    const cursor = ih?.cursor
    const ref = cursor?.isInTableObjectSelection?.() ? ih.getSelectedTableRef?.() : null
    if (!ref || host.outsideScope(services.wasm, ref.cellPath)) return null
    const at = { sec: ref.sec, ppi: ref.ppi, ci: ref.ci }
    const cells = readCells(services.wasm, at)
    const pos = ih.getCursorPosition?.()
    return { ih, cursor, pos, at, cells, caret: null, block: null, object: true }
  }

  /** The cell block over other cells than it was, or none. */
  function setBlock({ ih, cursor, block }, corners) {
    const kept =
      corners &&
      block?.state &&
      cursor.restoreCellSelection?.({ ...block.state, ...corners, excluded: [] })
    if (kept) ih.updateCellSelection?.()
    else ih.exitCellSelectionMode?.()
  }

  /**
   * Where 표 만들기 would put a table: the widths that fit there (`column`, `paragraph`, HWPUNIT) and
   * whether it is in a cell. Null where none can be made, and then that is said, or handed to
   * `refuse`.
   */
  function roomForTable(services, refuse = say) {
    const ih = services?.getInputHandler?.()
    const cursor = ih?.cursor
    const pos = ih?.getCursorPosition?.()
    if (!pos) return null
    // the caret's place is the body's there, and the table would go into it unseen
    if (cursor?.isInHeaderFooter?.() || cursor?.isInFootnote?.()) {
      refuse(
        '머리말·꼬리말과 주석에는 아직 표를 만들 수 없습니다. 본문에 커서를 두세요.',
        'A table cannot be made in a header, a footer or a note yet. Put the caret in the text.',
      )
      return null
    }
    const widths = fittingWidths(services.wasm, pos, cursor?.getRect?.())
    if (!widths) {
      refuse(
        '묶은 개체의 글상자에는 아직 표를 만들 수 없습니다. 글상자 밖에 커서를 두세요.',
        'A table cannot be made in a text box of grouped objects yet. Put the caret outside it.',
      )
      return null
    }
    return { ...widths, inCell: pos.parentParaIndex !== undefined }
  }

  /** 표 만들기 at the caret, which goes into the first cell (table-create.mjs createTableAt). */
  function createTable(services, spec, refuse = say) {
    const ih = services?.getInputHandler?.()
    const pos = ih?.getCursorPosition?.()
    if (!pos) return false
    if (ih.cursor?.isInCellSelectionMode?.()) ih.exitCellSelectionMode?.()
    const done = run({ ih }, 'createTable', (wasm) => createTableAt(wasm, pos, spec))
    if (!done) refuse('이 자리에는 표를 만들 수 없습니다.', 'A table cannot be made here.')
    ih.focus?.()
    return done
  }

  /**
   * 줄/칸 추가하기: `count` rows (axis 'row') or columns beside the caret's cell or the block. The
   * caret stays in its cell; with `follow` (Ctrl+Enter, 줄 추가하기) it goes into the new row, and
   * with `fromStart` (Tab in the last cell) into the row's first cell.
   */
  function insertLines(
    services,
    axis,
    before,
    count = 1,
    { follow = false, fromStart = false } = {},
  ) {
    const here = tableAt(services)
    if (!here) return false
    const { pos, at, cells, caret, block } = here
    const beside = block
      ? cellAt(
          cells,
          before ? block.range.startRow : block.range.endRow,
          before ? block.range.startCol : block.range.endCol,
        )
      : caret
    if (!beside) return false
    const lines = Math.min(MOST_LINES, Math.max(1, Math.round(count) || 1))
    let made
    const done = run(here, axis === 'row' ? 'insertTableRow' : 'insertTableColumn', (wasm) => {
      made = insertLinesBeside(wasm, at, beside, axis, before, lines)
      if (!caret) return pos
      if (follow) return caretIn(wasm, at, pos, made, fromStart ? 0 : caret.col, false)
      const moved = (cell, line) => (cellLines(cell, line)[0] >= made && axis === line ? lines : 0)
      return caretIn(
        wasm,
        at,
        pos,
        caret.row + moved(caret, 'row'),
        caret.col + moved(caret, 'col'),
        true,
      )
    })
    if (!done) return false
    if (block) {
      const shift = (corner) => ({
        row: corner.row + (axis === 'row' && corner.row >= made ? lines : 0),
        col: corner.col + (axis === 'col' && corner.col >= made ? lines : 0),
      })
      const { state } = block
      setBlock(here, state && { anchor: shift(state.anchor), focus: shift(state.focus) })
    }
    return true
  }

  /** The rows or columns 줄/칸 지우기 takes, and whether they are all the table has. */
  function linesToDelete({ cells, caret, block }, axis) {
    const lines = cellBlockLines(cells, block?.range ?? rangeOf([caret]), axis, block?.excluded)
    return { lines, all: lines.length > lastLine(cells, axis) }
  }

  /** Whether 줄/칸 지우기 would leave no row (axis 'row') or column, which it refuses. */
  function deletesAll(services, axis) {
    const here = tableAt(services)
    return here !== null && linesToDelete(here, axis).all
  }

  /**
   * 줄/칸 지우기: every row (axis 'row') or column the caret's cell covers, or the block's lines. A
   * table keeps its last line; deleting the table is a command of its own, and that is said.
   */
  function deleteLines(services, axis) {
    const here = tableAt(services)
    if (!here) return false
    const { pos, at, block } = here
    const { lines, all } = linesToDelete(here, axis)
    if (lines.length === 0) return false
    if (all) {
      if (axis === 'row') {
        say(
          '표의 줄을 모두 지울 수는 없습니다. 표를 통째로 지우려면 "표 지우기"를 쓰세요.',
          'A table keeps its last row. To remove the table, use Delete Table.',
        )
      } else {
        say(
          '표의 칸을 모두 지울 수는 없습니다. 표를 통째로 지우려면 "표 지우기"를 쓰세요.',
          'A table keeps its last column. To remove the table, use Delete Table.',
        )
      }
      return false
    }
    const done = run(here, axis === 'row' ? 'deleteTableRow' : 'deleteTableColumn', (wasm) => {
      deleteTableLines(wasm, at, axis, lines)
      return axis === 'row'
        ? caretIn(wasm, at, pos, lines[0], 0, false)
        : caretIn(wasm, at, pos, 0, lines[0], false)
    })
    if (done && block) setBlock(here, null)
    return done
  }

  /** The cells the caret or the block names; with Ctrl+click some of the block can be left out. */
  function heldCells({ cells, caret, block }) {
    if (!block) return caret ? [caret] : []
    const { range, excluded } = block
    return cells.filter(
      (cell) => holdsCell(range, cell) && !excluded.has(`${cell.row},${cell.col}`),
    )
  }

  /** Whether the block can be taken for one cell: a rectangle, no cell left out or cut through. */
  const isOne = ({ cells, block }) => block.excluded.size === 0 && isRectangle(cells, block.range)

  /**
   * The lines, the fill and the diagonals 셀 테두리/배경 opens with (table-look.mjs readLook): of the
   * chosen cells, of `every` cell of the table, or of the block taken as `one` cell. With them how
   * many cells they are. A block that is no rectangle is not taken as one; Hangul has the command
   * off then, and here the reason is said.
   */
  function lookOf(services, { every = false, one = false } = {}) {
    const here = tableAt(services)
    const cells = here && (every ? here.cells : heldCells(here))
    if (!cells?.length) return null
    if (one && here.block && !isOne(here)) {
      say(
        '고른 셀이 직사각형이 아니어서 하나의 셀처럼 적용할 수 없습니다. 걸쳐 있는 셀까지 모두 넣어 골라 주세요.',
        'Not applied as one cell: the chosen cells are no rectangle. Choose the merged cells at the edge as well.',
      )
      return null
    }
    const read = one ? readZoneLook : readLook
    return { ...read(services.wasm, here.at, cells), count: cells.length }
  }

  /**
   * 셀 테두리/배경: what was chosen (table-look.mjs drawLook) into those cells. The caret and the
   * block stay. True also when it changes nothing; then there is no undo step.
   */
  function changeLook(services, change, { every = false, one = false } = {}) {
    const here = tableAt(services)
    const cells = here && (every ? here.cells : heldCells(here))
    if (!cells?.length) return false
    const [plan, draw] = one ? [planZone, drawZone] : [planLook, drawLook]
    const todo = plan(services.wasm, here.at, cells, change)
    if (!todo) return true
    const done = run(here, 'setCellBorderFill', (wasm) => {
      draw(wasm, here.at, todo)
      return here.pos
    })
    if (here.block) here.ih.updateCellSelection?.()
    return done
  }

  /** What 표/셀 속성 is about: the chosen cells and their table, or a selected table alone (`whole`). */
  function propsAt(services) {
    const picked = objectAt(services)
    if (picked) return { ...picked, whole: true }
    const here = tableAt(services)
    return here && { ...here, whole: false }
  }

  /**
   * What 표/셀 속성 opens with: the table's properties and those the chosen cells share, null where
   * they differ. A cell without margins of its own shows the table's, which it uses; its height is
   * the one it draws at. Only cells chosen from the first row on become title cells in Hangul, also
   * when the first row is one already; `mayBeTitle` says whether these can.
   */
  function propsOf(services) {
    const here = propsAt(services)
    const table = here && tablePropsAt(services.wasm, here.at)
    if (!table) return null
    const { wasm } = services
    const { sec, ppi, ci } = here.at
    const propsOfCell = ({ cellIdx }) => wasm.getCellProperties(sec, ppi, ci, cellIdx)
    const look = readTableLook(table)
    if (here.whole) return { table, cell: null, whole: true, look }
    const cells = heldCells(here)
    if (cells.length === 0) return null
    const each = cells.map(propsOfCell)
    const drawn = drawnHeights(wasm, here.at)
    const one = (key, none) => shared(each.map((props) => props[key] ?? none))
    const margin = (key) =>
      shared(each.map((props) => (props.applyInnerMargin ? props : table)[key]))
    const heights = each.map(({ height }, i) => {
      const seen = Math.round(drawn.get(cells[i].cellIdx) ?? 0)
      return seen - height < NEAR ? height : seen
    })
    const cell = {
      width: one('width'),
      height: shared(heights),
      applyInnerMargin: one('applyInnerMargin', false),
      paddingLeft: margin('paddingLeft'),
      paddingRight: margin('paddingRight'),
      paddingTop: margin('paddingTop'),
      paddingBottom: margin('paddingBottom'),
      oneLine: shared(each.map((props) => props.lineWrap === 1)),
      cellProtect: one('cellProtect', false),
      isHeader: one('isHeader', false),
      textDirection: one('textDirection', 0),
      verticalAlign: one('verticalAlign', 0),
      fieldName: one('fieldName', ''),
      editableInForm: one('editableInForm', false),
    }
    const mayBeTitle = cells.some((own) => own.row === 0)
    return { table, cell, whole: false, mayBeTitle, look }
  }

  /**
   * 표/셀 속성: what was changed of the table and of every chosen cell, as one undo step. `lines`
   * and `fill` are the table's own border and fill. The engine hands the lines to the cells as well,
   * where Hangul leaves the cells alone, so each cell is given back what it had. A fill goes on to
   * the cells that had the table's (decision 0086): in Hangul they stay as they were, and a table
   * whose cells are black too seems not to have changed.
   */
  function changeProps(services, { table = {}, cell = {}, lines = {}, fill = {} }) {
    const here = propsAt(services)
    if (!here) return false
    const { sec, ppi, ci } = here.at
    const own = tablePropsAt(services.wasm, here.at)
    const isGiven = (props) => Object.keys(props).length > 0
    const borders = {}
    for (const [edge, side] of isGiven(lines) ? Object.entries(SIDES) : []) {
      borders[side] = changedLine(lineOf(own, side), lines[edge] ?? {})
    }
    const chosen = isGiven(cell) ? heldCells(here) : []
    const props = { ...table, ...fill }
    if (chosen.length === 0 && !isGiven(borders) && !isGiven(props)) return true
    const done = run(here, 'objectProps', (wasm) => {
      const idOf = ({ cellIdx }) => cellLook(wasm, here.at, cellIdx).borderFillId
      inBatch(wasm, () => {
        for (const { cellIdx } of chosen) wasm.setCellProperties(sec, ppi, ci, cellIdx, cell)
        if (isGiven(borders)) {
          const had = here.cells.map(idOf)
          wasm.setTableProperties(sec, ppi, ci, borders)
          had.forEach((borderFillId, i) => {
            if (!borderFillId || idOf(here.cells[i]) === borderFillId) return
            wasm.setCellProperties(sec, ppi, ci, here.cells[i].cellIdx, { borderFillId })
          })
        }
        if (isGiven(props)) wasm.setTableProperties(sec, ppi, ci, props)
      })
      return here.pos
    })
    if (here.object) services.eventBus?.emit?.('table-object-selection-changed', true)
    else if (here.block) here.ih.updateCellSelection?.()
    return done
  }

  /**
   * How far the table is from the paper's or the text area's edge as it is seen now (HWPUNIT), for
   * the 거리 of 표/셀 속성 when its 기준 is changed: the table stays in its place then, as in Hangul.
   * `axis` is 'horz' or 'vert'. Null where it cannot be told.
   */
  function distanceFrom(services, axis, base) {
    const here = propsAt(services)
    const own = here && tablePropsAt(services.wasm, here.at)
    if (!own) return null
    const across = axis === 'horz'
    if (base === own[`${axis}RelTo`]) return own[`${axis}Offset`] ?? null
    if (base === 'Para') return 0
    try {
      const { sec, ppi, ci } = here.at
      const boxes = services.wasm.getTableCellBboxes(sec, ppi, ci)
      const first = Math.min(...boxes.map((box) => box.pageIndex ?? 0))
      const seen = boxes.filter((box) => (box.pageIndex ?? 0) === first)
      const edge = Math.min(...seen.map((box) => (across ? box.x : box.y)))
      const page = services.wasm.getPageInfo(first)
      const columns = page.columns ?? []
      let from = 0
      if (base === 'Page' || (base === 'Column' && columns.length < 2)) {
        from = across ? (page.bodyLeft ?? page.marginLeft) : page.marginTop + page.marginHeader
      } else if (base === 'Column') {
        const holds = ({ x, width }) => edge >= x - 1 && edge <= x + width
        from = (columns.find(holds) ?? columns[0]).x
      }
      const outer = (across ? own.outerLeft : own.outerTop) ?? 0
      const distance = Math.round((edge - from) * HWPUNIT_PER_PX) - outer
      return Number.isFinite(distance) ? distance : null
    } catch {
      return null
    }
  }

  /** What 셀 나누기 would split: the cells, and whether they can be merged into one before. */
  function splitTargets(services) {
    const here = tableAt(services)
    if (!here) return null
    const targets = heldCells(here)
    if (targets.length === 0) return null
    return { here, targets, mergeable: targets.length > 1 && isOne(here) }
  }

  /**
   * 셀 나누기: the caret's cell or every cell of the block into `rows` × `cols`; with `mergeFirst`
   * the block becomes one cell and that is split. The caret stays with its cell's text, and a block
   * lies over what its cells became.
   */
  function splitSelected(services, { rows, cols, equalHeight = false, mergeFirst = false }) {
    const chosen = splitTargets(services)
    const whole = (n) => Number.isInteger(n) && n >= 1
    if (!chosen || !whole(rows) || !whole(cols) || (rows === 1 && cols === 1)) return false
    const { here, targets, mergeable } = chosen
    const { pos, at, caret, block } = here
    let pieces
    const done = run(here, 'splitTableCell', (wasm) => {
      let cells = targets
      let from = caret
      if (mergeFirst && mergeable) {
        mergeCells(wasm, at, block.range)
        const { startRow, startCol } = block.range
        cells = [cellAt(readCells(wasm, at), startRow, startCol)]
        from = targets.some((cell) => cell.cellIdx === caret?.cellIdx) ? cells[0] : null
      }
      pieces = splitCells(
        wasm,
        at,
        cells.map((cell) => cell.cellIdx),
        { rows, cols, equalHeight },
      )
      const first =
        pieces.find((piece) => piece.from === from?.cellIdx && !piece.down && !piece.over) ??
        pieces[0]
      // the text stays in the first piece; merging gathers it there from every cell
      return caretIn(wasm, at, pos, first.row, first.col, from !== null && !mergeFirst)
    })
    if (!done) return false
    if (block) setBlock(here, cornersOf(rangeOf(pieces)))
    return true
  }

  /**
   * 셀 합치기: the block into one cell, with the caret in it and the block gone. Hangul refuses a
   * block that is no rectangle; here the reason is said.
   */
  function mergeSelected(services) {
    const here = tableAt(services)
    const { block } = here ?? {}
    if (!block) return false
    if (!isOne(here)) {
      say(
        '고른 셀이 직사각형이 아니어서 합칠 수 없습니다. 걸쳐 있는 셀까지 모두 넣어 골라 주세요.',
        'Not merged: the chosen cells are no rectangle. Choose the merged cells at the edge as well.',
      )
      return false
    }
    const { pos, at, cells, caret } = here
    const { startRow, startCol, endRow, endCol } = block.range
    const first = cellAt(cells, startRow, startCol)
    if (!first || (first.rowSpan > endRow - startRow && first.colSpan > endCol - startCol)) {
      return false
    }
    const done = run(here, 'mergeTableCells', (wasm) => {
      mergeCells(wasm, at, block.range)
      return caretIn(wasm, at, pos, startRow, startCol, caret?.cellIdx === first.cellIdx)
    })
    if (done) setBlock(here, null)
    return done
  }

  /**
   * Why Hangul leaves a block alone when its cells are to be equally tall (axis 'row') or wide:
   * [code, Korean, English], or null when it does not. Its help asks for a rectangle of cells.
   */
  function unequal({ cells, block }, axis) {
    const held = block ? cells.filter((cell) => holdsCell(block.range, cell)) : cells
    // the studio keeps the key of a cell Ctrl+clicked beside the block too; that leaves none out
    if (held.some((cell) => block?.excluded.has(`${cell.row},${cell.col}`))) {
      return [
        'non_rectangular',
        '빼낸 칸이 있는 블록은 크기를 같게 할 수 없습니다. 직사각형으로 골라 주세요.',
        'Not changed: the block leaves cells out. Select a rectangle of cells.',
      ]
    }
    if (block && !isRectangle(cells, block.range)) {
      return [
        'merged_boundary',
        '합친 칸이 블록 경계에 걸쳐 있어 크기를 같게 하지 않았습니다. 합친 칸을 모두 넣어 골라 주세요.',
        'Not changed: a merged cell crosses the block’s edge. Select it whole.',
      ]
    }
    if (sharesEvenly(held, axis)) return null
    return axis === 'row'
      ? [
          'uneven',
          '가로로 합친 칸 아래위로 나뉜 개수가 서로 달라 높이를 같게 할 수 없습니다.',
          'Not changed: a cell merged across lies over columns with different numbers of cells.',
        ]
      : [
          'uneven',
          '세로로 합친 칸 옆으로 나뉜 개수가 서로 달라 너비를 같게 할 수 없습니다.',
          'Not changed: a cell merged downwards lies over rows with different numbers of cells.',
        ]
  }

  /**
   * 셀 높이를 같게 (axis 'row') and 셀 너비를 같게 ('col') on the block, or on the whole table when
   * there is none: its cells share the height or the width the block has, and the cells beside it
   * stay, so the lines come apart there. A text that needs more than its share makes the rows of
   * the block taller. The caret and the block stay on their cells, whose rows and columns are
   * numbered anew. Hangul says nothing when it does nothing; here `refuse` gets the reason.
   */
  function equalize(services, axis, refuse = (code, ko, en) => say(ko, en)) {
    const here = tableAt(services)
    // a click on a protected cell chooses that cell, not the table round it
    if (!here || here.cursor?.isProtectedCellSelectionMode?.()) return false
    const reason = unequal(here, axis)
    if (reason) {
      refuse(...reason)
      return false
    }
    const { pos, at, caret, block } = here
    const range = block?.range ?? null
    let placed
    const operationType = axis === 'row' ? 'equalizeRowHeights' : 'equalizeColumnWidths'
    const done = run(here, operationType, (wasm) => {
      placed =
        axis === 'row'
          ? equalizeBlockRows(wasm, at, (cell) => !range || holdsCell(range, cell))
          : equalizeBlockColumns(wasm, at, range)
      if (!placed) return placed
      const own = placed.find((cell) => cell.from === caret?.cellIdx)
      return own ? caretIn(wasm, at, pos, own.row, own.col, true) : pos
    })
    if (done && block) setBlock(here, cornersOf(rangeOf(placed.filter((cell) => cell.inBlock))))
    return done
  }

  /** The rows (axis 'row') or columns some cells cover, each once. */
  const linesOf = (cells, axis) => [
    ...new Set(
      cells.flatMap((cell) => {
        const [first, last] = cellLines(cell, axis)
        return Array.from({ length: last - first + 1 }, (_, i) => first + i)
      }),
    ),
  ]

  /**
   * Rows or columns made larger or smaller (`changes`, line → HWPUNIT) and the table with them. With
   * `against` the line beside a single one takes the opposite change and the table keeps its size.
   */
  function sizeLines(here, operationType, axis, changes, against = null) {
    const { ih, pos, at } = here
    if (axis === 'row') {
      return run(here, operationType, (wasm) => resizeRows(wasm, at, changes, against) && pos)
    }
    const { cells } = tableCells(ih.wasm, at)
    const updates =
      against === null ? changeColumns(cells, changes) : moveColumnLine(cells, ...[...changes][0])
    if (updates.length === 0) return false
    return run(here, operationType, (wasm) => {
      resizeColumns(wasm, at, updates)
      return pos
    })
  }

  /** The same change for each of some lines. */
  const alike = (lines, step) => new Map(lines.map((line) => [line, step]))

  /**
   * Ctrl+arrow in a cell block, and Ctrl+Alt+arrow with the caret in a cell: the rows or columns of
   * those cells, the table growing or shrinking with them.
   */
  function resizeSelected(services, direction) {
    const here = tableAt(services)
    if (!here) return false
    const { axis, step } = sizing(direction)
    const lines = linesOf(heldCells(here), axis)
    const done =
      lines.length > 0 && sizeLines(here, 'resizeRowColumnBlock', axis, alike(lines, step))
    if (here.block) here.ih.updateCellSelection?.()
    return done
  }

  /** The cell the block's moving end is on, or null. */
  const focusOf = ({ cells, block }) => {
    const focus = block?.state?.focus
    return (focus && cellAt(cells, focus.row, focus.col)) ?? null
  }

  /**
   * Alt+arrow in a cell block: the line after its moving end, the row or column beyond it taking
   * the opposite change. A cell merged over the line stays as it is, and so does the table.
   */
  function moveLine(services, direction) {
    const here = tableAt(services)
    const cell = here && focusOf(here)
    if (!cell) return false
    const { axis, step } = sizing(direction)
    const [, last] = cellLines(cell, axis)
    if (last >= lastLine(here.cells, axis)) return false
    const done = sizeLines(here, 'resizeCellBlock', axis, alike([last], step), last + 1)
    here.ih.updateCellSelection?.()
    return done
  }

  /**
   * The right (axis 'col') or the bottom edge of the cells of `range` that end where the one at
   * `focus` does moves by `step`, and the cells beyond give way. The other cells stay, so the lines
   * come apart there. The caret stays in its cell and the block on its cells.
   */
  function moveEdge(here, axis, range, step, focus) {
    const { ih, cursor, pos, at, caret, block } = here
    const { cells, table } = tableCells(ih.wasm, at)
    const text = (cell) => textHeight(ih.wasm, at, cell, table) ?? 0
    const plan = moveBlockEdge(cells, axis, range, step, focus, axis === 'row' ? text : undefined)
    if (!plan) return false
    let placed
    const done = run(here, 'resizeTableCell', (wasm) => {
      placed = (axis === 'row' ? sizeRows : sizeColumns)(wasm, at, plan)
      if (!placed) return null
      const own = placed.find((cell) => cell.from === caret?.cellIdx)
      if (!own) return pos
      return here.caretTo?.(own.cellIdx) ?? caretIn(wasm, at, pos, own.row, own.col, true)
    })
    if (!done || !block?.state) return done
    const placeNow = ({ row, col }) => {
      const cell = cellAt(cells, row, col)
      const now = placed.find((own) => own.from === cell?.cellIdx)
      return now ? { row: now.row, col: now.col } : { row, col }
    }
    const { state } = block
    const excluded = (state.excluded ?? []).map((key) => {
      const [row, col] = String(key).split(',').map(Number)
      const now = placeNow({ row, col })
      return `${now.row},${now.col}`
    })
    const [anchor, end] = [placeNow(state.anchor), placeNow(state.focus)]
    cursor.restoreCellSelection?.({ ...state, anchor, focus: end, excluded })
    ih.updateCellSelection?.()
    return true
  }

  /** Shift+arrow in a cell block: the edge of the cell its moving end is on (moveEdge). */
  function moveCellEdge(services, direction) {
    const here = tableAt(services)
    if (!here?.block?.state) return false
    const { axis, step } = sizing(direction)
    return moveEdge(here, axis, here.block.range, step, here.block.state.focus)
  }

  /** Shift+arrow on a selected table: all its rows or columns. */
  function resizeTable(services, direction) {
    const here = objectAt(services)
    if (!here) return false
    const { axis, step } = sizing(direction)
    const lines = linesOf(here.cells, axis)
    const done = sizeLines(here, 'resizeTableObject', axis, alike(lines, step))
    if (done) services.eventBus?.emit?.('table-object-selection-changed', true)
    return done
  }

  /**
   * A line of the table dragged with the mouse by `delta` (HWPUNIT), as Hancom Hangul 2024 does it
   * (2026-12-26). `axis` is 'col' for a line between columns, `cellIdx` the cell left of it (above
   * it) where the pointer is:
   *
   * - the line moves and the cells on both sides of it give way. On the table's right and lower edge
   *   there are none beyond: the last column or row changes, and the table with it;
   * - `grow` (Ctrl): only the column or row before the line changes, and the table with it;
   * - `alone` (Shift): only the edge of that one cell moves;
   * - when the cell is in the block, the edge moves for the block's cells alone (with Shift too),
   *   and what would change the table is shared out over the block's columns or rows by their sizes.
   *
   * `here` has the table, the caret and the block if they are in it, as tableAt gives them.
   */
  function dragLine(here, { axis, cellIdx, delta, grow = false, alone = false }) {
    const { ih, at, cells, block } = here
    const cell = cells[cellIdx]
    if (!cell) return false
    const [, line] = cellLines(cell, axis)
    const outer = line >= lastLine(cells, axis)
    const held = block && heldCells(here).includes(cell)
    if (alone || (held && !grow && !outer)) {
      if (outer) return false
      const place = { row: cell.row, col: cell.col }
      return moveEdge(here, axis, held ? block.range : rangeOf([cell]), delta, place)
    }
    const lines = held ? linesOf(heldCells(here), axis) : [line]
    const changes =
      lines.length > 1
        ? shareBySize(lines, lineSizes(ih.wasm, at, axis), delta)
        : alike(lines, delta)
    const beside = grow || outer ? null : line + 1
    const done = sizeLines(here, 'resizeTableCells', axis, changes, beside)
    if (block) ih.updateCellSelection?.()
    return done
  }

  /** How tall the rows (axis 'row') or how wide the columns of a table are: line → HWPUNIT. */
  function lineSizes(wasm, at, axis) {
    if (axis === 'col') {
      const { colWidth } = gridOf(tableCells(wasm, at).cells)
      return (col) => colWidth[col] ?? 0
    }
    const heights = rowHeights(wasm, at) ?? []
    return (row) => heights[row] ?? 0
  }

  /** The table 표 뒤집기 would flip: the caret's or the selected one. Null when it cannot, which is said. */
  function flipTarget(services) {
    const here = objectAt(services) ?? tableAt(services)
    if (!here) return null
    if (!hasZones(services.wasm, here.at, here.cells)) return here
    say(
      '"하나의 셀처럼 적용"한 테두리나 배경이 있는 표는 아직 뒤집을 수 없습니다.',
      'A table with a border or fill over several cells as one cannot be flipped yet.',
    )
    return null
  }

  /** 표 뒤집기 in one of the ways of table-flip.mjs. The caret stays in its cell, wherever that goes. */
  function flipSelected(services, way, options) {
    const here = flipTarget(services)
    if (!here) return false
    const { pos, at, caret, block } = here
    const done = run(here, 'flipTable', (wasm) => {
      const numbers = flipTable(wasm, at, way, options)
      if (!numbers) return undefined
      const cell = caret && readCells(wasm, at)[numbers.get(caret.cellIdx)]
      return cell ? caretIn(wasm, at, pos, cell.row, cell.col, true) : pos
    })
    if (done && here.object) services.eventBus?.emit?.('table-object-selection-changed', true)
    else if (done && block) setBlock(here, null)
    return done
  }

  /**
   * 표 나누기: the caret's row becomes the first of a second table, with the caret in its first
   * cell. Not at the first row, nor where a merged cell lies across: Hangul refuses both.
   *
   * The engine leaves a blank paragraph between the two, Hangul none, so it is taken out.
   */
  function cutAtCaret(services) {
    const here = tableAt(services)
    const { caret, cells } = here ?? {}
    if (!caret) return false
    if (caret.row === 0) {
      say(
        '첫 줄에서는 표를 나눌 수 없습니다. 아래 표가 시작될 줄에 커서를 두세요.',
        'The table cannot be split at its first row. Put the caret in the row the second table starts with.',
      )
      return false
    }
    if (crossesRow(cells, caret.row)) {
      say(
        '세로로 합친 칸이 걸쳐 있어 이 줄에서는 표를 나눌 수 없습니다.',
        'The table cannot be split at this row: a cell merged downwards lies across it.',
      )
      return false
    }
    const { pos, at, block } = here
    const table = host.innerTable(services)
    const done = run(here, 'splitTable', (wasm) => {
      const view = table ? table.bridge(wasm) : wasm
      const below = cutTable(view, at, caret.row, () => {
        if (table) return table.cut(wasm, caret.row)
        const { backParaIdx: ppi } = wasm.splitTable(at.sec, at.ppi, at.ci, caret.row)
        return {
          wasm,
          at: { ...at, ppi, ci: 0 },
          closeUp() {
            wasm.mergeParagraph(at.sec, ppi - 1)
            return { parentParaIndex: ppi - 1 }
          },
        }
      })
      return {
        ...pos,
        paragraphIndex: 0,
        charOffset: 0,
        cursorRect: undefined,
        cellIndex: 0,
        cellParaIndex: 0,
        controlIndex: 0,
        cellPath: undefined,
        // only now: within one layout with the cut the engine would lose where the table starts
        ...below.closeUp(),
      }
    })
    if (done && block) setBlock(here, null)
    return done
  }

  /** The paragraphs after a table of the body, for nextTable. */
  const bodyBelow = (wasm, at) => ({
    from: at.ppi + 1,
    count: wasm.getParagraphCount(at.sec),
    isTable: (para) => wasm.getTableDimensions(at.sec, para, 0),
    textOf: (para) => wasm.getTextRange(at.sec, para, 0, wasm.getParagraphLength(at.sec, para)),
    table: (para) => ({ wasm, at: { ...at, ppi: para, ci: 0 } }),
  })

  /**
   * The next table, with nothing but blank paragraphs before it. Undefined when there is none, null
   * when something else comes first.
   */
  function nextTable({ from, count, isTable, textOf, table }) {
    for (let para = from; para < count; para += 1) {
      if (refusalOf(() => isTable(para)) === null) return table(para)
      if (textOf(para).trim() !== '') return null
    }
    return undefined
  }

  /**
   * 표 붙이기: the next table's rows go on below the table's own (joinPlan). The blank paragraphs in
   * between go, and the one the other stood in. The caret stays in its cell.
   */
  function joinNext(services) {
    const here = objectAt(services) ?? tableAt(services)
    if (!here) return false
    const { pos, at, cells, block } = here
    const { wasm } = services
    const inner = host.innerTable(services)
    const next = nextTable(inner ? inner.below(wasm) : bodyBelow(wasm, at))
    if (!next) {
      if (next === null) sayBetween()
      else say('아래에 붙일 표가 없습니다.', 'There is no table below to join.')
      return false
    }
    const plan = joinPlan(wasm, at, next)
    if (!plan) return false
    const zoned = () =>
      hasZones(wasm, at, cells) || hasZones(next.wasm, next.at, readCells(next.wasm, next.at))
    if (plan.regrids && zoned()) {
      say(
        '칸 경계가 다른 두 표에 "하나의 셀처럼 적용"한 테두리나 배경이 있으면 아직 붙일 수 없습니다.',
        'Two tables whose columns differ cannot be joined yet with a border or fill over several cells as one.',
      )
      return false
    }
    const done = run(here, 'mergeTableWithNext', (bridge) => {
      // the engine looks before it changes anything
      const refusal = refusalOf(() =>
        inner ? inner.join(bridge) : bridge.mergeTableWithNext(at.sec, at.ppi, at.ci),
      )
      if (refusal !== null) {
        sayNotJoined(refusal)
        return undefined
      }
      layJoined(bridge, at, plan)
      return pos
    })
    if (done && here.object) services.eventBus?.emit?.('table-object-selection-changed', true)
    else if (done && block) setBlock(here, null)
    return done
  }

  const sayBetween = () =>
    say(
      '두 표 사이에 글이나 개체가 있어 붙일 수 없습니다.',
      'The tables cannot be joined: there is text or an object between them.',
    )

  /** Why the engine did not join two tables, by what it says. */
  function sayNotJoined(refusal) {
    if (refusal.includes('다른 내용')) sayBetween()
    else if (refusal.includes('캡션')) {
      say(
        '아래 표에 캡션이 있어 붙일 수 없습니다. 캡션을 지우고 다시 하세요.',
        'The table below has a caption. Take it out and try again.',
      )
    } else say('이 두 표는 붙일 수 없습니다.', 'These two tables cannot be joined.')
  }

  const sayOutside = (count) =>
    say(
      `표 밖으로 넘친 ${count}칸은 붙이지 않았습니다.`,
      `${count} cell(s) beyond the table were not pasted.`,
    )

  /** The sides of the caret's cell copied cells can go in at: none where a merged cell lies across. */
  function pasteSides(services) {
    const { at, caret } = tableAt(services) ?? {}
    if (!caret) return []
    return Object.keys(PASTE_SIDES).filter((side) =>
      hasRoomBeside(services.wasm, at, caret, ...PASTE_SIDES[side]),
    )
  }

  /**
   * 셀 붙이기 with the caret in a cell (table-paste.mjs). `mode` is a side, 'overwrite', 'content'
   * (내용만 덮어쓰기) or 'nested' (셀 안에 표로 넣기). `copied` are the cells as layDown takes them, and
   * `values` their texts, which is all a table takes of cells copied elsewhere than in Hangul
   * (`foreign`) and of what cannot be laid down. The caret stays in its cell, as in Hangul.
   */
  function pasteCells(services, { copied, values, foreign }, mode) {
    const here = tableAt(services)
    if (!here?.caret) return false
    const { pos, at, caret } = here
    if (mode === 'nested') {
      return run(here, 'pasteCells', (wasm) =>
        nestCopied(wasm, at, pos, copied) ? pos : undefined,
      )
    }
    const side = PASTE_SIDES[mode]
    if (!foreign && side && !hasRoomBeside(services.wasm, at, caret, ...side)) return false
    let outside = 0
    const whole = (wasm) => {
      if (!side) {
        outside = overwriteCells(wasm, at, caret, copied, { look: mode === 'overwrite' })
        return outside === null ? undefined : caretIn(wasm, at, pos, caret.row, caret.col)
      }
      const numbers = insertCopied(wasm, at, caret, ...side, copied)
      if (!numbers) return undefined
      const cell = readCells(wasm, at)[numbers.get(caret.cellIdx)]
      return caretIn(wasm, at, pos, cell.row, cell.col, true)
    }
    const texts = (wasm) => {
      if (!side) {
        outside = overwriteValues(wasm, at, caret, values)
        return caretIn(wasm, at, pos, caret.row, caret.col)
      }
      const made = insertValues(wasm, at, caret, ...side, values)
      outside = made.outside
      const [axis, before] = side
      const moved = before ? (axis === 'row' ? values.length : values[0].length) : 0
      const [row, col] = axis === 'row' ? [moved, 0] : [0, moved]
      return caretIn(wasm, at, pos, caret.row + row, caret.col + col, true)
    }
    const done = run(here, 'pasteCells', (wasm) => (!foreign && whole(wasm)) || texts(wasm))
    if (done && outside > 0) sayOutside(outside)
    return done
  }

  /**
   * Copied cells of Hangul over a cell block, contents alone, each cell keeping its own look: from
   * the block's first cell on, or one copied cell into each of the block's. Cells taken out of the
   * block with Ctrl+click and protected ones stay as they are. False when they cannot be laid down.
   */
  function pasteOnBlock(services, copied) {
    const here = tableAt(services)
    if (!here?.block) return false
    const { pos, at, cells, caret, block } = here
    const { range, excluded } = block
    let outside = 0
    const done = run(here, 'pasteCells', (wasm) => {
      outside = overwriteCells(wasm, at, cellAt(cells, range.startRow, range.startCol), copied, {
        each: cells.filter((cell) => holdsCell(range, cell)),
        skips: (cell) =>
          excluded.has(`${cell.row},${cell.col}`) ||
          cellLook(wasm, at, cell.cellIdx).cellProtect === true,
      })
      return outside === null ? undefined : caretIn(wasm, at, pos, caret.row, caret.col)
    })
    if (done && outside > 0) sayOutside(outside)
    return done
  }

  return {
    tableAt,
    pasteSides,
    pasteCells,
    pasteOnBlock,
    sayOutside,
    roomForTable,
    createTable,
    insertLines,
    deletesAll,
    deleteLines,
    lookOf,
    changeLook,
    propsOf,
    changeProps,
    distanceFrom,
    splitTargets,
    splitSelected,
    mergeSelected,
    equalize,
    resizeSelected,
    moveLine,
    moveCellEdge,
    resizeTable,
    dragLine,
    flipTarget,
    flipSelected,
    cutAtCaret,
    joinNext,
  }
}
