/**
 * Hancom Hangul's default keys in the rhwp-studio editor (decision 0060).
 *
 * rhwp moved some of Hangul's keys away from ones a web browser keeps for itself (the Ctrl+N
 * sequences to Ctrl+M, the Ctrl+Shift+C/R/T alignments to Alt+Shift+C/H/D) and left others
 * out. The app is not a browser tab, so a Hangul tab takes Hangul's keys as Hancom Hangul 2024
 * has them: the sequences under Ctrl+N, K, Q, M and G, the alignments, Ctrl+Y for deleting a
 * line, Ctrl+1..0 for the document's first ten styles, Ctrl+F10 and Ctrl+H, the Alt+Shift character
 * keys, and in a table the easy formulas. The commands rhwp has no counterpart for (deleting a
 * line, the text colours, the styles, the normal shape, today's date, finding backwards, the easy
 * formulas and page numbering) are here too.
 *
 * Bundled into the studio build like the agent plugin (build-studio.mjs aliases it), and called
 * from the studio's own key handling by the studio-hancom-* patches in scripts/rhwp-patches.mjs.
 * It imports nothing from the studio; what it uses of the studio's insides is listed there
 * (hancomHooks), and a release that renames one fails the build.
 */

import { takeFromCell } from './cell-edits.mjs'
import { dialogOpen, dialogTakesKey } from './dialog-form.mjs'
import { openDocumentInfo } from './document-info.mjs'
import { convertToHanja } from './hanja.mjs'
import { leadsThroughHeaderFooter } from './header-footer-cells.mjs'
import {
  hasAssignedMacroSlot,
  isMacroRecordingActive,
  recordStudioSlotRun,
  slotFromAltKey,
} from './macro-recorder.mjs'
import { currentOutlineStyleMaps, planHeadLevelChange, planMappedLevelChange } from './outline.mjs'
import { cellsIn, layCells, layCellsAt, withCells } from './carried-cells.mjs'
import { autoFillBlock } from './table-auto-fill.mjs'
import { createTableCommands } from './table-commands.mjs'
import { createTableDialogs } from './table-dialogs.mjs'
import { cellLines, holdsCell, isRectangle } from './table-grid.mjs'
import {
  ARROW_STEPS,
  BLOCK_STEPS,
  createTableKeys,
  ignoredInBlock,
  typesText,
} from './table-keys.mjs'
import { tableMenu, tableMenuCommands } from './table-menus.mjs'
import { PASTED_TABLE, writeText } from './table-paste.mjs'
import {
  NEAR,
  emptyCells,
  gridLines,
  lowerRows,
  measureAnew,
  settleHeights,
  totalHeight,
} from './table-structure.mjs'
import { INNER_TABLE, leastWidthOf, readCells, tablePropsAt } from './table-read.mjs'
import { HWPUNIT_PER_PX, MIN_CELL_SIZE, lineDragBounds } from './table-sizes.mjs'
import { isTableCellPosition } from './textbox-edit.mjs'
import { WORKPANE_COMMAND_EVENT, MACRO_COMMAND_EVENT } from './workpane-menu.mjs'

export { installCellAddress } from './cell-address.mjs'
export { contextMenuKey, fillContextMenu } from './context-menu.mjs'
export { installHanjaKey } from './hanja.mjs'
export {
  hasAdjacentProtectedObject,
  hasAssignedMacroSlot,
  isMacroRecordingActive,
  recordStudioCommand,
  recordStudioKey,
  recordStudioMouseClick,
  recordStudioSlotRun,
  recordStudioText,
  setAssignedMacroSlots,
} from './macro-recorder.mjs'
export {
  axisLockedPoint,
  cancelObjectDrag,
  copyObjectDrag,
  cropChange,
  cropDragBox,
  croppedBox,
  cropsPicture,
  dragKeepsRatio,
  ratioResizedBox,
} from './object-drag.mjs'
export { blockRange } from './table-grid.mjs'
export { rightClickInTable } from './table-menus.mjs'

function isMacHostPlatform() {
  if (typeof navigator !== 'undefined') {
    const platform = navigator.userAgentData?.platform || navigator.platform || ''
    const ua = navigator.userAgent || ''
    if (/mac/i.test(platform) || /mac os x/i.test(ua)) return true
  }
  if (typeof globalThis.process === 'object' && globalThis.process?.platform === 'darwin') {
    return true
  }
  return false
}

function isNonEditorInputTarget(target) {
  if (!target || typeof target !== 'object') return false
  if (
    typeof target.closest === 'function' &&
    target.closest('[role="dialog"], .macro-modal, .workpane-panel')
  ) {
    return true
  }
  const tag = typeof target.tagName === 'string' ? target.tagName.toUpperCase() : ''
  if (tag === 'INPUT' || tag === 'SELECT') return true
  if (target.isContentEditable === true) return true
  if (
    typeof target.getAttribute === 'function' &&
    target.getAttribute('contenteditable') === 'true'
  ) {
    return true
  }
  if (tag === 'TEXTAREA') {
    const isEditorHiddenTextarea =
      target.style?.opacity === '0' || target.getAttribute?.('aria-label') === '문서 편집 입력'
    if (!isEditorHiddenTextarea) return true
  }
  return false
}

/**
 * Standard macro shortcuts wired ahead of the editor's default Alt handling:
 * - Alt+Shift+H: toggle macro recording
 * - Alt+Shift+X: stop macro recording (only while recording is active)
 * - Alt+1..Alt+9, Alt+0, Alt+-: run assigned macro slots 1..11 (unassigned slots pass through)
 *
 * Disabled on macOS (Option key composes characters), during IME composition, and
 * when focus is inside a dialog or non-editor input element.
 */
export function macroShortcutKey(e, options = undefined) {
  if (!e?.altKey || e.ctrlKey || e.metaKey) return false
  const isMac = options?.isMac !== undefined ? Boolean(options.isMac) : isMacHostPlatform()
  if (isMac) return false
  if (e.isComposing === true || e.keyCode === 229) return false
  if (isNonEditorInputTarget(e.target)) return false

  if (e.shiftKey) {
    const code = typeof e.code === 'string' ? e.code : ''
    const key = typeof e.key === 'string' ? e.key.toLowerCase() : ''
    if (code === 'KeyH' || key === 'h' || e.key === 'ㅗ') {
      e.preventDefault?.()
      globalThis.dispatchEvent?.(
        new CustomEvent(MACRO_COMMAND_EVENT, {
          detail: { action: 'toggle-record' },
        }),
      )
      return true
    }
    if ((code === 'KeyX' || key === 'x' || e.key === 'ㅌ') && isMacroRecordingActive()) {
      e.preventDefault?.()
      globalThis.dispatchEvent?.(
        new CustomEvent(MACRO_COMMAND_EVENT, {
          detail: { action: 'stop-record' },
        }),
      )
      return true
    }
    return false
  }
  const slot = slotFromAltKey(e)
  if (slot !== null) {
    const isAssigned =
      options?.assignedSlots && typeof options.assignedSlots.has === 'function'
        ? options.assignedSlots.has(slot)
        : hasAssignedMacroSlot(slot)
    if (!isAssigned) return false
    e.preventDefault?.()
    if (isMacroRecordingActive()) {
      recordStudioSlotRun(slot)
    }
    globalThis.dispatchEvent?.(
      new CustomEvent(MACRO_COMMAND_EVENT, {
        detail: { action: 'run-slot', slot },
      }),
    )
    return true
  }
  return false
}

export const HANCOM_KEYS_MODULE = '@ieum/hancom-keys'

/**
 * Sequential shortcuts: hold Ctrl, press the first letter, then press the second letter (with or
 * without Ctrl). A list tries its commands in order and runs the first one that can run, the way
 * Hangul's "고치기" (Ctrl+N,K) opens what the caret is on.
 */
export const CHORDS = {
  n: {
    t: 'table:create',
    n: 'insert:footnote',
    e: 'insert:endnote',
    h: 'page:header-create',
    i: 'insert:image',
    b: 'insert:textbox',
    m: 'insert:equation',
    c: ['insert:caption-toggle', 'table:caption-toggle'],
    s: 'page:hide',
    g: 'page:section-settings',
    a: 'table:split',
    z: 'table:attach',
    f: 'table:formula',
    k: ['field:edit', 'format:object-properties', 'table:cell-props'],
    p: 'ieum:page-number',
  },
  k: {
    h: 'insert:hyperlink',
    b: 'insert:bookmark',
    n: 'format:para-num-shape',
    e: 'insert:field',
    d: 'ieum:insert-date',
  },
  q: {
    f: 'edit:find',
    a: 'edit:find-replace',
    l: 'ieum:find-backward',
    // Hangul's 문서 정보, under both keys its help names
    i: 'ieum:document-info',
    d: 'ieum:document-info',
  },
  // Hangul's Ctrl+M sequences colour the text
  m: {
    k: 'ieum:text-color-k',
    r: 'ieum:text-color-r',
    b: 'ieum:text-color-b',
    d: 'ieum:text-color-d',
    g: 'ieum:text-color-g',
    y: 'ieum:text-color-y',
    c: 'ieum:text-color-c',
    w: 'ieum:text-color-w',
  },
  g: {
    c: 'view:ctrl-mark',
    t: 'view:para-mark',
    p: 'view:zoom-fit-page',
    w: 'view:zoom-fit-width',
    q: 'view:zoom-100',
  },
}

/**
 * Chords Cmd starts on a Mac as well, as rhwp's own did. Ctrl+Q stays Ctrl alone: Cmd+Q quits.
 */
const META_CHORDS = new Set(['n', 'k', 'm', 'g'])

/** The colours of Hangul's Ctrl+M sequences, read from Hancom Hangul 2024. */
export const TEXT_COLORS = {
  k: { color: '#000000', ko: '검정 글자색', en: 'Black Text' },
  r: { color: '#FF0000', ko: '빨강 글자색', en: 'Red Text' },
  b: { color: '#0000FF', ko: '파랑 글자색', en: 'Blue Text' },
  d: { color: '#993366', ko: '자주 글자색', en: 'Plum Text' },
  g: { color: '#008000', ko: '초록 글자색', en: 'Green Text' },
  y: { color: '#FFFF00', ko: '노랑 글자색', en: 'Yellow Text' },
  c: { color: '#008080', ko: '청록 글자색', en: 'Teal Text' },
  w: { color: '#FFFFFF', ko: '흰색 글자색', en: 'White Text' },
}

/** Number of styles Ctrl+1..0 reach: the document's first ten, in their order. */
export const STYLE_KEYS = 10

/**
 * Where the table size commands say why they left a table alone. The studio hands its
 * toast in when it registers the commands (studio-hancom-commands); without one the
 * message goes nowhere, as in a test.
 */
let toastSink = null

/** The studio's locale, so a message from a key handler speaks the same language. */
let koreanUi = false

/** The studio's tab command, for Ctrl+Tab in a cell (the main process takes that key first). */
let insertTabCommand = null

function tellUser(message) {
  try {
    toastSink?.({ message })
  } catch {
    // the editor is closing; nothing to tell
  }
}

/**
 * The table commands that name their table by the outermost table's numbers: the caret's
 * parentParaIndex/controlIndex/cellIndex, or a cell block's or a selected table's sec/ppi/ci.
 * In a table inside a cell or a text box those numbers are the outer table's, so the command
 * changed the outer table (a row in the form, a merge of its cells). The studio's dispatcher
 * asks nestedTableCommand before it runs one (studio-nested-table-dispatch): there the editing
 * commands run on the inner table by its path, and the others are refused with the reason. A
 * table in the body takes every command as before.
 *
 * The editing commands, which run on the inner table by its path (innerTableServices).
 */
export const NESTED_TABLE_EDITS = Object.freeze([
  // rows and columns: the menu and right-click items, Alt+Insert/Alt+Enter and Alt+Delete
  'table:insert-row-col',
  'table:delete-row-col',
  'table:insert-row-above',
  'table:insert-row-below',
  'table:insert-col-left',
  'table:insert-col-right',
  'table:delete-row',
  'table:delete-col',
  'ieum:table-insert-row-below',
  'ieum:table-append-row',
  // merge (M) and split (S)
  'table:cell-merge',
  'table:cell-split',
  // 표 나누기 (Ctrl+N,A), 표 붙이기 (Ctrl+N,Z) and 표 뒤집기 (T)
  'table:split',
  'table:attach',
  'ieum:table-transpose',
  // a cell's border and fill: the studio's dialogs and a cell block's L/C/B/F
  'table:border-each',
  'table:border-one',
  'ieum:cell-border-each',
  'ieum:cell-background-each',
  'ieum:cell-border-one',
  'ieum:cell-background-one',
  // 표/셀 속성 (P), from a cell, a cell block or a selected table, and its L/C on a selected table
  'table:cell-props',
  'format:object-properties',
  'ieum:table-border-each',
  'ieum:table-border-background',
  // equal sizes (H/W) and the sizing keys (Ctrl/Alt/Shift+arrow on a block, Shift+arrow on a table)
  'table:cell-height-equal',
  'table:cell-width-equal',
  'ieum:table-block-resize',
  'ieum:table-row-column-resize',
  'ieum:table-cell-resize',
  'ieum:table-resize',
  // a selected table's text wrapping (Shift+Home/End and the right-click menu)
  'ieum:table-wrap',
])

/** The table commands that stay refused in a table inside a cell or a text box. */
export const NESTED_TABLE_LATER = Object.freeze([
  'table:caption-toggle',
  // formulas and the number formats of a cell
  'table:formula',
  'table:block-formula',
  'table:thousand-sep',
  'table:decimal-add',
  'table:decimal-remove',
  // transposing by the clipboard
  'table:transpose-copy',
  'table:transpose-paste',
  // a selected table's order (Shift+PageUp/Down)
  'ieum:table-order',
])

const NESTED_TABLE_EDIT_SET = new Set(NESTED_TABLE_EDITS)
const NESTED_TABLE_LATER_SET = new Set(NESTED_TABLE_LATER)

/** Commands that act on a table only with the table selected as an object (a picture's own otherwise). */
const TABLE_OBJECT_ONLY = new Set(['format:object-properties'])

const depthOf = (path) => (Array.isArray(path) ? path.length : 0)

/**
 * Whether the table a command would act on is inside a cell ('cell') or a text box ('textBox'),
 * or null for a table in the body. A selected table counts by its own path, a cell block by its
 * table's, the caret by the cell it is in. Headers, footers and notes are left as they were.
 */
export function nestedTableAt(ih) {
  const cursor = ih?.cursor
  if (!cursor) return null
  if (cursor.isInHeaderFooter?.() || cursor.isInFootnote?.()) return null
  let depth
  if (cursor.isInTableObjectSelection?.()) {
    depth = depthOf(cursor.getSelectedTableRef?.()?.cellPath)
  } else if (cursor.isInCellSelectionMode?.()) {
    depth = depthOf(cursor.getCellTableContext?.()?.cellPath)
  } else {
    const pos = cursor.getPosition?.() ?? ih.getCursorPosition?.()
    if (!isTableCellPosition(ih?.wasm ?? cursor?.wasm, pos)) return null
    depth = pos?.parentParaIndex === undefined ? 0 : depthOf(pos.cellPath)
  }
  if (depth < 2) return null
  return cursor.isInTextBox?.() ? 'textBox' : 'cell'
}

function nestedTableNotice(where) {
  if (where === 'either') {
    return koreanUi
      ? '표 안의 표나 글상자 안의 표에서는 아직 할 수 없습니다.'
      : 'This cannot be done in a table inside a table or a text box yet.'
  }
  if (where === 'headerFooter') {
    return koreanUi
      ? '머리말이나 꼬리말의 표에서는 아직 할 수 없습니다. 칸 안의 글은 고칠 수 있습니다.'
      : 'This cannot be done in a table in a header or footer yet. The text in its cells can be edited.'
  }
  if (where === 'textBox') {
    return koreanUi
      ? '글상자 안의 표에서는 아직 할 수 없습니다.'
      : 'This cannot be done in a table inside a text box yet.'
  }
  return koreanUi
    ? '표 안의 표에서는 아직 할 수 없습니다.'
    : 'This cannot be done in a table inside a table yet.'
}

/** A step of a cell path, copied. */
const stepOf = ({ controlIndex, cellIndex, cellParaIndex }) => ({
  controlIndex,
  cellIndex,
  cellParaIndex,
})

/** The path the engine's table calls take: the steps down to the table, the last naming it. */
export function tablePathOf(cellPath) {
  const last = cellPath[cellPath.length - 1]
  return [
    ...cellPath.slice(0, -1).map(stepOf),
    { controlIndex: last.controlIndex, cellIndex: 0, cellParaIndex: 0 },
  ]
}

/** The path to one cell (and paragraph) of the table a table path names. */
export function cellPathOf(tablePath, cellIdx, cellParaIdx = 0) {
  const last = tablePath[tablePath.length - 1]
  return [
    ...tablePath.slice(0, -1).map(stepOf),
    { controlIndex: last.controlIndex, cellIndex: cellIdx, cellParaIndex: cellParaIdx },
  ]
}

const sameStep = (a, b) =>
  a.controlIndex === b.controlIndex &&
  a.cellIndex === b.cellIndex &&
  a.cellParaIndex === b.cellParaIndex

/** Whether a cell path goes through a cell of the table a table path names. */
function throughTable(cellPath, tablePath) {
  const n = tablePath.length
  if (depthOf(cellPath) < n) return false
  for (let i = 0; i < n - 1; i += 1) if (!sameStep(cellPath[i], tablePath[i])) return false
  return cellPath[n - 1].controlIndex === tablePath[n - 1].controlIndex
}

/** Whether a cell path is in a cell of the inner table `target` names (directly, not deeper). */
function sameTable(cellPath, target) {
  return !!target && depthOf(cellPath) === target.path.length && throughTable(cellPath, target.path)
}

/** Where the selected table, the cell block's or the caret's is, by the studio's own numbers. */
function heldTable(ih) {
  const cursor = ih?.cursor
  if (!cursor) return null
  if (cursor.isInTableObjectSelection?.()) {
    const ref = cursor.getSelectedTableRef()
    return { sec: ref?.sec, ppi: ref?.ppi, ci: ref?.ci, cellPath: ref?.cellPath }
  }
  if (cursor.isInCellSelectionMode?.()) {
    const context = cursor.getCellTableContext()
    return { sec: context?.sec, ppi: context?.ppi, ci: context?.ci, cellPath: context?.cellPath }
  }
  const pos = cursor.getPosition?.() ?? ih.getCursorPosition?.()
  return {
    sec: pos?.sectionIndex,
    ppi: pos?.parentParaIndex,
    ci: pos?.controlIndex,
    cellPath: pos?.cellPath,
  }
}

/**
 * The table inside a cell or a text box a table command would act on, chosen as nestedTableAt
 * chooses: `sec`/`ppi`/`ci` are the numbers the studio's commands name it by (the outermost
 * table's or text box's), `path` the engine's path to it. Null for a table in the body.
 */
export function innerTableTarget(ih) {
  const where = nestedTableAt(ih)
  if (!where) return null
  const at = heldTable(ih)
  if (at.ppi === undefined || at.ci === undefined) return null
  return { sec: at.sec, ppi: at.ppi, ci: at.ci, path: tablePathOf(at.cellPath), where, told: false }
}

const tableJson = (t) => JSON.stringify(t.path)
const cellJson = (t, cellIdx, cellParaIdx = 0) =>
  JSON.stringify(cellPathOf(t.path, cellIdx, cellParaIdx))

/**
 * The drawn boxes of an inner table's cells. The engine counts the cells of each page from 0, so on
 * the pages after the first one they get their numbers from their places.
 */
function innerBoxes(bridge, t) {
  const boxes = bridge.getTableCellBboxesByPath(t.sec, t.ppi, tableJson(t))
  const first = boxes[0]?.pageIndex
  if (boxes.every((box) => box.pageIndex === first)) return boxes
  const { cellCount } = bridge.getTableDimensionsByPath(t.sec, t.ppi, tableJson(t))
  const numbers = new Map()
  for (let i = 0; i < cellCount; i += 1) {
    const { row, col } = bridge.getCellInfoByPath(t.sec, t.ppi, cellJson(t, i))
    numbers.set(`${row},${col}`, i)
  }
  return boxes.map((box) => ({
    ...box,
    cellIdx: numbers.get(`${box.row},${box.col}`) ?? box.cellIdx,
  }))
}

/**
 * The studio's flat table calls (on the bridge) and the path calls that stand in for them on an
 * inner table: the studio's own, and the app's sizing calls (studio-nested-table-path-calls). Each
 * takes the bridge, the target and the flat call's arguments after (section, paragraph, control).
 * The structure and property calls take the path itself, the older ones and the app's its JSON.
 */
const PATH_CALLS = new Map(
  Object.entries({
    getTableDimensions: (b, t) => b.getTableDimensionsByPath(t.sec, t.ppi, tableJson(t)),
    getTableCellBboxes: (b, t) => innerBoxes(b, t),
    getTableCellBboxesAtPage: (b, t, page) =>
      innerBoxes(b, t).filter((box) => box.pageIndex === undefined || box.pageIndex === page),
    getCellInfo: (b, t, cellIdx) => b.getCellInfoByPath(t.sec, t.ppi, cellJson(t, cellIdx)),
    getCellProperties: (b, t, cellIdx) =>
      b.getCellPropertiesByPath(t.sec, t.ppi, tableJson(t), cellIdx),
    getCellOwnProperties: (b, t, cellIdx) =>
      b.getCellOwnPropertiesByPath(t.sec, t.ppi, t.path, cellIdx),
    getCellParagraphCount: (b, t, cellIdx) =>
      b.getCellParagraphCountByPath(t.sec, t.ppi, cellJson(t, cellIdx)),
    getCellParagraphLength: (b, t, cellIdx, para) =>
      b.getCellParagraphLengthByPath(t.sec, t.ppi, cellJson(t, cellIdx, para)),
    getCursorRectInCell: (b, t, cellIdx, para, offset) =>
      b.getCursorRectByPath(t.sec, t.ppi, cellJson(t, cellIdx, para), offset),
    getTextInCell: (b, t, cellIdx, para, offset, count) =>
      b.getTextInCellByPath(t.sec, t.ppi, cellJson(t, cellIdx, para), offset, count),
    getTableProperties: (b, t) => b.getTablePropertiesByPath(t.sec, t.ppi, t.path),
    setTableProperties: (b, t, props) => b.setTablePropertiesByPath(t.sec, t.ppi, t.path, props),
    setCellProperties: (b, t, cellIdx, props) =>
      b.setCellPropertiesByPath(t.sec, t.ppi, t.path, cellIdx, props),
    setCellZoneProperties: (b, t, range, props) =>
      b.setCellZonePropertiesByPath(t.sec, t.ppi, t.path, range, props),
    applyCellBorderFillIds: (b, t, payload) =>
      b.applyCellBorderFillIdsByPath(t.sec, t.ppi, t.path, payload),
    insertTableRow: (b, t, row, below) => b.insertTableRowByPath(t.sec, t.ppi, t.path, row, below),
    insertTableColumn: (b, t, col, right) =>
      b.insertTableColumnByPath(t.sec, t.ppi, t.path, col, right),
    deleteTableRow: (b, t, row) => b.deleteTableRowByPath(t.sec, t.ppi, t.path, row),
    deleteTableColumn: (b, t, col) => b.deleteTableColumnByPath(t.sec, t.ppi, t.path, col),
    mergeTableCells: (b, t, ...range) => b.mergeTableCellsByPath(t.sec, t.ppi, t.path, ...range),
    splitTableCell: (b, t, row, col) => b.splitTableCellByPath(t.sec, t.ppi, t.path, row, col),
    splitTableCellInto: (b, t, ...rest) =>
      b.splitTableCellIntoByPath(t.sec, t.ppi, t.path, ...rest),
    splitTableCellsInRange: (b, t, ...rest) =>
      b.splitTableCellsInRangeByPath(t.sec, t.ppi, t.path, ...rest),
    resizeTableCells: (b, t, updates) =>
      b.resizeTableCellsByPath(t.sec, t.ppi, tableJson(t), updates),
    resizeTableCell: (b, t, ...rest) =>
      b.resizeTableCellByPath(t.sec, t.ppi, tableJson(t), ...rest),
    setTableCellExtents: (b, t, vertical, extents) =>
      b.setTableCellExtentsByPath(t.sec, t.ppi, tableJson(t), vertical, extents),
  }),
)

/**
 * Flat calls that change a table or its cells and have no path call here: named with an inner
 * table's numbers they would change the outer table, so they are refused instead.
 */
const FLAT_ONLY_EDITS = new Set([
  'splitTable',
  'mergeTableWithNext',
  'moveTableOffset',
  'deleteTableControl',
  'evaluateTableFormula',
  'setTableCellFormula',
  'pasteTableCellsTransposed',
  'transposeTableCellsInPlace',
  'changeShapeZOrder',
  'insertTextInCell',
  'insertTextInCellDeferredPagination',
  'deleteTextInCell',
  'deleteTextInCellDeferredPagination',
  'replaceTextInCellDeferredPagination',
  'deleteRangeInCell',
  'splitParagraphInCell',
  'mergeParagraphInCell',
  'applyCharFormatInCell',
  'setCharShapeIdInCell',
  'applyParaFormatInCell',
  'setCellParaShapeId',
  'applyCellStyle',
  'insertPictureInCell',
  'pasteInternalInCell',
  'pasteHtmlInCell',
  'setFormValueInCell',
])

/** What the engine says when it refuses an inner table: a wrong path, drawn borders, a caption. */
const INNER_TABLE_REFUSAL = /경로\[|개체로 그린|캡션/

/** The inner table a bridge from innerTableBridge stands for, or null. */
export function innerTableOf(bridge) {
  return bridge?.[INNER_TABLE] ?? null
}

function tellRefusal(target) {
  if (target.told) return
  target.told = true
  tellUser(nestedTableNotice(target.where))
}

function pathCall(bridge, target, name, call, args) {
  if (name === 'deleteTableRow' || name === 'deleteTableColumn') {
    // the last row or column stays, quietly, as in a body table
    const dims = bridge.getTableDimensionsByPath(target.sec, target.ppi, tableJson(target))
    if ((name === 'deleteTableRow' ? dims.rowCount : dims.colCount) <= 1) {
      throw new Error('the last row or column of a table stays')
    }
  }
  try {
    return call(bridge, target, ...args)
  } catch (error) {
    if (INNER_TABLE_REFUSAL.test(String(error?.message ?? error))) tellRefusal(target)
    throw error
  }
}

/**
 * The studio's commands name an inner table by its path themselves (upstream #9146). They get the
 * same two rules here as through a flat call: the last row or column stays, and a refusal is told.
 */
const BY_PATH_EDITS = new Map([
  ['insertTableRowByPath', 'insertTableRow'],
  ['insertTableColumnByPath', 'insertTableColumn'],
  ['deleteTableRowByPath', 'deleteTableRow'],
  ['deleteTableColumnByPath', 'deleteTableColumn'],
  ['mergeTableCellsByPath', 'mergeTableCells'],
  ['splitTableCellIntoByPath', 'splitTableCellInto'],
  ['setCellPropertiesByPath', 'setCellProperties'],
  ['setTablePropertiesByPath', 'setTableProperties'],
])

/**
 * The studio's bridge for a command on an inner table: a flat table call named with the target's
 * numbers goes to the path call for the inner table instead, a flat edit with no path call is
 * refused, and every other call is the bridge's own.
 */
export function innerTableBridge(bridge, target) {
  const onTarget = (args) =>
    args[0] === target.sec && args[1] === target.ppi && args[2] === target.ci
  return new Proxy(bridge, {
    get(real, prop) {
      if (prop === INNER_TABLE) return target
      const value = Reflect.get(real, prop, real)
      if (typeof value !== 'function') return value
      const call = typeof prop === 'string' ? PATH_CALLS.get(prop) : undefined
      if (call) {
        return (...args) =>
          onTarget(args)
            ? pathCall(real, target, prop, call, args.slice(3))
            : value.apply(real, args)
      }
      const flat = typeof prop === 'string' ? BY_PATH_EDITS.get(prop) : undefined
      if (flat) {
        return (...args) =>
          args[0] === target.sec && args[1] === target.ppi && sameTable(args[2], target)
            ? pathCall(real, target, flat, PATH_CALLS.get(flat), args.slice(3))
            : value.apply(real, args)
      }
      if (FLAT_ONLY_EDITS.has(prop)) {
        return (...args) => {
          if (!onTarget(args)) return value.apply(real, args)
          tellRefusal(target)
          throw new Error(`${prop} does not reach a table inside a cell or a text box`)
        }
      }
      return value.bind(real)
    },
  })
}

/**
 * The caret as the studio's commands read it for the target: the cell of the inner table it is
 * in, by that table's cell number. A caret elsewhere (a table selected while the caret is outside
 * it) reads as the table's first cell.
 */
function caretOnTable(target, pos) {
  const n = target.path.length
  if (pos && throughTable(pos.cellPath, target.path)) {
    const step = pos.cellPath[n - 1]
    if (pos.cellPath.length === n) {
      return { ...pos, cellIndex: step.cellIndex, cellParaIndex: step.cellParaIndex }
    }
    return {
      ...pos,
      paragraphIndex: step.cellParaIndex,
      charOffset: 0,
      cellIndex: step.cellIndex,
      cellParaIndex: step.cellParaIndex,
      cellPath: pos.cellPath.slice(0, n).map(stepOf),
    }
  }
  return {
    sectionIndex: target.sec,
    paragraphIndex: 0,
    charOffset: 0,
    parentParaIndex: target.ppi,
    controlIndex: target.ci,
    cellIndex: 0,
    cellParaIndex: 0,
    cellPath: cellPathOf(target.path, 0),
    ...(target.where === 'textBox' ? { isTextBox: true } : {}),
  }
}

/** The row and column of the target's cell a caret is in, or null. */
function placeOnTable(view, target, pos) {
  if (!pos || !throughTable(pos.cellPath, target.path)) return null
  try {
    const cellIdx = pos.cellPath[target.path.length - 1].cellIndex
    const info = view.getCellInfo(target.sec, target.ppi, target.ci, cellIdx)
    return { row: info.row, col: info.col }
  } catch {
    return null
  }
}

/**
 * Where the caret goes after an edit of the inner table: the cell the command named, with the
 * cell path to it (the studio's commands name a cell by `cellIndex`, a nested caret goes by its
 * path). A cell number the edit took away (the last row deleted) becomes the cell now at the
 * caret's old row and column, as the studio's own row deletion does; a paragraph or offset past
 * the cell's end comes back inside it. `handedPath` is the cell path the command was given: a
 * position that still carries it names its cell by `cellIndex`.
 */
function settleCaret(view, target, returned, before, handedPath) {
  let pos = returned
  if (!pos || !throughTable(pos.cellPath, target.path)) return pos
  if (pos.cellPath !== handedPath && pos.cellPath.length === target.path.length) {
    // a path the studio's command made itself: the flat numbers beside it are the outermost
    // table's there, so the cell is the one the path ends at
    const end = pos.cellPath[pos.cellPath.length - 1]
    pos = { ...pos, cellIndex: end.cellIndex, cellParaIndex: end.cellParaIndex }
  }
  const { sec, ppi, ci } = target
  const n = target.path.length
  const step = pos.cellPath[n - 1]
  const atTable = pos.cellPath.length === n
  let cellIdx = atTable ? (pos.cellIndex ?? step.cellIndex) : step.cellIndex
  let para = atTable ? (pos.cellParaIndex ?? step.cellParaIndex) : step.cellParaIndex
  let offset = pos.charOffset
  let path = pos.cellPath
  const dims = view.getTableDimensions(sec, ppi, ci)
  if (!(cellIdx >= 0 && cellIdx < dims.cellCount)) {
    const row = Math.min(before?.row ?? dims.rowCount - 1, dims.rowCount - 1)
    const col = Math.min(before?.col ?? dims.colCount - 1, dims.colCount - 1)
    const hit = view
      .getTableCellBboxes(sec, ppi, ci)
      .find(
        (box) =>
          row >= box.row &&
          row < box.row + Math.max(1, box.rowSpan) &&
          col >= box.col &&
          col < box.col + Math.max(1, box.colSpan),
      )
    cellIdx = hit ? hit.cellIdx : dims.cellCount - 1
    para = 0
    offset = 0
    path = path.slice(0, n)
  } else if (!atTable) {
    return pos
  }
  const paragraphs = view.getCellParagraphCount(sec, ppi, ci, cellIdx)
  if (!(para >= 0 && para < paragraphs)) {
    para = 0
    offset = 0
  }
  offset = Math.max(0, Math.min(offset, view.getCellParagraphLength(sec, ppi, ci, cellIdx, para)))
  return {
    ...pos,
    paragraphIndex: para,
    charOffset: offset,
    cellIndex: cellIdx,
    cellParaIndex: para,
    cellPath: [
      ...path.slice(0, n - 1).map(stepOf),
      { controlIndex: step.controlIndex, cellIndex: cellIdx, cellParaIndex: para },
    ],
  }
}

/**
 * An edit of an inner table: `act` gets its bridge and says where the caret goes, null when nothing
 * changed. Where the table is not as tall as before, the ones around it are measured anew, and get
 * as tall as that asks: the engine lets no row of theirs draw lower than before.
 */
function editInner(bridge, target, act) {
  const view = innerTableBridge(bridge, target)
  const before = totalHeight(view, target)
  const pos = act(view)
  // of a table whose rows cannot be told there is no height to compare
  if (pos === null || Math.abs(totalHeight(view, target) - before) < NEAR) return pos
  measureAnew(bridge, target)
  settleTables(bridge, target, target.path.slice(0, -1))
  return pos
}

/** settleHeights for the tables on the way to a cell, by its path, the inner ones first. */
export function settleTables(bridge, { sec, ppi }, cellPath) {
  for (let depth = cellPath.length; depth > 0; depth -= 1) {
    const path = tablePathOf(cellPath.slice(0, depth))
    const table = { sec, ppi, ci: path[0].controlIndex, path, told: true }
    const wasm = depth > 1 ? innerTableBridge(bridge, table) : bridge
    // none for a text box
    if (tablePropsAt(wasm, table)) settleHeights(wasm, table)
  }
}

/**
 * Empties cells, by their numbers, of a table the studio names: its numbers, and the path to a cell
 * of an inner one (studio-cell-block-empty). False when there was nothing in them.
 */
export function emptyBlockCells(bridge, { sec, ppi, ci, cellPath }, cellIdxs) {
  const at = { sec, ppi, ci }
  const empty = (wasm) => (emptyCells(wasm, at, cellIdxs) ? at : null)
  if (depthOf(cellPath) < 2) return empty(bridge) !== null
  return editInner(bridge, { ...at, path: tablePathOf(cellPath), told: true }, empty) !== null
}

/** The number of cells of a table, 0 of a text box, a header or a note at its place. */
function cellCountOf(wasm, { sec, ppi, ci }) {
  try {
    return wasm.getTableDimensions(sec, ppi, ci).cellCount
  } catch {
    return 0
  }
}

/**
 * Takes something out of a cell from the paragraph at the end of a path on, by the engine's call
 * `take`, whose answer is handed on (studio-cell-edits). The row is lowered then; in a batch that is
 * left to whoever began it.
 */
export function takeOutOfCell(bridge, sec, ppi, cellPath, take) {
  const takeOut = () => takeFromCell(bridge, sec, ppi, cellPath, take)
  const at = { sec, ppi, ci: cellPath[0].controlIndex }
  const { cellIndex } = cellPath[cellPath.length - 1]
  const target = { ...at, path: tablePathOf(cellPath), told: true }
  const isInner = cellPath.length > 1
  // a caption's number is past the cells
  const count = bridge.isInBatch
    ? 0
    : cellCountOf(isInner ? innerTableBridge(bridge, target) : bridge, at)
  if (cellIndex >= count) return takeOut()
  let answer
  const act = (wasm) => {
    answer = takeOut()
    lowerRows(wasm, at, [cellIndex])
    return at
  }
  if (isInner) editInner(bridge, target, act)
  else act(bridge)
  return answer
}

/**
 * An edit operation of a command on an inner table, as one snapshot (one undo step): it gets the
 * inner table's bridge, and the caret it leaves is settled in the table. A command object (the
 * studio's border/fill command, which undoes by the flat calls) runs inside the snapshot.
 */
function inTableOperation(target, desc, caret) {
  const run = (bridge, act) =>
    editInner(bridge, target, (view) => {
      const before = placeOnTable(view, target, caret)
      const pos = act(view)
      return pos === null ? null : settleCaret(view, target, pos, before, caret?.cellPath)
    })
  if (desc.kind === 'snapshot') {
    return { ...desc, operation: (bridge) => run(bridge, desc.operation) }
  }
  if (desc.kind === 'command') {
    const { command } = desc
    return {
      kind: 'snapshot',
      operationType: command.type ?? 'innerTableCommand',
      operation: (bridge) =>
        run(bridge, (view) => {
          let pos
          try {
            pos = command.execute(view)
          } finally {
            // the snapshot undoes it; what the command kept for its own undo goes
            command.discard?.(view)
          }
          return command.isNoOp?.() ? null : pos
        }),
    }
  }
  tellRefusal(target)
  throw new Error('a recorded edit does not reach a table inside a cell or a text box')
}

/**
 * The input handler as a command on an inner table sees it: its bridge reaches the inner table,
 * its edits are snapshots on it, and the caret reads as a cell of it.
 */
function innerTableHandler(ih, target, bridge = ih.wasm) {
  const wasm = innerTableBridge(bridge, target)
  const executeOperation = (desc) =>
    ih.executeOperation(inTableOperation(target, desc, ih.getCursorPosition()))
  const getCursorPosition = () => caretOnTable(target, ih.getCursorPosition())
  return new Proxy(ih, {
    get(real, prop) {
      if (prop === 'wasm') return wasm
      if (prop === 'executeOperation') return executeOperation
      if (prop === 'getCursorPosition') return getCursorPosition
      if (prop === INNER_TABLE) return target
      const value = Reflect.get(real, prop, real)
      return typeof value === 'function' ? value.bind(real) : value
    },
  })
}

/** The command services for a command on an inner table (innerTableHandler, innerTableBridge). */
export function innerTableServices(services, target) {
  const ih = innerTableHandler(services.getInputHandler(), target, services.wasm)
  return { ...services, wasm: ih.wasm, getInputHandler: () => ih }
}

/**
 * The studio's dispatcher asks this before it runs an enabled command. Null: run it as it is (no
 * table command, or its table is in the body). Otherwise its table is inside a cell or a text box:
 * an editing command gets the services that reach that table, any other is refused with the
 * reason (false).
 */
export function nestedTableCommand(commandId, services) {
  const edit = NESTED_TABLE_EDIT_SET.has(commandId)
  if (!edit && !NESTED_TABLE_LATER_SET.has(commandId)) return null
  const ih = services?.getInputHandler?.()
  if (TABLE_OBJECT_ONLY.has(commandId) && !ih?.cursor?.isInTableObjectSelection?.()) return null
  const held = heldTable(ih)
  if (held && leadsThroughHeaderFooter(services.wasm, held)) {
    tellUser(nestedTableNotice('headerFooter'))
    return false
  }
  const target = innerTableTarget(ih)
  if (!target) return null
  if (!edit) {
    tellUser(nestedTableNotice(target.where))
    return false
  }
  return innerTableServices(services, target)
}

/**
 * A command on a table inside a cell or a text box that came without nestedTableCommand's
 * services would reach the outer table by its numbers: told, and left alone.
 */
function outsideScope(bridge, cellPath) {
  if (depthOf(cellPath) < 2 || innerTableOf(bridge)) return false
  // the path alone does not say whether it starts in a text box
  tellUser(nestedTableNotice('either'))
  return true
}

const digitOf = (n) => String(n % 10)

/**
 * The key that applies the style at this place in the document's style list (0 for the
 * first), or '' past the tenth: what the style lists show beside a name, as Hangul does.
 */
export function styleKeyLabel(index) {
  return Number.isInteger(index) && index >= 0 && index < STYLE_KEYS
    ? `Ctrl+${digitOf(index + 1)}`
    : ''
}

/** The style dialog's two move buttons, in the studio's language: [up, down]. */
export function styleMoveLabels() {
  return koreanUi ? ['한 줄 위로 이동', '한 줄 아래로 이동'] : ['Move Up', 'Move Down']
}

/**
 * Hangul's 한 줄 위로/아래로 in the style dialog: the style moves one place in the document's
 * style list (step -1 up, 1 down), and with it the key that applies it (Ctrl+1..0 reach the
 * first ten). Only the styles' numbers change; the engine moves every reference along, so
 * each paragraph keeps its style and its look. Each move is one undo step.
 *
 * 바탕글 stays first: a deleted style's paragraphs go to the first style.
 *
 * @returns {number | null} the style's new number, or null when it did not move
 */
export function moveStyleInList(wasm, services, eventBus, styleId, step) {
  if (!wasm || !Number.isInteger(styleId) || (step !== 1 && step !== -1)) return null
  try {
    const count = wasm.getStyleList().length
    const to = styleId + step
    if (styleId === 0 || to === 0) {
      if (styleId < count) {
        tellUser(
          koreanUi
            ? '바탕글은 스타일 목록의 첫 자리에 둡니다.'
            : 'The first style keeps its place at the top of the list.',
        )
      }
      return null
    }
    if (styleId < 0 || styleId >= count || to >= count) return null
    const ih = services?.getInputHandler?.()
    if (ih) {
      const position = ih.getPosition()
      let before = null
      const move = (bridge, from, target) => {
        if (!bridge.moveStyle(from, target)) throw new Error('the style did not move')
      }
      const discard = (bridge) => {
        if (before === null) return
        bridge.discardSnapshot(before)
        before = null
      }
      ih.executeOperation({
        kind: 'command',
        command: {
          type: 'moveStyle',
          timestamp: Date.now(),
          execute(bridge) {
            before ??= bridge.saveSnapshot()
            try {
              move(bridge, styleId, to)
            } catch (err) {
              discard(bridge)
              throw err
            }
            return { ...position }
          },
          undo(bridge) {
            // Reverse the live clipboard mapping, then recover the document's original raw streams.
            move(bridge, to, styleId)
            bridge.restoreSnapshot(before)
            return { ...position }
          },
          mergeWith: () => null,
          snapshotResourceCount: () => (before === null ? 0 : 1),
          discard,
        },
      })
    } else {
      if (!wasm.moveStyle(styleId, to)) return null
      eventBus?.emit?.('document-changed')
    }
    return to
  } catch (err) {
    console.warn('[hancom-keys] moveStyleInList failed:', err)
    return null
  }
}

/**
 * Shows each style's key beside its name in the toolbar's style list while the list is in
 * use. The names themselves stay as they are (an option's label, not its text): the closed
 * box is too narrow for both, and the plugin compares the text with the document's styles.
 */
export function installStyleKeyHints(doc) {
  const select = doc?.querySelector?.('#style-name')
  if (!select || select.dataset.ieumStyleKeys) return
  select.dataset.ieumStyleKeys = 'on'
  const show = () => {
    Array.from(select.options).forEach((option, index) => {
      const key = styleKeyLabel(index)
      if (key) option.label = `${option.textContent}\u2003${key}`
      else option.removeAttribute('label')
    })
  }
  const hide = () => {
    for (const option of select.options) option.removeAttribute('label')
  }
  for (const type of ['pointerdown', 'mousedown', 'keydown', 'focus']) {
    select.addEventListener(type, show)
  }
  for (const type of ['change', 'blur']) select.addEventListener(type, hide)
}

/**
 * The studio's entries Hangul gives another meaning, or that only stood in for a key a browser
 * keeps. Each is found by its key and command; adaptToHancom drops them.
 */
export const REMOVED_SHORTCUTS = [
  // Hangul's Ctrl+Y deletes the line; redo stays on Ctrl+Shift+Z, as in Hangul
  [{ key: 'y', ctrl: true }, 'edit:redo'],
  // stand-ins for Ctrl+Shift+R/C/T; Hangul's Alt+Shift+C is "normal shape", Alt+Shift+H a macro
  [{ key: 'h', alt: true, shift: true }, 'format:align-right'],
  [{ key: 'ㅗ', alt: true, shift: true }, 'format:align-right'],
  [{ key: 'c', alt: true, shift: true }, 'format:align-center'],
  [{ key: 'ㅊ', alt: true, shift: true }, 'format:align-center'],
  [{ key: 'd', alt: true, shift: true }, 'format:align-distribute'],
  [{ key: 'ㅇ', alt: true, shift: true }, 'format:align-distribute'],
  // Hangul's Ctrl+0 is the tenth style; 100% stays on Ctrl+G,Q, as in Hangul
  [{ key: '0', ctrl: true }, 'view:zoom-100'],
  // Ctrl+F opens the left workpane Find tab; the editor's own find dialog stays on Ctrl+Q,F
  [{ key: 'f', ctrl: true }, 'edit:find'],
]

/** Hangul's keys the studio lacks, ahead of its own so they win a tie. */
export const ADDED_SHORTCUTS = [
  [{ key: 'f', code: 'KeyF', ctrl: true }, 'ieum:workpane-find'],
  [{ key: 'y', code: 'KeyY', ctrl: true }, 'ieum:delete-line'],
  [{ key: 'c', code: 'KeyC', ctrl: true, shift: true }, 'format:align-center'],
  [{ key: 'r', code: 'KeyR', ctrl: true, shift: true }, 'format:align-right'],
  [{ key: 't', code: 'KeyT', ctrl: true, shift: true }, 'format:align-distribute'],
  [{ key: 'f10', ctrl: true }, 'insert:symbols'],
  [{ key: 'insert', code: 'Insert', alt: true }, 'table:insert-row-col'],
  // Hangul's 한자로 바꾸기; the Hanja key itself comes up alone (installHanjaKey)
  [{ key: 'f9', code: 'F9' }, 'ieum:hanja'],
  // the character keys of a selection (Hangul: 보통 모양, 위 첨자, 아래 첨자, 진하게, 기울임, 밑줄)
  [{ key: 'c', code: 'KeyC', alt: true, shift: true }, 'ieum:normal-shape'],
  [{ key: 'p', code: 'KeyP', alt: true, shift: true }, 'format:superscript'],
  [{ key: 's', code: 'KeyS', alt: true, shift: true }, 'format:subscript'],
  [{ key: 'b', code: 'KeyB', alt: true, shift: true }, 'format:bold'],
  [{ key: 'i', code: 'KeyI', alt: true, shift: true }, 'format:italic'],
  [{ key: 'u', code: 'KeyU', alt: true, shift: true }, 'format:underline'],
  // as in the app's other editors; on a Mac, Cmd+H (hide) never reaches the page
  [{ key: 'h', code: 'KeyH', ctrl: true }, 'edit:find-replace'],
  ...Array.from({ length: STYLE_KEYS }, (_, i) => [
    { key: digitOf(i + 1), code: `Digit${digitOf(i + 1)}`, ctrl: true },
    `ieum:style-${i + 1}`,
  ]),
  ...Array.from({ length: STYLE_KEYS }, (_, i) => [
    { key: digitOf(i + 1), code: `Digit${digitOf(i + 1)}`, ctrl: true, alt: true },
    `ieum:style-${i + 1}`,
  ]),
]

const sameDef = (a, b) =>
  a.key === b.key &&
  (a.code ?? null) === (b.code ?? null) &&
  !!a.ctrl === !!b.ctrl &&
  !!a.shift === !!b.shift &&
  !!a.alt === !!b.alt &&
  (a.platform ?? null) === (b.platform ?? null)

/** Turns the studio's shortcut table (in place: the studio holds the one array) into Hangul's. */
export function adaptToHancom(shortcuts) {
  for (const [def, id] of REMOVED_SHORTCUTS) {
    const at = shortcuts.findIndex(([d, c]) => c === id && sameDef(d, def))
    if (at !== -1) shortcuts.splice(at, 1)
  }
  shortcuts.unshift(...ADDED_SHORTCUTS)
  return shortcuts
}

/** The menu labels that follow the keys; the studio shows these next to its menu items. */
export const LABELS = {
  'edit:find': 'Ctrl+Q,F',
  'format:align-center': 'Ctrl+Shift+C',
  'format:align-right': 'Ctrl+Shift+R',
  'format:align-distribute': 'Ctrl+Shift+T',
  'insert:symbols': 'Ctrl+F10',
  'table:create': 'Ctrl+N,T',
  'insert:footnote': 'Ctrl+N,N',
  'insert:endnote': 'Ctrl+N,E',
  'page:header-create': 'Ctrl+N,H',
  'insert:image': 'Ctrl+N,I',
  'insert:textbox': 'Ctrl+N,B',
  'insert:equation': 'Ctrl+N,M',
  'insert:caption-toggle': 'Ctrl+N,C',
  'table:caption-toggle': 'Ctrl+N,C',
  'page:hide': 'Ctrl+N,S',
  'page:section-settings': 'Ctrl+N,G',
  'table:split': 'Ctrl+N,A',
  'table:insert-row-col': 'Alt+Insert',
  'table:attach': 'Ctrl+N,Z',
  'table:formula': 'Ctrl+N,F',
  'field:edit': 'Ctrl+N,K',
  'insert:hyperlink': 'Ctrl+K,H',
  'insert:field': 'Ctrl+K,E',
  // the cell block's letters (CELL_BLOCK_KEYS)
  'table:cell-props': 'P',
  'table:border-each': 'L',
  'table:border-one': 'B',
}

/**
 * Labels for keys the app takes before the editor outside a Mac: Alt+V is Hangul's "save as"
 * there (the main process takes it), so rhwp's Alt+V,T for transparent lines no longer starts.
 */
export const LABELS_GONE_OFF_MAC = ['view:border-transparent']

const onMac = () => /Mac/.test(globalThis.navigator?.platform ?? '')

/** The command definition with Hangul's key next to it, when its key changed. */
export function withHancomLabel(def, mac = onMac()) {
  if (!mac && LABELS_GONE_OFF_MAC.includes(def.id) && def.shortcutLabel) {
    return { ...def, shortcutLabel: undefined }
  }
  const label = LABELS[def.id]
  return label && def.shortcutLabel !== label ? { ...def, shortcutLabel: label } : def
}

/**
 * The keys the main process takes before the editor and hands back when the caret says they are
 * Hangul's table keys (decision 0060): Ctrl+Shift+S in a cell block is the block sum (elsewhere
 * "save as"), Ctrl+Shift+H in a table cell is the horizontal sum (elsewhere "home"). The main
 * process calls `window.__ieumHancomKey(name)` in the editor frame; true means it was done here.
 */
export const MAIN_PROCESS_KEYS = {
  'ctrl-shift-s': (ih, dispatcher) =>
    !!ih?.cursor?.isInCellSelectionMode?.() && dispatcher.isEnabled('table:block-sum')
      ? dispatcher.dispatch('table:block-sum')
      : false,
  'ctrl-shift-h': (ih, dispatcher) =>
    dispatcher.isEnabled(EASY_FORMULAS.h.id) ? dispatcher.dispatch(EASY_FORMULAS.h.id) : false,
  // Ctrl+Tab in a table cell is Hangul's tab character; the shell asks before switching tabs
  'ctrl-tab': (ih) => {
    const cursor = ih?.cursor
    if (!cursor?.isInCell?.() || cursor.isInTextBox?.() || cursor.isInCellSelectionMode?.()) {
      return false
    }
    if (ih.isFormMode?.() || !insertTabCommand) return false
    ih.executeOperation({
      kind: 'command',
      command: new insertTabCommand(ih.getCursorPosition()),
    })
    return true
  },
  // Ctrl+Shift+Tab in a table cell is Hangul's 빠른 내어쓰기: the paragraph's lines after the
  // first line up at the caret, as Shift+Tab does in the body; elsewhere the previous tab
  'ctrl-shift-tab': (ih) => {
    const cursor = ih?.cursor
    if (!cursor?.isInCell?.() || cursor.isInTextBox?.() || cursor.isInCellSelectionMode?.()) {
      return false
    }
    if (ih.isFormMode?.() || typeof ih.applyHangingIndentAtCursor !== 'function') return false
    ih.applyHangingIndentAtCursor()
    return true
  },
  // Ctrl+E is taken by the main process before the page sees it. In a cell block it
  // empties the cells, on a selected table it deletes the table, on a selected picture
  // or drawing object it deletes the object, elsewhere it deletes the selection, as the
  // studio's own command does.
  'ctrl-e': (ih, dispatcher) => {
    const cursor = ih?.cursor
    if (cursor?.isInCellSelectionMode?.()) {
      clearCellBlock(ih)
      return true
    }
    if (cursor?.isInTableObjectSelection?.()) {
      const done = dispatcher.isEnabled('table:delete')
        ? dispatcher.dispatch('table:delete')
        : false
      if (done) {
        cursor.exitTableObjectSelection?.()
        ih.eventBus?.emit?.('table-object-selection-changed', false)
      }
      return done
    }
    if (cursor?.isInPictureObjectSelection?.()) {
      return dispatcher.isEnabled('edit:delete') ? dispatcher.dispatch('edit:delete') : false
    }
    // not ours: the main process sends the key on so the page keeps its own meaning
    return false
  },
  'ctrl-c': (ih) => {
    if (ih?.cursor?.isInCellSelectionMode?.() !== true) return false
    copyCellBlock(ih, false)
    return true
  },
  'ctrl-x': (ih) => {
    if (ih?.cursor?.isInCellSelectionMode?.() !== true) return false
    copyCellBlock(ih, true)
    return true
  },
  // Cmd+C/X on macOS. An untaken key there becomes webContents.copy()/cut(): macOS copies only
  // through the menu's roles, never from a resent key. Those reach the page's copy and cut
  // events, which carry selected text but not a table selected as an object; the studio copies
  // an object only from its own keydown, the key that is resent elsewhere. So these take a cell
  // block as Ctrl+C/X do, and a selected picture or table through the edit command that keydown
  // runs (issue #311).
  'cmd-c': (ih, dispatcher) =>
    MAIN_PROCESS_KEYS['ctrl-c'](ih) || copyObject(ih, dispatcher, 'edit:copy'),
  'cmd-x': (ih, dispatcher) =>
    MAIN_PROCESS_KEYS['ctrl-x'](ih) || copyObject(ih, dispatcher, 'edit:cut'),
}

/** A picture or table selected as an object goes through the studio's edit command. */
function copyObject(ih, dispatcher, commandId) {
  const cursor = ih?.cursor
  if (!cursor?.isInPictureObjectSelection?.() && !cursor?.isInTableObjectSelection?.()) {
    return false
  }
  // the studio's keydown takes the key even when the command cannot run (a form), so does this
  dispatcher.dispatch(commandId)
  return true
}

const FOCUSED_FRAME_KEYS = new Set([
  'ctrl-c',
  'ctrl-x',
  'cmd-c',
  'cmd-x',
  'ctrl-e',
  'ctrl-tab',
  'ctrl-shift-tab',
])

/** Opens the window function the main process asks; see MAIN_PROCESS_KEYS. */
export function installHancomMainKeys(win, getInputHandler, dispatcher) {
  win.__ieumHancomKey = (name) => {
    // an open dialog has the keys: nothing happens to the cells behind it
    if (dialogOpen(win.document)) return dialogTakesKey(name)
    const take = MAIN_PROCESS_KEYS[name]
    if (!take) return false
    // clipboard keys and Ctrl+(Shift+)Tab belong to the page when focus is outside the editor
    // (the AI panel, a dialog); only the focused editor frame may take them
    if (
      FOCUSED_FRAME_KEYS.has(name) &&
      typeof win.document?.hasFocus === 'function' &&
      !win.document.hasFocus()
    ) {
      return false
    }
    try {
      return take(getInputHandler(), dispatcher) === true
    } catch {
      return false
    }
  }
}

const MODIFIER_KEYS = new Set([
  'Control',
  'Shift',
  'Alt',
  'Meta',
  'AltGraph',
  'CapsLock',
  'HangulMode',
  'HanjaMode',
])

// Dubeolsik jamo to the latin key they sit on, for a key reported by its letter alone
const JAMO = {
  ㅂ: 'q',
  ㅈ: 'w',
  ㄷ: 'e',
  ㄱ: 'r',
  ㅅ: 't',
  ㅛ: 'y',
  ㅕ: 'u',
  ㅑ: 'i',
  ㅐ: 'o',
  ㅔ: 'p',
  ㅁ: 'a',
  ㄴ: 's',
  ㅇ: 'd',
  ㄹ: 'f',
  ㅎ: 'g',
  ㅗ: 'h',
  ㅓ: 'j',
  ㅏ: 'k',
  ㅣ: 'l',
  ㅋ: 'z',
  ㅌ: 'x',
  ㅊ: 'c',
  ㅍ: 'v',
  ㅠ: 'b',
  ㅜ: 'n',
  ㅡ: 'm',
}

/**
 * The letter or digit a key sits on, whatever the input language. A Korean IME reports the key as
 * "Process" (keyCode 229) while it composes, so the physical key comes first.
 */
export function letterOf(e) {
  const code = e.code ?? ''
  if (/^Key[A-Z]$/.test(code)) return code.slice(3).toLowerCase()
  if (/^Digit[0-9]$/.test(code)) return code.slice(5)
  const key = (e.key ?? '').toLowerCase()
  if (/^[a-z0-9]$/.test(key)) return key
  return JAMO[e.key] ?? null
}

/** A blank that Hangul counts as an opening quote's neighbour: space, tab, no-break space. */
const QUOTE_OPENS_AFTER = /^\s$/

/**
 * Hangul's 빠른 교정 for quotes (도구 → 빠른 교정 → 빠른 교정 내용 → 입력 자동 서식): a straight
 * quote typed into the document becomes a curly one — opening after a blank or at the start of a
 * paragraph, closing after any other character. What is pasted or dropped keeps what it carries,
 * and so does what an input method is still composing.
 *
 * Called from the studio's own input handling (build patch studio-quick-correct) with the text its
 * hidden input holds and the input event's type; the answer is the text to put in the document.
 */
export function quickCorrectTyped(ih, value, inputType) {
  if (value !== '"' && value !== "'") return value
  if (inputType && inputType !== 'insertText') return value
  if (ih?.isComposing) return value
  const cursor = ih?.cursor
  if (!cursor) return value
  // a header, a footer and a note keep the character they were given: the caret's offset there is
  // not the one the paragraph's text is read from
  if (cursor.isInHeaderFooter?.() || cursor.isInFootnote?.()) return value
  const before = characterBefore(ih)
  const opening = before === '' || QUOTE_OPENS_AFTER.test(before)
  if (value === '"') return opening ? '\u201C' : '\u201D'
  return opening ? '\u2018' : '\u2019'
}

/** The character just before the caret; '' at a paragraph's start, and when it cannot be read. */
function characterBefore(ih) {
  try {
    const pos = ih.getCursorPosition?.()
    if (!pos || !(pos.charOffset > 0)) return ''
    return ih.getTextAt?.({ ...pos, charOffset: pos.charOffset - 1 }, 1) ?? ''
  } catch {
    return ''
  }
}

/**
 * The first key of a sequence: Ctrl (or Cmd, see META_CHORDS) with a chord letter, no Shift or
 * Alt. Takes the key and waits for the second one. Works while the IME composes.
 */
export function hancomChordStart(ih, e) {
  if (e.shiftKey || e.altKey) return false
  const first = letterOf(e)
  if (!first || !CHORDS[first]) return false
  if (!(e.ctrlKey || (e.metaKey && META_CHORDS.has(first)))) return false
  e.preventDefault()
  ih._hancomChord = first
  // a Korean IME that was composing hands the same press over twice: as "Process" (229) while
  // it composes, and again as the plain key once it has committed (Windows, 2026-10-22)
  ih._hancomChordIme = imeReported(e) ? { code: e.code, at: e.timeStamp ?? 0 } : null
  return true
}

/** How long after the IME's first report its repeat of the same press may come. */
const IME_REPEAT_MS = 500

const imeReported = (e) => e.key === 'Process' || e.keyCode === 229

// a modifier the IME reports as "Process" while it composes still names itself in the code
const isModifier = (e) =>
  MODIFIER_KEYS.has(e.key) || /^(Control|Shift|Alt|Meta)(Left|Right)$/.test(e.code ?? '')

/**
 * The second key of a sequence, when one is waiting. A key the sequence has no command for drops
 * it and goes on as a key of its own, as the studio's sequences did. A letter the IME was about
 * to compose is kept out of the document.
 */
export function hancomChordKey(ih, e) {
  const first = ih._hancomChord
  if (!first || isModifier(e)) return false
  const ime = ih._hancomChordIme
  ih._hancomChordIme = null
  if (
    ime &&
    e.code === ime.code &&
    (e.ctrlKey || e.metaKey) &&
    !imeReported(e) &&
    (e.timeStamp ?? 0) - ime.at < IME_REPEAT_MS
  ) {
    // the IME's second report of the first key: still waiting for the second key
    e.preventDefault()
    return true
  }
  ih._hancomChord = null
  const second = letterOf(e)
  const target = second ? CHORDS[first][second] : undefined
  const dispatcher = ih.dispatcher
  if (!target || !dispatcher) return false
  e.preventDefault()
  ih._cellBlockLetterImeGuard?.arm(e)
  const ids = Array.isArray(target) ? target : [target]
  dispatcher.dispatch(ids.find((id) => dispatcher.isEnabled(id)) ?? ids[0])
  return true
}

/**
 * Hangul's easy formulas (쉬운 계산식): Ctrl+Shift+letter with the caret in a table cell puts the
 * sum, average or product of the cells to its left or above it in that cell.
 */
export const EASY_FORMULAS = {
  h: { id: 'ieum:easy-sum-left', func: 'SUM', range: 'LEFT', ko: '가로 합계', en: 'Sum Left' },
  v: { id: 'ieum:easy-sum-above', func: 'SUM', range: 'ABOVE', ko: '세로 합계', en: 'Sum Above' },
  j: { id: 'ieum:easy-avg-left', func: 'AVG', range: 'LEFT', ko: '가로 평균', en: 'Average Left' },
  b: {
    id: 'ieum:easy-avg-above',
    func: 'AVG',
    range: 'ABOVE',
    ko: '세로 평균',
    en: 'Average Above',
  },
  k: {
    id: 'ieum:easy-product-left',
    func: 'PRODUCT',
    range: 'LEFT',
    ko: '가로 곱',
    en: 'Product Left',
  },
  n: {
    id: 'ieum:easy-product-above',
    func: 'PRODUCT',
    range: 'ABOVE',
    ko: '세로 곱',
    en: 'Product Above',
  },
}

/**
 * Hancom's table-object keys (표를 선택한 상태에서): P opens the table/cell properties,
 * T flips the table, L/C open the cell border/background dialogs, and Ctrl+E deletes the
 * table. Called before the studio's object-selection branch, which would otherwise close
 * the selection and type the letter into the document.
 */
const TABLE_OBJECT_KEYS = {
  p: 'table:cell-props',
  t: 'ieum:table-transpose',
  l: 'ieum:table-border-each',
  c: 'ieum:table-border-background',
}

/** Arrow keys as the directions the table commands take. */
const ARROWS = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' }

/**
 * An arrow that sizes rows, columns or a table (the command `id`), one step for each press and
 * more while it is held. One step in a long document can take longer than the keyboard waits
 * between two repeats; the repeats that came meanwhile are let go, or the table would go on
 * changing after the key is up.
 */
function sizeByKey(ih, e, id) {
  e.preventDefault()
  const waited = e.repeat === true && e.timeStamp < (ih._ieumSizedAt ?? 0)
  if (waited || !ih.dispatcher?.isEnabled?.(id)) return true
  ih.dispatcher.dispatch(id, { direction: ARROWS[e.key] })
  ih._ieumSizedAt = performance.now()
  return true
}

export function hancomTableObjectKey(ih, e) {
  const cursor = ih?.cursor
  if (!cursor?.isInTableObjectSelection?.()) return false
  const dispatcher = ih.dispatcher
  if (!dispatcher) return false
  // Hangul's first cell of the selected table: F5 opens a cell block there
  if (e.key === 'F5' && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) {
    e.preventDefault()
    firstCellOfSelectedTable(ih)
    return true
  }
  // A plain arrow moves the selected table, by the outer table's numbers: for a table inside
  // a cell or a text box it would move the outer one, so the key stops here with the reason.
  if (ARROWS[e.key] && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) {
    const where = nestedTableAt(ih)
    if (!where) return false
    e.preventDefault()
    tellUser(nestedTableNotice(where))
    return true
  }
  if (e.key === 'Tab' && !e.ctrlKey && !e.metaKey && !e.altKey) {
    e.preventDefault()
    selectNextObject(ih, e.shiftKey ? -1 : 1)
    return true
  }
  // Shift+arrow resizes the table, Shift+PageUp/Down changes its order, Shift+Home/End
  // its text wrapping (Hancom's table-object shortcuts)
  if (e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) {
    if (ARROWS[e.key]) return sizeByKey(ih, e, 'ieum:table-resize')
    const order = e.key === 'PageUp' ? 'front' : e.key === 'PageDown' ? 'back' : null
    if (order) {
      e.preventDefault()
      if (dispatcher.isEnabled('ieum:table-order')) {
        dispatcher.dispatch('ieum:table-order', { mode: order })
      }
      return true
    }
    const wrap = e.key === 'Home' ? 'front' : e.key === 'End' ? 'back' : null
    if (wrap) {
      e.preventDefault()
      if (dispatcher.isEnabled('ieum:table-wrap')) {
        dispatcher.dispatch('ieum:table-wrap', { mode: wrap })
      }
      return true
    }
    return false
  }
  if (e.altKey) return false
  const withCtrl = e.ctrlKey || e.metaKey
  if (e.key === 'Enter' && !withCtrl) {
    // Hangul goes into the table's first cell. After Esc in one of its cells, which selects the
    // table here only, the caret is still in that cell, and the studio goes back there
    if (caretInSelectedTable(ih)) return false
    e.preventDefault()
    enterSelectedTable(ih)
    return true
  }
  const letter = letterOf(e)
  const id = withCtrl ? undefined : TABLE_OBJECT_KEYS[letter]
  if (!id && typesText(e)) {
    // Hangul does nothing on a letter, and the table stays selected; the studio let go of it and
    // typed into the text
    e.preventDefault()
    ih._cellBlockLetterImeGuard?.arm(e)
    return true
  }
  if (!letter) return false
  if (withCtrl) {
    if (letter !== 'e') return false
    // Hangul deletes the selected object with Ctrl+E; the table's Delete path does it
    e.preventDefault()
    if (dispatcher.isEnabled('table:delete') && dispatcher.dispatch('table:delete')) {
      // the table is gone: leave the object selection so the next key is not read against it
      ih.cursor.exitTableObjectSelection?.()
      ih.eventBus?.emit?.('table-object-selection-changed', false)
    }
    return true
  }
  // one of our keys: keep the letter out even when the command cannot run
  e.preventDefault()
  ih._cellBlockLetterImeGuard?.arm(e)
  if (dispatcher.isEnabled(id)) dispatcher.dispatch(id)
  return true
}

/** Hangul's steps for a selected picture or drawing object (help: 개체 이동하기). */
export const OBJECT_MOVE_STEP_MM = 0.2
export const OBJECT_SIZE_STEP_MM = 1

/** The objects Tab goes through and Alt+click picks: the studio's picture-like ones and tables. */
const CYCLED_OBJECT_TYPES = new Set(['image', 'shape', 'group', 'ole', 'equation', 'table'])

/**
 * Hancom's keys with a picture or drawing object selected (단축키 일람, 개체를 선택한 상태에서):
 * arrows move it 0.2 mm and Shift+arrows size it 1 mm, Tab/Shift+Tab select the next/previous
 * object on the page, Shift+PageUp/Down put it in front of/behind the other objects, Shift+Home/End
 * in front of/behind the text, G/U group and ungroup, L opens its line tab, C the fill tab of a
 * drawing object, Ctrl+E deletes it, Ctrl+Insert copies it and Shift+Delete cuts it. The first key
 * of a sequence keeps it selected, so Ctrl+N,C captions it. Called before the studio's
 * object-selection branch, which would close the selection on these keys and type a letter into
 * the document; P, Delete, Enter, Esc and Ctrl+C/X/V stay with the studio.
 */
export function hancomPictureObjectKey(ih, e) {
  const cursor = ih?.cursor
  if (!cursor?.isInPictureObjectSelection?.()) return false
  const dispatcher = ih.dispatcher
  if (!dispatcher) return false
  const ctrl = e.ctrlKey || e.metaKey
  if (ctrl && !e.shiftKey && !e.altKey && hancomChordStart(ih, e)) return true
  if (e.altKey) return false
  if (ARROWS[e.key] && !ctrl) {
    // a move step the user set in the studio's 격자 설정 (표/개체 이동) is theirs to keep
    if (ih.ieumGridStepSet) return false
    e.preventDefault()
    stepSelectedObject(ih, e.key, e.shiftKey)
    return true
  }
  if (e.key === 'Tab' && !ctrl) {
    e.preventDefault()
    selectNextObject(ih, e.shiftKey ? -1 : 1)
    return true
  }
  if (e.shiftKey && !ctrl) {
    if (e.key === 'PageUp' || e.key === 'PageDown') {
      e.preventDefault()
      orderSelectedObject(ih, e.key === 'PageUp' ? 'front' : 'back')
      return true
    }
    if (e.key === 'Home' || e.key === 'End') {
      e.preventDefault()
      wrapSelectedObjects(ih, e.key === 'Home' ? 'InFrontOfText' : 'BehindText')
      return true
    }
    if (e.key === 'Delete') {
      e.preventDefault()
      dispatcher.dispatch('edit:cut')
      return true
    }
    return false
  }
  if (ctrl) {
    if (e.shiftKey) return false
    if (e.key === 'Insert') {
      e.preventDefault()
      dispatcher.dispatch('edit:copy')
      return true
    }
    if (letterOf(e) !== 'e') return false
    e.preventDefault()
    dispatcher.dispatch('edit:delete')
    return true
  }
  const letter = letterOf(e)
  if (!['g', 'u', 'l', 'c'].includes(letter)) return false
  // one of our letters: keep it out of the document even when it does nothing here
  e.preventDefault()
  ih._cellBlockLetterImeGuard?.arm(e)
  const ref = cursor.getSelectedPictureRef?.()
  if (letter === 'g') {
    if (dispatcher.isEnabled('insert:group-shapes')) dispatcher.dispatch('insert:group-shapes')
  } else if (letter === 'u') {
    if (ref?.type === 'group' && dispatcher.isEnabled('insert:ungroup-shapes')) {
      dispatcher.dispatch('insert:ungroup-shapes')
    }
  } else if (ref && ref.type !== 'equation' && (letter === 'l' || ref.type !== 'image')) {
    // a picture has no fill tab: Hangul's C is for drawing objects and text boxes
    openObjectTab(dispatcher, letter === 'l' ? 'line' : 'fill')
  }
  return true
}

/** An arrow with the studio's own move or size, at Hangul's step instead of the grid's. */
function stepSelectedObject(ih, key, size) {
  const kept = ih.gridStepMm
  ih.gridStepMm = size ? OBJECT_SIZE_STEP_MM : OBJECT_MOVE_STEP_MM
  try {
    if (size) ih.resizeSelectedPicture(key)
    else ih.moveSelectedPicture(key)
  } finally {
    ih.gridStepMm = kept
  }
}

/** Compares two document paths (the layout's stableIndex), shorter first on a common start. */
function comparePaths(a, b) {
  for (let i = 0; i < Math.min(a.length, b.length); i += 1) {
    if (a[i] !== b[i]) return a[i] - b[i]
  }
  return a.length - b.length
}

/**
 * The page's objects in document order, as Tab goes through them: body objects the studio selects
 * as pictures (not the master page's decorations, not header or footer objects).
 *
 * The engine puts every body object with wrap='behindText' on plane 1; only plane-1 entries
 * without behindText wrap are excluded here as master-page decorations.
 */
export function cycledObjects(controls) {
  return controls
    .filter(
      (c) =>
        CYCLED_OBJECT_TYPES.has(c.type) &&
        c.secIdx !== undefined &&
        c.paraIdx !== undefined &&
        c.controlIdx !== undefined &&
        !c.headerFooter &&
        (c.plane !== 1 || c.wrap === 'behindText'),
    )
    .map((c) => ({ c, path: c.stableIndex ?? [c.secIdx, c.paraIdx, c.controlIdx] }))
    .sort((a, b) => comparePaths(a.path, b.path))
    .map(({ c }) => c)
}

/**
 * Filters out non-body layout entries that the engine serialises without a master-page flag
 * (master-page shapes or pictures on plane 3, or plane 1 with wrap='behindText', whose paraIdx
 * refers to the master-page sub-list rather than the body). Controls anchored in a header/footer,
 * footnote/endnote, or table cell, and controls on other planes (such as plane 2), cannot be
 * master-page decorations and pass through without an extra property lookup.
 */
export function isResolvableBodyObject(ih, control) {
  if (!control) return false
  if (
    control.headerFooter ||
    control.noteRef ||
    (control.cellPath?.length ?? 0) > 0 ||
    control.cellIdx !== undefined ||
    control.outerTableControlIdx !== undefined
  ) {
    return true
  }
  const mayBeMasterPage =
    control.plane === 3 || (control.plane === 1 && control.wrap === 'behindText')
  if (!mayBeMasterPage) return true
  if (control.type === 'equation') {
    if (typeof ih?.wasm?.getParagraphCount === 'function') {
      try {
        const count = ih.wasm.getParagraphCount(control.secIdx)
        return typeof count !== 'number' || (control.paraIdx >= 0 && control.paraIdx < count)
      } catch {
        return false
      }
    }
    return true
  }
  if (typeof ih?.getObjectProperties !== 'function') return true
  try {
    ih.getObjectProperties({
      sec: control.secIdx,
      ppi: control.paraIdx,
      ci: control.controlIdx,
      type: control.type,
    })
    return true
  } catch {
    return false
  }
}

/**
 * Whether (pageX, pageY) lands inside a non-whitespace text run of getPageTextLayout(pageIdx).
 * Used when clicking over a behind-text object so clicks on actual characters still place the
 * caret while clicks in blank line-end space, empty paragraphs, or margins select the object.
 */
export function pointHitsVisibleText(textLayout, pageX, pageY) {
  const runs = textLayout?.runs
  if (!Array.isArray(runs)) return false
  for (const run of runs) {
    const shown = typeof run.displayText === 'string' ? run.displayText : run.text
    if (typeof shown !== 'string' || shown.trim().length === 0) continue
    if (!(run.w > 0) || !(run.h > 0)) continue
    if (pageX >= run.x && pageX <= run.x + run.w && pageY >= run.y && pageY <= run.y + run.h) {
      return true
    }
  }
  return false
}

/**
 * Orders multi-selected object refs for deletion so removing one control never shifts the
 * control index of a later ref in the same container (section, paragraph, cellPath, ci
 * descending, deduplicated).
 */
export function sortObjectsForDelete(refs) {
  const seen = new Set()
  const unique = []
  for (const ref of refs ?? []) {
    if (!ref) continue
    const key = `${ref.sec}:${ref.ppi}:${ref.ci}:${JSON.stringify(ref.cellPath ?? [])}`
    if (seen.has(key)) continue
    seen.add(key)
    unique.push(ref)
  }
  return unique.sort((a, b) => {
    if ((b.sec ?? 0) !== (a.sec ?? 0)) return (b.sec ?? 0) - (a.sec ?? 0)
    if ((b.ppi ?? 0) !== (a.ppi ?? 0)) return (b.ppi ?? 0) - (a.ppi ?? 0)
    const pa = a.cellPath ?? []
    const pb = b.cellPath ?? []
    for (let i = 0; i < Math.min(pa.length, pb.length); i += 1) {
      if (pb[i].controlIndex !== pa[i].controlIndex) return pb[i].controlIndex - pa[i].controlIndex
      if (pb[i].cellIndex !== pa[i].cellIndex) return pb[i].cellIndex - pa[i].cellIndex
      if (pb[i].cellParaIndex !== pa[i].cellParaIndex) {
        return pb[i].cellParaIndex - pa[i].cellParaIndex
      }
    }
    if (pb.length !== pa.length) return pb.length - pa.length
    return (b.ci ?? 0) - (a.ci ?? 0)
  })
}

/**
 * A table's page layout entry as the studio names a selected table: one inside a cell by the
 * numbers of the outermost table and the path that ends in the table itself.
 */
function tableRefOf(control) {
  const { secIdx: sec, paraIdx, controlIdx, parentParaIdx, cellPath } = control
  if (!cellPath?.length) return { sec, ppi: paraIdx, ci: controlIdx }
  return {
    sec,
    ppi: parentParaIdx,
    ci: cellPath[0].controlIndex,
    cellPath: [...cellPath, { controlIndex: controlIdx, cellIndex: 0, cellParaIndex: 0 }],
  }
}

const samePath = (a, b) => JSON.stringify(a ?? []) === JSON.stringify(b ?? [])

/** Whether a page layout entry is the object `ref` names. */
function sameObject(control, ref) {
  if (control.type === 'table') {
    const own = tableRefOf(control)
    const names = own.sec === ref.sec && own.ppi === ref.ppi && own.ci === ref.ci
    if (!names || depthOf(own.cellPath) !== depthOf(ref.cellPath)) return false
    return depthOf(own.cellPath) < 2 || throughTable(ref.cellPath, own.cellPath)
  }
  return (
    control.secIdx === ref.sec &&
    control.paraIdx === ref.ppi &&
    control.controlIdx === ref.ci &&
    samePath(control.cellPath, ref.cellPath)
  )
}

/** The object that is selected, as a table or as a picture, and the page it is on. */
function selectedObject(ih) {
  const table = ih.cursor.isInTableObjectSelection?.() ? ih.getSelectedTableRef?.() : null
  if (table) {
    const target = depthOf(table.cellPath) > 1 && { ...table, path: tablePathOf(table.cellPath) }
    const wasm = target ? innerTableBridge(ih.wasm, target) : ih.wasm
    return {
      ref: table,
      page: wasm.getTableCellBboxes(table.sec, table.ppi, table.ci)[0]?.pageIndex,
    }
  }
  const ref = ih.cursor.getSelectedPictureRef?.()
  return ref ? { ref, page: ih.findPictureBbox?.(ref)?.pageIndex ?? ref.pageIndex } : null
}

/**
 * Tab/Shift+Tab: the next/previous object on the selected object's page, round the end. Of the
 * tables only those in the same text or cell, as in Hangul: not one inside another's cell.
 */
function selectNextObject(ih, direction) {
  const { ref, page } = selectedObject(ih) ?? {}
  if (!ref || page === undefined) return false
  // the path to a selected table ends in the table itself, the one to a picture in its paragraph
  const isTable = ih.cursor.isInTableObjectSelection?.() === true
  const place = (ref.cellPath ?? []).slice(0, isTable ? -1 : undefined)
  const isBeside = (c) => c.type !== 'table' || samePath(c.cellPath, place)
  let objects
  try {
    objects = cycledObjects(ih.wasm.getPageControlLayout(page).controls ?? []).filter(
      (c) => isBeside(c) && isResolvableBodyObject(ih, c),
    )
  } catch {
    return false
  }
  if (objects.length === 0) return false
  const at = objects.findIndex((c) => sameObject(c, ref))
  if (at !== -1 && objects.length === 1) return false
  const next =
    at === -1
      ? objects[direction > 0 ? 0 : objects.length - 1]
      : objects[(at + direction + objects.length) % objects.length]
  selectObjectControl(ih, next, page)
  return true
}

/** Selects the object a page layout entry names, as the studio does for a clicked one. */
function selectObjectControl(ih, control, page) {
  ih.cursor.clearSelection?.()
  if (ih.cursor.isInCellSelectionMode?.()) {
    ih.cursor.exitCellSelectionMode?.()
    ih.cellSelectionRenderer?.clear?.()
  }
  const hadTable = ih.cursor.isInTableObjectSelection?.() === true
  ih.exitPictureObjectSelectionIfNeeded?.()
  if (control.type === 'table') {
    const { sec, ppi, ci, cellPath } = tableRefOf(control)
    ih.cursor.enterTableObjectSelectionDirect(sec, ppi, ci, cellPath)
    ih.active = true
    ih.caret?.hide?.()
    ih.fieldMarker?.hide?.()
    ih.selectionRenderer?.clear?.()
    ih.renderTableObjectSelection()
    ih.eventBus.emit('table-object-selection-changed', true)
    ih.eventBus.emit('command-state-changed')
    return
  }
  if (hadTable) ih.cursor.exitTableObjectSelection?.()
  ih.cursor.enterPictureObjectSelectionDirect(
    control.secIdx,
    control.paraIdx,
    control.controlIdx,
    control.type,
    control.cellIdx,
    control.cellParaIdx,
    control.headerFooter,
    control.outerTableControlIdx,
    control.cellPath,
    control.noteRef,
    control.missing,
    page,
  )
  if (hadTable) ih.eventBus.emit('table-object-selection-changed', false)
  ih.active = true
  ih.caret?.hide?.()
  ih.selectionRenderer?.clear?.()
  ih.renderPictureObjectSelection()
  ih.eventBus.emit('picture-object-selection-changed', true)
}

/** Which of two layout entries is drawn above the other: plane, then z-order, then path. */
function drawnAbove(a, b) {
  if ((a.plane ?? 2) !== (b.plane ?? 2)) return (a.plane ?? 2) > (b.plane ?? 2)
  if ((a.zOrder ?? 0) !== (b.zOrder ?? 0)) return (a.zOrder ?? 0) > (b.zOrder ?? 0)
  return comparePaths(a.stableIndex ?? [], b.stableIndex ?? []) > 0
}

/**
 * The objects whose boxes hold a page point, the top one first: what Alt+click goes round.
 * Objects behind the text count too; they are the ones a plain click cannot reach.
 */
export function objectsAtPoint(controls, x, y) {
  return cycledObjects(controls)
    .filter((c) => x >= c.x && x <= c.x + c.w && y >= c.y && y <= c.y + c.h)
    .sort((a, b) => (drawnAbove(a, b) ? -1 : drawnAbove(b, a) ? 1 : 0))
}

/**
 * Whether the object a click picked lies under a table drawn over it at that point. The studio's
 * click test never looks at tables, so a page-sized picture under a table took every click on
 * the table and its cells could not be selected or typed in (external report 2026-12-16): a
 * picture in front of the text under a table in front of the text, and since the behind-text
 * click (studio-behind-text-hit) a picture behind the text under a blank part of a cell. Such a
 * click goes to the table, as in Hangul; Alt+click still reaches the object (objectsAtPoint).
 * An object drawn above the table, and one inside a cell, a note or a header, keep the click.
 */
export function objectUnderTable(controls, ref, x, y) {
  if (!ref || !Array.isArray(controls)) return false
  if (
    ref.headerFooter ||
    ref.noteRef ||
    (ref.cellPath?.length ?? 0) > 0 ||
    ref.cellIdx !== undefined ||
    ref.outerTableControlIdx !== undefined
  ) {
    return false
  }
  const holds = (c) => x >= c.x && x <= c.x + c.w && y >= c.y && y <= c.y + c.h
  const entries = controls.filter(
    (c) =>
      c.type === ref.type &&
      c.secIdx === ref.sec &&
      c.paraIdx === ref.ppi &&
      c.controlIdx === ref.ci &&
      !c.headerFooter &&
      !((c.cellPath?.length ?? 0) > 0),
  )
  const picked = entries.find(holds) ?? entries[0]
  if (!picked) return false
  return controls.some(
    (c) => c.type === 'table' && !c.headerFooter && holds(c) && drawnAbove(c, picked),
  )
}

/**
 * Whether a click inside the box of the selected objects lands on a table drawn over every one of
 * them (objectUnderTable for each). The studio starts moving the selection on any click inside
 * that box, so once a page-sized picture under a table was selected, every click on the table
 * dragged the picture and the selection never let go (external report 2026-12-16, after
 * studio-table-over-object-hit fixed the first click). Such a click drops the selection and goes
 * to the table, as in Hangul (studio-table-over-selected-object). False when the layout cannot be
 * read, so the studio keeps its own behaviour.
 */
export function tableOverSelectedObjects(ih, page, refs, x, y) {
  const list = (Array.isArray(refs) ? refs : [refs]).filter(Boolean)
  if (!list.length) return false
  try {
    const controls = ih.wasm.getPageControlLayout(page).controls
    return list.every((ref) => objectUnderTable(controls, ref, x, y))
  } catch {
    return false
  }
}

/**
 * Hangul's Alt+click (help: 개체 선택, "<Alt>로 선택"): selects the object under the pointer even
 * when another lies over it, and each further Alt+click the next one down, round to the top. A
 * text box is selected as an object, not opened for typing. Called from the studio's mousedown
 * before its own picture handling (studio-hancom-object-alt-click); false leaves the click to it.
 */
export function hancomAltClickObject(ih, e) {
  if (!e?.altKey || e.shiftKey || e.ctrlKey || e.metaKey || e.button !== 0) return false
  const scroll = ih?.container?.querySelector?.('#scroll-content')
  if (!scroll) return false
  const zoom = ih.viewportManager.getZoom()
  const rect = scroll.getBoundingClientRect()
  const cx = e.clientX - rect.left
  const cy = e.clientY - rect.top
  const page = ih.virtualScroll.getPageAtPoint(cx, cy)
  if (page === undefined || page < 0) return false
  const x = (cx - ih.virtualScroll.getPageLeftResolved(page, scroll.clientWidth)) / zoom
  const y = (cy - ih.virtualScroll.getPageOffset(page)) / zoom
  let hits
  try {
    hits = objectsAtPoint(ih.wasm.getPageControlLayout(page).controls ?? [], x, y).filter((c) =>
      isResolvableBodyObject(ih, c),
    )
  } catch {
    return false
  }
  if (hits.length === 0) return false
  e.preventDefault()
  const { ref } = selectedObject(ih) ?? {}
  const at = ref ? hits.findIndex((c) => sameObject(c, ref)) : -1
  selectObjectControl(ih, hits[(at + 1) % hits.length], page)
  ih.textarea?.focus?.()
  return true
}

/**
 * Shift+click in another cell of the caret's table: a block from the caret's cell to that one, as
 * in Hangul; the studio selected the text in between, through the cells. Called from the studio's
 * mousedown once it is on no table line (studio-hancom-table-shift-mouse); false leaves the click
 * to it.
 */
export function hancomShiftClickCell(ih, e) {
  if (!e?.shiftKey || e.altKey || e.ctrlKey || e.metaKey || e.button !== 0) return false
  const { cursor } = ih
  if (cursor.isInCellSelectionMode?.() || cursor.isInTableObjectSelection?.()) return false
  if (cursor.isInPictureObjectSelection?.() || ih.isFormMode?.()) return false
  const from = cursor.getSelection?.()?.anchor ?? ih.getCursorPosition?.()
  if (from?.parentParaIndex === undefined || !isTableCellPosition(ih.wasm, from)) return false
  const to = ih.hitTestFromEvent?.(e)
  if (!to || !sameTableContainer(from, to)) return false
  const [anchor, focus] = [cellInfoAt(ih.wasm, from), cellInfoAt(ih.wasm, to)]
  if (!anchor || !focus) return false
  e.preventDefault()
  cursor.clearSelection?.()
  ih.selectionRenderer?.clear?.()
  if (!cursor.enterCellSelectionMode()) return false
  cursor.setCellSelectionAnchor(anchor.row, anchor.col)
  cursor.advanceCellSelectionPhase()
  cursor.setCellSelectionFocus(focus.row, focus.col)
  ih._ieumShiftCellSelection = false
  ih.caret?.hide?.()
  ih.updateCellSelection?.()
  ih.eventBus?.emit?.('command-state-changed')
  ih.textarea?.focus?.()
  return true
}

/**
 * Shift+PageUp/Down: the selected picture or drawing object goes to the front/back of the
 * objects, in one undo step (vendor/rhwp-core patch 0053 orders pictures with the shapes).
 */
function orderSelectedObject(ih, mode) {
  const ref = ih.cursor.getSelectedPictureRef?.()
  if (!ref || ref.type === 'equation') return false
  if ((ref.cellPath?.length ?? 0) > 0 || ref.headerFooter) return false
  let moved = false
  try {
    ih.executeOperation({
      kind: 'snapshot',
      operationType: 'objectOrder',
      operation: (bridge) => {
        const done = bridge.changeShapeZOrder(ref.sec, ref.ppi, ref.ci, mode)
        if (!done?.ok || !done.moves?.length) return null
        moved = true
        return ih.getCursorPosition()
      },
    })
  } catch {
    return false
  }
  ih.renderPictureObjectSelection()
  return moved
}

/**
 * Shift+Home/End: the selected objects go in front of or behind the text (본문과의 배치), in one
 * undo step. An object placed like a character has no such placement and stays.
 */
function wrapSelectedObjects(ih, textWrap) {
  const refs = ih.cursor.getSelectedPictureRefs?.() ?? []
  const targets = refs.length > 0 ? refs : [ih.cursor.getSelectedPictureRef?.()].filter(Boolean)
  let changed = false
  try {
    ih.executeOperation({
      kind: 'snapshot',
      operationType: 'objectWrap',
      operation: () => {
        for (const ref of targets) {
          const props = ih.getObjectProperties(ref)
          if (props.treatAsChar || props.textWrap === textWrap) continue
          ih.setObjectProperties(ref, { textWrap })
          changed = true
        }
        return changed ? ih.getCursorPosition() : null
      },
    })
  } catch {
    return false
  }
  if (changed) ih.eventBus.emit('document-changed')
  ih.renderPictureObjectSelection()
  return changed
}

/** L/C: the studio's object properties dialog, on its line or fill tab. */
function openObjectTab(dispatcher, tab) {
  if (!dispatcher.isEnabled('format:object-properties')) return false
  dispatcher.dispatch('format:object-properties')
  const tabs = globalThis.document?.querySelectorAll?.(`.dialog-tab[data-tab="${tab}"]`)
  const button = tabs?.[tabs.length - 1]
  button?.click()
  return Boolean(button)
}

/**
 * The caret at the start of the selected table's first cell, and the table no longer selected. Works
 * for a table in a cell too, through the cursor's path-aware cell move.
 */
function enterSelectedTable(ih) {
  const ref = ih?.getSelectedTableRef?.()
  if (!ref) return false
  const { cursor } = ih
  cursor.exitTableObjectSelection?.()
  try {
    cursor.moveToCellByIndex?.(ref.sec, ref.ppi, ref.ci, ref.cellPath, 0, 'start')
  } catch {
    return false
  }
  ih.eventBus?.emit?.('table-object-selection-changed', false)
  ih.updateCaret?.()
  return true
}

/** Whether the caret is in a cell of the selected table, or deeper in one. */
function caretInSelectedTable(ih) {
  const ref = ih.getSelectedTableRef?.()
  const pos = ih.getCursorPosition?.()
  if (!ref || pos?.sectionIndex !== ref.sec || pos.parentParaIndex !== ref.ppi) return false
  if (depthOf(ref.cellPath) > 1) return throughTable(pos.cellPath, tablePathOf(ref.cellPath))
  return (pos.cellPath?.[0]?.controlIndex ?? pos.controlIndex) === ref.ci
}

/** Hangul's F5 on a selected table: a cell block on its first cell. */
function firstCellOfSelectedTable(ih) {
  if (!enterSelectedTable(ih) || !ih.cursor.enterCellSelectionMode?.()) return false
  ih.caret?.hide?.()
  ih.updateCellSelection?.()
  return true
}

/** Shift+F5: the caret's cell, with the block ready to grow by the arrow keys. */
function growCellSelection(ih) {
  const { cursor } = ih
  if (!cursor.enterCellSelectionMode()) return
  cursor.advanceCellSelectionPhase()
  ih._ieumShiftCellSelection = false
  cursor.clearSelection()
  ih.selectionRenderer?.clear?.()
  ih.caret?.hide?.()
  ih.updateCellSelection?.()
}

/**
 * The table the caret's cell is in with the services that reach it, a table inside a cell or a
 * text box by its path, and the cell's number. Null outside a table.
 */
function caretTable(ih) {
  const pos = ih?.getCursorPosition?.()
  if (!pos || !isTableCellPosition(ih.wasm, pos)) return null
  const { cellPath } = pos
  const inner = innerTableTarget(ih)
  if (!inner) {
    const at = { sec: pos.sectionIndex, ppi: pos.parentParaIndex, ci: pos.controlIndex }
    return { wasm: ih.wasm, at, cellPath, cellIdx: pos.cellIndex }
  }
  const { sec, ppi, ci } = inner
  const wasm = innerTableBridge(ih.wasm, inner)
  return { wasm, at: { sec, ppi, ci }, cellPath, cellIdx: cellPath[cellPath.length - 1].cellIndex }
}

/** Going from cell to cell and picking cells by the keys (table-keys.mjs). */
const tableKeys = createTableKeys({ caretTable })

/**
 * Shift+Esc: leave the table. A table in a cell returns to the outer cell; a body table
 * goes to the paragraph after it (or the end of its own paragraph when it is the last).
 */
function leaveTable(ih) {
  const cursor = ih?.cursor
  const pos = ih?.getCursorPosition?.()
  if (!cursor || !pos) return false
  if (cursor.isInCellSelectionMode?.()) {
    cursor.exitCellSelectionMode?.()
    ih.updateCaret?.()
  }
  const path = pos.cellPath ?? []
  if (path.length > 1) {
    const outer = path.slice(0, -1)
    const last = outer[outer.length - 1]
    cursor.clearSelection?.()
    cursor.moveTo?.({
      sectionIndex: pos.sectionIndex,
      paragraphIndex: last.cellParaIndex,
      charOffset: 0,
      parentParaIndex: pos.parentParaIndex,
      controlIndex: outer[0].controlIndex,
      cellIndex: last.cellIndex,
      cellParaIndex: last.cellParaIndex,
      cellPath: outer,
      ...(pos.isTextBox && outer.length === 1 ? { isTextBox: true } : {}),
    })
    ih.updateCaret?.()
    return true
  }
  const ppi = pos.parentParaIndex
  if (ppi === undefined) return false
  try {
    const count = ih.wasm.getParagraphCount(pos.sectionIndex)
    const target = ppi + 1 < count ? ppi + 1 : ppi
    const offset = target === ppi ? ih.wasm.getParagraphLength(pos.sectionIndex, ppi) : 0
    cursor.clearSelection?.()
    cursor.moveTo?.({ sectionIndex: pos.sectionIndex, paragraphIndex: target, charOffset: offset })
    ih.updateCaret?.()
  } catch {
    return false
  }
  return true
}

/**
 * Tab, Alt+arrow, Ctrl+Alt+arrow, Shift+F5 and Shift+Esc while the caret is in a table cell. F7
 * and F8 pick a column or a row in a cell block only; here they are 편집 용지 and 맞춤법, as in
 * Hangul.
 */
export function hancomCellKey(ih, e) {
  const cursor = ih?.cursor
  // a key that ends a composition comes once more when it has ended
  if (!cursor || e.isComposing || e.keyCode === 229) return false
  if (cursor.isInHeaderFooter?.() || cursor.isInFootnote?.()) return false
  if (cursor.isInTableObjectSelection?.() || ih.isFormMode?.()) return false
  if (!isTableCellPosition(ih.wasm, ih.getCursorPosition?.())) return false
  const ctrl = e.ctrlKey || e.metaKey
  if (e.key === 'Tab' && !ctrl && !e.altKey) {
    const walked = tableKeys.walkCaret(ih, e.shiftKey ? 'prev' : 'next')
    if (walked === undefined) return false
    e.preventDefault()
    // Tab in the last cell puts one more row below it; Shift+Tab in the first stays there
    if (!walked && !e.shiftKey) ih.dispatcher?.dispatch?.('ieum:table-append-row')
    return true
  }
  const step = e.altKey && !e.shiftKey ? ARROW_STEPS[e.key] : undefined
  if (step && ctrl) return sizeByKey(ih, e, 'ieum:table-row-column-resize')
  if (step) {
    if (tableKeys.walkCaret(ih, step) === undefined) return false
    e.preventDefault()
    return true
  }
  if (e.key === 'F5' && e.shiftKey && !ctrl && !e.altKey) {
    e.preventDefault()
    growCellSelection(ih)
    return true
  }
  if (e.key === 'Escape' && e.shiftKey && !ctrl && !e.altKey) {
    e.preventDefault()
    leaveTable(ih)
    return true
  }
  return false
}

/**
 * Hangul's letters in a cell block (F5): H/W make the rows/columns equally sized, P opens
 * 표/셀 속성, L/C the cells' border/background each cell on its own, B/F the same for the
 * cells as one, A fills the block (표 자동 채우기). M and S are the studio's own.
 */
const CELL_BLOCK_KEYS = {
  h: 'table:cell-height-equal',
  w: 'table:cell-width-equal',
  p: 'table:cell-props',
  l: 'ieum:cell-border-each',
  c: 'ieum:cell-background-each',
  b: 'ieum:cell-border-one',
  f: 'ieum:cell-background-one',
  a: 'ieum:table-auto-fill',
}

/**
 * Whether a shortcut acts on every cell of a block when the block stays selected: the
 * character and paragraph formats, styles and their dialogs, the block calculations, and
 * deleting the block's rows or columns.
 * The studio closes the block on any other key first, so these would reach one cell only.
 */
export function keepsCellBlock(id) {
  if (!id) return false
  if (id.startsWith('format:')) return id !== 'format:object-properties'
  return (
    id.startsWith('ieum:style-') ||
    id === 'ieum:normal-shape' ||
    // Alt+Delete asks for rows or columns, and the block says which
    id === 'table:delete-row-col' ||
    id === 'table:block-sum' ||
    id === 'table:block-avg' ||
    id === 'table:block-product'
  )
}

const noModifier = (e) => !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey

function cellAxisPathOf(pos) {
  if (!pos) return []
  if (Array.isArray(pos.cellPath) && pos.cellPath.length > 0) {
    return pos.cellPath.map((entry) => ({
      controlIndex: entry.controlIndex ?? entry.controlIdx ?? 0,
      cellIndex: entry.cellIndex ?? entry.cellIdx ?? 0,
      cellParaIndex: entry.cellParaIndex ?? entry.cellParaIdx ?? 0,
    }))
  }
  if (
    pos.parentParaIndex !== undefined &&
    pos.controlIndex !== undefined &&
    pos.cellIndex !== undefined
  ) {
    return [
      {
        controlIndex: pos.controlIndex,
        cellIndex: pos.cellIndex,
        cellParaIndex: pos.cellParaIndex ?? pos.paragraphIndex ?? 0,
      },
    ]
  }
  return []
}

function cellLeafParaOf(pos) {
  if (Array.isArray(pos?.cellPath) && pos.cellPath.length > 0) {
    const last = pos.cellPath[pos.cellPath.length - 1]
    return last.cellParaIndex ?? last.cellParaIdx ?? pos.cellParaIndex ?? pos.paragraphIndex ?? 0
  }
  return pos?.cellParaIndex ?? pos?.paragraphIndex ?? 0
}

function sameCellContainer(a, b) {
  if (!a || !b) return false
  if (a.sectionIndex !== b.sectionIndex || a.parentParaIndex !== b.parentParaIndex) return false
  const left = cellAxisPathOf(a)
  const right = cellAxisPathOf(b)
  if (left.length === 0 || left.length !== right.length) return false
  for (let i = 0; i < left.length; i += 1) {
    if (left[i].controlIndex !== right[i].controlIndex) return false
    if (left[i].cellIndex !== right[i].cellIndex) return false
    if (i + 1 < left.length && left[i].cellParaIndex !== right[i].cellParaIndex) return false
  }
  return true
}

function sameTableContainer(a, b) {
  if (!a || !b) return false
  if (a.sectionIndex !== b.sectionIndex || a.parentParaIndex !== b.parentParaIndex) return false
  const left = cellAxisPathOf(a)
  const right = cellAxisPathOf(b)
  if (left.length === 0 || left.length !== right.length) return false
  for (let i = 0; i < left.length - 1; i += 1) {
    if (left[i].controlIndex !== right[i].controlIndex) return false
    if (left[i].cellIndex !== right[i].cellIndex) return false
    if (left[i].cellParaIndex !== right[i].cellParaIndex) return false
  }
  const last = left.length - 1
  return (
    left[last].controlIndex === right[last].controlIndex &&
    left[last].cellIndex !== right[last].cellIndex
  )
}

function sameExactCellPosition(a, b) {
  if (!sameCellContainer(a, b)) return false
  return cellLeafParaOf(a) === cellLeafParaOf(b) && a.charOffset === b.charOffset
}

function cellInfoAt(wasm, pos) {
  if (!wasm || !pos || pos.parentParaIndex === undefined) return null
  try {
    if (Array.isArray(pos.cellPath) && pos.cellPath.length > 0) {
      return wasm.getCellInfoByPath(
        pos.sectionIndex,
        pos.parentParaIndex,
        JSON.stringify(pos.cellPath),
      )
    }
    if (pos.controlIndex === undefined || pos.cellIndex === undefined) return null
    return wasm.getCellInfo(pos.sectionIndex, pos.parentParaIndex, pos.controlIndex, pos.cellIndex)
  } catch {
    return null
  }
}

function clampedCellEdgePosition(wasm, anchorPos, toEnd) {
  if (!anchorPos || anchorPos.parentParaIndex === undefined) return anchorPos
  const usePath = Array.isArray(anchorPos.cellPath) && anchorPos.cellPath.length > 0
  let targetPara = 0
  let targetOffset = 0
  if (toEnd && wasm) {
    try {
      const paraCount = usePath
        ? wasm.getCellParagraphCountByPath(
            anchorPos.sectionIndex,
            anchorPos.parentParaIndex,
            JSON.stringify(anchorPos.cellPath),
          )
        : wasm.getCellParagraphCount(
            anchorPos.sectionIndex,
            anchorPos.parentParaIndex,
            anchorPos.controlIndex,
            anchorPos.cellIndex,
          )
      targetPara = Math.max(0, (Number(paraCount) || 1) - 1)
      if (usePath) {
        const edgePath = anchorPos.cellPath.map((entry, idx) =>
          idx + 1 < anchorPos.cellPath.length ? entry : { ...entry, cellParaIndex: targetPara },
        )
        targetOffset = Math.max(
          0,
          Number(
            wasm.getCellParagraphLengthByPath(
              anchorPos.sectionIndex,
              anchorPos.parentParaIndex,
              JSON.stringify(edgePath),
            ),
          ) || 0,
        )
      } else {
        targetOffset = Math.max(
          0,
          Number(
            wasm.getCellParagraphLength(
              anchorPos.sectionIndex,
              anchorPos.parentParaIndex,
              anchorPos.controlIndex,
              anchorPos.cellIndex,
              targetPara,
            ),
          ) || 0,
        )
      }
    } catch {
      return { ...anchorPos }
    }
  }
  const next = {
    ...anchorPos,
    paragraphIndex: targetPara,
    cellParaIndex: targetPara,
    charOffset: targetOffset,
  }
  if (usePath) {
    next.cellPath = anchorPos.cellPath.map((entry, idx) =>
      idx + 1 < anchorPos.cellPath.length ? entry : { ...entry, cellParaIndex: targetPara },
    )
  }
  return next
}

function readCellBboxesForContext(wasm, ctx) {
  if (!wasm || !ctx) return []
  try {
    const usePath = Array.isArray(ctx.cellPath) && ctx.cellPath.length > 0
    const boxes = usePath
      ? wasm.getTableCellBboxesByPath?.(ctx.sec, ctx.ppi, JSON.stringify(ctx.cellPath))
      : wasm.getTableCellBboxes?.(ctx.sec, ctx.ppi, ctx.ci)
    return Array.isArray(boxes) ? boxes : []
  } catch {
    return []
  }
}

function expandShiftCellSelection(ih, dr, dc) {
  const cursor = ih?.cursor
  const ctx = cursor?.getCellTableContext?.()
  const focus = cursor?.getCellSelectionFocus?.()
  if (!ctx || !focus) {
    cursor?.expandCellSelection?.(dr, dc)
    ih.updateCellSelection?.()
    return
  }
  const bboxes = readCellBboxesForContext(ih.wasm, ctx)
  const rowCount =
    ctx.rowCount ??
    (bboxes.length ? Math.max(...bboxes.map((b) => b.row + Math.max(1, b.rowSpan ?? 1))) : 0)
  const colCount =
    ctx.colCount ??
    (bboxes.length ? Math.max(...bboxes.map((b) => b.col + Math.max(1, b.colSpan ?? 1))) : 0)
  const cur = bboxes.find(
    (b) =>
      focus.row >= b.row &&
      focus.row < b.row + Math.max(1, b.rowSpan ?? 1) &&
      focus.col >= b.col &&
      focus.col < b.col + Math.max(1, b.colSpan ?? 1),
  )
  let nextRow = focus.row
  let nextCol = focus.col
  if (cur) {
    if (dr > 0) nextRow = cur.row + Math.max(1, cur.rowSpan ?? 1)
    else if (dr < 0) nextRow = cur.row - 1
    if (dc > 0) nextCol = cur.col + Math.max(1, cur.colSpan ?? 1)
    else if (dc < 0) nextCol = cur.col - 1
  } else {
    nextRow += dr
    nextCol += dc
  }
  if (rowCount > 0) nextRow = Math.max(0, Math.min(rowCount - 1, nextRow))
  if (colCount > 0) nextCol = Math.max(0, Math.min(colCount - 1, nextCol))
  if (typeof cursor.setCellSelectionFocus === 'function') {
    cursor.setCellSelectionFocus(nextRow, nextCol)
  } else {
    cursor.expandCellSelection?.(dr, dc)
  }
  ih.updateCellSelection?.()
}

function exitShiftCellSelectionToFocusCell(ih, arrowKey) {
  const cursor = ih?.cursor
  const ctx = cursor?.getCellTableContext?.()
  const focus = cursor?.getCellSelectionFocus?.()
  const bboxes = readCellBboxesForContext(ih.wasm, ctx)
  ih._ieumShiftCellSelection = false
  cursor?.exitCellSelectionMode?.()
  ih.cellSelectionRenderer?.clear?.()
  if (ctx && focus && bboxes.length > 0 && typeof cursor?.moveToCellByIndex === 'function') {
    const target = bboxes.find(
      (b) =>
        focus.row >= b.row &&
        focus.row < b.row + Math.max(1, b.rowSpan ?? 1) &&
        focus.col >= b.col &&
        focus.col < b.col + Math.max(1, b.colSpan ?? 1),
    )
    if (target) {
      const where = arrowKey === 'ArrowLeft' || arrowKey === 'ArrowUp' ? 'start' : 'end'
      cursor.moveToCellByIndex(ctx.sec, ctx.ppi, ctx.ci, ctx.cellPath, target.cellIdx, where)
    }
  }
  ih.updateCaret?.()
  ih.eventBus?.emit?.('command-state-changed')
}

/**
 * Guard Shift+arrow text selection inside a table cell (or text box):
 * - Staying inside the same cell keeps the normal intra-cell text selection.
 * - Crossing into an adjacent cell of the same table promotes to cell-block selection
 *   spanning both cells, and marks `_ieumShiftCellSelection` so repeated Shift+arrow
 *   extends/shrinks the cell block instead of resizing borders.
 * - Crossing out of the table (e.g. Shift+Down on the last row, Shift+Up on the first row,
 *   horizontal row wrap, form mode, or staying stuck at a nested cell edge) clamps the
 *   focus to the edge of the anchor cell so the selection never vanishes or escapes.
 */
export function hancomCellShiftArrow(ih, beforePos, moveH, moveV) {
  if (moveH === null && moveV === null) return false
  if (
    !beforePos ||
    (beforePos.parentParaIndex === undefined && !(beforePos.cellPath?.length > 0))
  ) {
    return false
  }
  const cursor = ih?.cursor
  const wasm = ih?.wasm
  if (!cursor) return false
  const sel = cursor.getSelection?.()
  const afterPos = cursor.getPosition?.()
  const anchorPos = sel?.anchor ?? beforePos
  if (
    !anchorPos ||
    (anchorPos.parentParaIndex === undefined && !(anchorPos.cellPath?.length > 0))
  ) {
    return false
  }

  const forward = moveV !== null ? moveV > 0 : moveH > 0

  if (afterPos && sameCellContainer(anchorPos, afterPos)) {
    if (moveV !== null && sameExactCellPosition(beforePos, afterPos)) {
      const edge = clampedCellEdgePosition(wasm, anchorPos, forward)
      if (!sameExactCellPosition(beforePos, edge)) {
        cursor.moveTo?.(edge)
        ih.updateCaret?.()
        ih.updateSelection?.()
        return true
      }
    }
    return false
  }

  // Crossed into another cell of the same table: promote to cell block selection.
  if (
    afterPos &&
    sameTableContainer(anchorPos, afterPos) &&
    isTableCellPosition(wasm, anchorPos) &&
    !ih.isFormMode?.()
  ) {
    const anchorInfo = cellInfoAt(wasm, anchorPos)
    const targetInfo = cellInfoAt(wasm, afterPos)
    const horizontalRowWrap =
      moveH !== null &&
      !cursor.isInVerticalCell?.() &&
      anchorInfo &&
      targetInfo &&
      anchorInfo.row !== targetInfo.row
    if (anchorInfo && targetInfo && !horizontalRowWrap) {
      cursor.clearSelection?.()
      ih.selectionRenderer?.clear?.()
      if (cursor.enterCellSelectionMode?.()) {
        cursor.setCellSelectionAnchor?.(anchorInfo.row, anchorInfo.col)
        cursor.advanceCellSelectionPhase?.()
        cursor.setCellSelectionFocus?.(targetInfo.row, targetInfo.col)
        ih._ieumShiftCellSelection = true
        ih.caret?.hide?.()
        ih.fieldMarker?.hide?.()
        ih.updateCellSelection?.()
        ih.eventBus?.emit?.('command-state-changed')
        return true
      }
    }
  }

  // Escaped the table (or wrapped across rows / form mode / text box): clamp to anchor cell edge.
  const edge = clampedCellEdgePosition(wasm, anchorPos, forward)
  cursor.moveTo?.(edge)
  ih.updateCaret?.()
  ih.updateSelection?.()
  return true
}

/** A key that changes what the keyboard or the PC does and nothing in the document. */
const changesKeyboardOnly = (key) =>
  MODIFIER_KEYS.has(key) ||
  key === 'NumLock' ||
  key === 'ScrollLock' ||
  key === 'AudioVolumeUp' ||
  key === 'AudioVolumeDown' ||
  key === 'AudioVolumeMute'

/**
 * A key in a cell block (F5), before the studio closes the block on a key it does not handle.
 * `shortcutOf` names the command the studio's shortcut table gives the key.
 */
export function hancomCellBlockKey(ih, e, shortcutOf = () => null) {
  const cursor = ih?.cursor
  if (!cursor?.isInCellSelectionMode?.()) {
    if (ih) ih._ieumShiftCellSelection = false
    return false
  }
  if (
    ih._ieumShiftCellSelection &&
    typeof cursor.getCellSelectionPhase === 'function' &&
    cursor.getCellSelectionPhase() !== 2
  ) {
    ih._ieumShiftCellSelection = false
  }
  const plain = noModifier(e)
  const open = !cursor.isProtectedCellSelectionMode?.()
  if (plain && open && (e.key === 'F5' || e.key === 'F3')) {
    // one cell, a block the arrows grow, the whole table; F3 does the same as F5 here
    e.preventDefault()
    ih._ieumShiftCellSelection = false
    tableKeys.nextBlock(ih)
    return true
  }
  if (plain && open && (e.key === 'Escape' || e.key === 'Enter')) {
    // back to the text of the cell the keys went to (Hangul: 편집 모드로 전환)
    e.preventDefault()
    ih._ieumShiftCellSelection = false
    tableKeys.leaveBlock(ih)
    return true
  }
  if (e.key === 'F5' || e.key === 'Escape') {
    ih._ieumShiftCellSelection = false
    return false
  }
  // 한/영, CapsLock and the like change the keyboard, not the document: the key does its own
  // work, and the studio, which closes the block on any key it has no use for, is not asked
  if (changesKeyboardOnly(e.key)) return true
  // Shift+arrow moves one cell's boundary and its next cell's opposite boundary,
  // as Hangul does; the table keeps its size. When the block was entered by
  // extending a text selection with Shift+arrow, keep extending the block instead.
  if (e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey && ARROWS[e.key]) {
    if (ih._ieumShiftCellSelection) {
      e.preventDefault()
      if (!cursor.isProtectedCellSelectionMode?.()) {
        const dr = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0
        const dc = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0
        expandShiftCellSelection(ih, dr, dc)
      }
      return true
    }
    return sizeByKey(ih, e, 'ieum:table-cell-resize')
  }
  // Ctrl+arrow, with Alt or without, changes the selected rows/columns and lets the table grow or
  // shrink with them (Hangul's Ctrl+arrow). Alt+arrow keeps the table size instead.
  if ((e.ctrlKey || e.metaKey) && !e.shiftKey && ARROWS[e.key]) {
    return sizeByKey(ih, e, 'ieum:table-row-column-resize')
  }
  // Alt+arrow resizes the selected rows/columns while the table keeps its size
  if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && ARROWS[e.key]) {
    return sizeByKey(ih, e, 'ieum:table-block-resize')
  }
  // Paste keeps the block: the browser's paste event reaches hancomPasteCells with the
  // cells still selected, where the studio would close the block and paste into one cell.
  // A protected form block stays the studio's: it takes no key at all.
  if (isPasteKey(e)) return open
  if (e.key === 'Delete' && open && !e.ctrlKey && !e.metaKey && !e.altKey) {
    // Shift+Delete is Hangul's other key for 오려 두기
    e.preventDefault()
    if (e.shiftKey) copyCellBlock(ih, true)
    else clearCellBlock(ih)
    return true
  }
  if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey) {
    const letter = e.key === 'Insert' ? 'c' : letterOf(e)
    if (letter === 'e' || letter === 'c' || letter === 'x') {
      e.preventDefault()
      if (letter === 'e') clearCellBlock(ih)
      else copyCellBlock(ih, letter === 'x')
      return true
    }
    // Ctrl+N,K and the other sequences act on the block, so it stays for the second key
    if (hancomChordStart(ih, e)) return true
  }
  // a protected form block takes no other key (the studio's rule)
  if (!open) return false
  if (e.key === 'Tab' && !e.ctrlKey && !e.metaKey && !e.altKey) {
    e.preventDefault()
    ih._ieumShiftCellSelection = false
    tableKeys.moveBlock(ih, e.shiftKey ? 'prev' : 'next')
    return true
  }
  if (plain) {
    // Plain arrow after a Shift+arrow-promoted cell block exits back to the focus cell.
    if (ih._ieumShiftCellSelection && ARROWS[e.key]) {
      e.preventDefault()
      exitShiftCellSelectionToFocusCell(ih, e.key)
      return true
    }
    if (BLOCK_STEPS[e.key]) {
      e.preventDefault()
      ih._ieumShiftCellSelection = false
      tableKeys.moveBlock(ih, BLOCK_STEPS[e.key])
      return true
    }
    if (e.key === 'F7' || e.key === 'F8') {
      e.preventDefault()
      ih._ieumShiftCellSelection = false
      tableKeys.pickBand(ih, e.key === 'F7' ? 'col' : 'row')
      return true
    }
    const id = CELL_BLOCK_KEYS[letterOf(e)]
    if (id) {
      e.preventDefault()
      ih._cellBlockLetterImeGuard?.arm(e)
      if (ih.dispatcher?.isEnabled?.(id)) ih.dispatcher.dispatch(id)
      return true
    }
  }
  // Ctrl+Backspace takes the block's rows, as it takes the caret's row outside a block
  const deletesRows = e.key === 'Backspace' && e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey
  const id = deletesRows ? 'table:delete-row' : shortcutOf(e)
  if (!deletesRows && !keepsCellBlock(id) && ignoredInBlock(e)) {
    // the studio takes S and M itself, with Shift too
    if (['s', 'm'].includes(letterOf(e))) return false
    e.preventDefault()
    ih._cellBlockLetterImeGuard?.arm(e)
    return true
  }
  if (!(deletesRows || keepsCellBlock(id)) || !ih.dispatcher) return false
  e.preventDefault()
  if (ih.dispatcher.isEnabled?.(id)) ih.dispatcher.dispatch(id)
  return true
}

/** A cell's text, its paragraphs joined by line breaks. */
function cellText(wasm, at, cellIdx) {
  const { sec, ppi, ci } = at
  const count = wasm.getCellParagraphCount(sec, ppi, ci, cellIdx)
  const paragraphs = []
  for (let p = 0; p < count; p += 1) {
    const length = wasm.getCellParagraphLength(sec, ppi, ci, cellIdx, p)
    paragraphs.push(wasm.getTextInCell(sec, ppi, ci, cellIdx, p, 0, length))
  }
  return paragraphs.join('\n')
}

/**
 * A: fill the block from the cells typed first (table-auto-fill.mjs), contents only, each cell
 * keeping its look. One undo step, which brings the old contents and the block back. A block
 * with merged cells, or in a table inside a cell, is left alone with the reason.
 */
export function fillCellBlock(ih) {
  const cursor = ih?.cursor
  if (!cursor?.isInCellSelectionMode?.() || cursor.isProtectedCellSelectionMode?.()) return false
  const context = cursor.getCellTableContext?.()
  const range = cursor.getSelectedCellRange?.()
  if (!context || !range || !ih.wasm || !ih.executeOperation) return false
  if ((context.cellPath?.length ?? 0) > 1) {
    tellUser(
      koreanUi
        ? '표 안의 표는 아직 자동으로 채울 수 없습니다.'
        : 'A table inside a cell cannot be filled automatically yet.',
    )
    return false
  }
  const at = { sec: context.sec, ppi: context.ppi, ci: context.ci }
  const rows = range.endRow - range.startRow + 1
  const cols = range.endCol - range.startCol + 1
  const places = Array.from({ length: rows }, () => Array(cols).fill(undefined))
  let grid
  try {
    const dims = ih.wasm.getTableDimensions(at.sec, at.ppi, at.ci)
    for (let i = 0; i < dims.cellCount; i += 1) {
      const info = ih.wasm.getCellInfo(at.sec, at.ppi, at.ci, i)
      const inside =
        info.row + info.rowSpan - 1 >= range.startRow &&
        info.row <= range.endRow &&
        info.col + info.colSpan - 1 >= range.startCol &&
        info.col <= range.endCol
      if (!inside) continue
      if (info.rowSpan > 1 || info.colSpan > 1) {
        tellUser(
          koreanUi
            ? '병합된 칸이 있어 자동 채우기를 하지 않았습니다.'
            : 'Not filled: the block has merged cells.',
        )
        return false
      }
      places[info.row - range.startRow][info.col - range.startCol] = i
    }
    if (places.some((row) => row.some((cellIdx) => cellIdx === undefined))) return false
    grid = places.map((row) => row.map((cellIdx) => cellText(ih.wasm, at, cellIdx)))
  } catch {
    return false
  }
  // cells taken out of the block with Ctrl+click (the studio keys them "row,col") keep theirs
  const excluded = cursor.getExcludedCells?.() ?? new Set()
  const writes = []
  autoFillBlock(grid).forEach((row, r) =>
    row.forEach((value, c) => {
      if (value === null) return
      if (excluded.has(`${range.startRow + r},${range.startCol + c}`)) return
      writes.push({ cellIdx: places[r][c], value })
    }),
  )
  if (writes.length === 0) return true
  const selection = cursor.captureCellSelection?.() ?? null
  const caret = cursor.getPosition?.()
  ih.executeOperation({
    kind: 'snapshot',
    operationType: 'ieumAutoFillCells',
    operation: (bridge) => {
      for (const { cellIdx, value } of writes) writeText(bridge, at, cellIdx, value)
      // the caret's cell may now be shorter than its old offset
      const caretWritten =
        caret?.cellIndex !== undefined && writes.some((w) => w.cellIdx === caret.cellIndex)
      return caretWritten ? { ...caret, cellParaIndex: 0, charOffset: 0 } : caret
    },
    selectionBefore: selection ? { mode: 'cellBlock', state: selection } : null,
  })
  ih.updateCellSelection?.()
  return true
}

/**
 * L/C/B/F in a cell block: 셀 테두리/배경 on its border or background tab, for each cell on its own
 * or for the block as one cell. A single cell has no "as one", so it opens for that cell.
 */
function openCellBlockBorder(services, one, tab) {
  const ih = services.getInputHandler()
  if (!ih?.cursor?.isInCellSelectionMode?.()) return false
  return tableDialogs.cellLook(services, { one: one && ih.hasMultiCellSelection?.() === true, tab })
}

/**
 * Whether the block is made of whole rows ('row') or whole columns ('col') of its table. Null for
 * any other block, and for the whole table.
 */
function wholeLinesOf(ih) {
  const { cursor } = ih
  const { range, cells } = cursor.getResolvedCellSelection?.() ?? {}
  if (!cells?.length || cursor.getExcludedCells?.()?.size > 0) return null
  const last = (axis) => Math.max(...cells.map((cell) => cellLines(cell, axis)[1]))
  const rows = range.startCol === 0 && range.endCol === last('col')
  const cols = range.startRow === 0 && range.endRow === last('row')
  if (rows === cols || !isRectangle(cells, range)) return null
  return rows ? 'row' : 'col'
}

/**
 * Delete, Ctrl+E and the second half of Ctrl+X: the contents of the block's cells, one undo step,
 * keeping the block. Of whole rows or columns it is asked first, as in Hangul, whether they go
 * themselves.
 */
function clearCellBlock(ih) {
  const clear = () => {
    const done = ih.clearSelectedCellBlock?.()
    if (done) ih.updateCellSelection?.()
    return done === true
  }
  const axis = ih.cursor?.isProtectedCellSelectionMode?.() ? null : wholeLinesOf(ih)
  if (!axis) return clear()
  return tableDialogs.clearLines(axis, clear, () =>
    ih.dispatcher.dispatch(axis === 'row' ? 'table:delete-row' : 'table:delete-col'),
  )
}

/** An engine answer the bridge hands back either parsed or as JSON. */
const answerOf = (value) => (typeof value === 'string' ? JSON.parse(value) : value)

const HTML_ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }
const escapeHtml = (text) => String(text).replace(/[&<>"]/g, (ch) => HTML_ESCAPES[ch])

/** A tab-separated field, quoted when it holds a tab, a line break or a quote (as spreadsheets do). */
const tsvField = (text) => (/[\t\n"]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text)

/** Look of a copied cell when the engine cannot export the table's own: a thin black line. */
const PLAIN_CELL_STYLE = 'border:0.4pt solid #000000;padding:1.41pt 5.1pt'

/** The text of one cell, its paragraphs as lines. */
function cellTextOf(ih, context, cellIdx) {
  const { sec, ppi, ci } = context
  const count = ih.wasm.getCellParagraphCount(sec, ppi, ci, cellIdx)
  const lines = []
  for (let p = 0; p < count; p += 1) {
    const length = ih.wasm.getCellParagraphLength(sec, ppi, ci, cellIdx, p)
    lines.push(ih.wasm.getTextInCell(sec, ppi, ci, cellIdx, p, 0, length))
  }
  return lines.join('\n')
}

/**
 * The engine's HTML leaves the blank paragraphs of a cell out: they go back in between the others.
 * A cell with a picture or a table stays as it is, since its HTML does not tell which paragraph
 * they are in.
 */
function putBlankParagraphs(ih, { sec, ppi, ci }, cellIdx, td) {
  const count = ih.wasm.getCellParagraphCount(sec, ppi, ci, cellIdx)
  const written = [...td.children]
  if (written.length >= count || written.some((el) => el.tagName !== 'P')) return
  for (let p = 0; p < count; p += 1) {
    if (ih.wasm.getCellParagraphLength(sec, ppi, ci, cellIdx, p) > 0) {
      written.shift()
      continue
    }
    const blank = td.ownerDocument.createElement('p')
    const { alignment = 'justify' } = answerOf(
      ih.wasm.getCellParaPropertiesAt?.(sec, ppi, ci, cellIdx, p) ?? {},
    )
    blank.setAttribute('style', `margin:0;text-align:${alignment};`)
    td.insertBefore(blank, written[0] ?? null)
  }
}

/**
 * The look (style attribute) and formatted content of every cell of a table, in cell order,
 * from the engine's HTML export. That export leaves out spans and widths, which the copy
 * puts back from the cells themselves. Null when it cannot be read cell for cell.
 */
function exportedCellLooks(ih, context, cellCount) {
  const Parser = globalThis.DOMParser
  if (!Parser || !ih.wasm.exportControlHtml) return null
  try {
    const html = ih.wasm.exportControlHtml(context.sec, context.ppi, context.ci, '')
    const doc = new Parser().parseFromString(html, 'text/html')
    // not the cells of a table inside one of them
    const cells = [...doc.querySelectorAll('td, th')].filter(
      (td) => !td.parentElement.closest('td, th'),
    )
    if (cells.length !== cellCount) return null
    cells.forEach((td, cellIdx) => putBlankParagraphs(ih, context, cellIdx, td))
    // the export breaks lines between its tags; a paste would read each break as a paragraph
    return cells.map((td) => ({
      style: td.getAttribute('style') ?? '',
      content: td.innerHTML.replace(/>\s*\n\s*</g, '><').trim(),
    }))
  } catch {
    return null
  }
}

/**
 * The selected cells as they go on the clipboard. `text` is tab-separated rows (a merged
 * cell's text in its first slot, the slots it covers empty), as spreadsheets read it.
 * `html` is a table of the same cells with their spans, widths, lines and fills: pasted in
 * the body (here, in Hancom Hangul, in a word processor) it makes that table again, as
 * Hangul's own cell copy does. Null when the cells cannot be copied, and for a table inside a
 * cell or a text box, which is read by path (`copyOfInnerBlock`).
 */
export function cellBlockCopy(ih) {
  const cursor = ih?.cursor
  const context = cursor?.getCellTableContext?.()
  const range = cursor?.getSelectedCellRange?.()
  if (!context || !range) return null
  // the engine reads these cells by table, not by path; an inner table goes the studio's way
  if ((context.cellPath?.length ?? 0) > 1) return null
  const { startRow, startCol, endRow, endCol } = range
  const rows = endRow - startRow + 1
  const cols = endCol - startCol + 1
  const picked = []
  try {
    const dims = ih.wasm.getTableDimensions(context.sec, context.ppi, context.ci)
    const looks = exportedCellLooks(ih, context, dims.cellCount)
    for (let i = 0; i < dims.cellCount; i += 1) {
      const info = ih.wasm.getCellInfo(context.sec, context.ppi, context.ci, i)
      if (info.row < startRow || info.row > endRow || info.col < startCol || info.col > endCol) {
        continue
      }
      const props = answerOf(ih.wasm.getCellProperties?.(context.sec, context.ppi, context.ci, i))
      picked.push({
        row: info.row - startRow,
        col: info.col - startCol,
        // a merged cell reaching past the block is cut at the block's edge
        rowSpan: Math.min(info.row + Math.max(1, info.rowSpan) - 1, endRow) - info.row + 1,
        colSpan: Math.min(info.col + Math.max(1, info.colSpan) - 1, endCol) - info.col + 1,
        text: cellTextOf(ih, context, i),
        look: looks?.[i] ?? null,
        own: cellLookOf(props),
        // HWPUNIT: 100 to the point
        width: Number(props?.width) > 0 ? Number(props.width) / 100 : 0,
        height: Number(props?.height) > 0 ? Number(props.height) / 100 : 0,
      })
    }
  } catch {
    return null
  }
  if (picked.length === 0) return null
  const grid = Array.from({ length: rows }, () => Array.from({ length: cols }, () => ''))
  for (const cell of picked) grid[cell.row][cell.col] = cell.text
  const text = grid.map((line) => line.map(tsvField).join('\t')).join('\n')
  const tdOf = (cell) => {
    const style = [
      (cell.look ? cell.look.style : PLAIN_CELL_STYLE).replace(/;\s*$/, ''),
      cell.width ? `width:${cell.width}pt` : '',
      cell.height ? `height:${cell.height}pt` : '',
    ]
      .filter(Boolean)
      .join(';')
    const content = cell.look
      ? cell.look.content
      : cell.text
          .split('\n')
          .map((line) => `<p>${escapeHtml(line)}</p>`)
          .join('')
    const spans =
      (cell.rowSpan > 1 ? ` rowspan="${cell.rowSpan}"` : '') +
      (cell.colSpan > 1 ? ` colspan="${cell.colSpan}"` : '')
    // the cell's own lines and fill, which the HTML style can only approximate, for a
    // paste here that rebuilds the cells as a table (셀 안에 표로 넣기)
    const own = cell.own ? ` ${CELL_LOOK_ATTR}="${escapeHtml(JSON.stringify(cell.own))}"` : ''
    return `<td${spans}${own} style="${escapeHtml(style)}">${content}</td>`
  }
  // a place no copied cell covers, where a merged cell starting outside the block lies over it,
  // gets an empty cell, so the ones after it stay in their columns
  const places = grid.map((line) => line.map(() => '<td></td>'))
  for (const cell of picked) {
    for (let r = cell.row; r < cell.row + cell.rowSpan; r += 1) {
      for (let c = cell.col; c < cell.col + cell.colSpan; c += 1) places[r][c] = ''
    }
    places[cell.row][cell.col] = tdOf(cell)
  }
  const htmlRows = places.map((line) => `<tr>${line.join('')}</tr>`)
  const html = `<table style="border-collapse:collapse;">${htmlRows.join('')}</table>`
  return { text, html }
}

/**
 * Copy without waiting: a key press is a user gesture, so the DOM copy runs, and its copy
 * event takes both the text and the HTML. The async clipboard is the fallback.
 */
function writeClipboard({ text, html }) {
  try {
    const doc = globalThis.document
    if (doc) {
      const fill = (event) => {
        if (!event.clipboardData) return
        event.clipboardData.setData('text/plain', text)
        if (html) event.clipboardData.setData('text/html', html)
        event.preventDefault()
        event.stopImmediatePropagation()
      }
      const editor = doc.activeElement
      const area = doc.createElement('textarea')
      area.value = text
      area.setAttribute('readonly', '')
      area.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0'
      doc.body.appendChild(area)
      area.select()
      doc.addEventListener('copy', fill, true)
      let done = false
      try {
        done = doc.execCommand('copy')
      } finally {
        doc.removeEventListener('copy', fill, true)
        area.remove()
        // the keys go on where they were: the block still takes arrows and Escape
        editor?.focus?.({ preventScroll: true })
      }
      if (done) return true
    }
  } catch {
    // fall through to the async clipboard
  }
  try {
    const Item = globalThis.ClipboardItem
    const clipboard = globalThis.navigator?.clipboard
    if (Item && clipboard?.write && html) {
      void clipboard.write([
        new Item({
          'text/plain': new Blob([text], { type: 'text/plain' }),
          'text/html': new Blob([html], { type: 'text/html' }),
        }),
      ])
    } else {
      void clipboard?.writeText?.(text)
    }
  } catch {
    // the key is still consumed
  }
  return false
}

/**
 * What the studio's module of the clipboard hands over (input-handler-keyboard.ts, a patch):
 * `mark(ih, html, text)` writes into copied HTML that the engine's own clipboard holds the same,
 * `isCurrent(ih, html)` tells whether it still does, `modelOf(html)` takes out the document Hancom's
 * program leaves in its HTML, and `unknownIn(model)` names what of it the engine cannot read.
 */
let studioClipboard = null

export function useStudioClipboard(functions) {
  studioClipboard = functions
}

/**
 * The cell block as copied (cellBlockCopy), on the engine's clipboard too: a paste into this
 * document takes the cells from there, with all they hold, where HTML leaves out much, and one
 * into the document of another tab takes them from the HTML's comment (carried-cells.mjs). The
 * engine copies no block that cuts through a merged cell, and such a copy is its HTML alone.
 */
function copyOfBlock(ih) {
  const copied = cellBlockCopy(ih)
  if (!copied || !studioClipboard) return copied
  const { sec, ppi, ci } = ih.cursor.getCellTableContext()
  const { startRow, startCol, endRow, endCol } = ih.cursor.getSelectedCellRange()
  const path = JSON.stringify([{ controlIndex: ci, cellIndex: 0, cellParaIndex: 0 }])
  try {
    const kept = answerOf(
      ih.wasm.copyTableCellRangeByPath(sec, ppi, path, startRow, startCol, endRow, endCol),
    )
    if (kept?.ok !== true) return copied
    const html = withCells(ih.wasm.doc, copied.html)
    return { ...copied, html: studioClipboard.mark(ih, html, copied.text) }
  } catch {
    return copied
  }
}

/** Whether the cell block is in a table inside a cell or a text box, which the engine reads by path. */
const isInnerBlock = (ih) => (ih.cursor.getCellTableContext?.()?.cellPath?.length ?? 0) > 1

/**
 * The cell block of such a table as copied: what the studio's own copy writes (onCopy in
 * input-handler-keyboard.ts), and the cells themselves for the document of another tab. Null when
 * the engine does not copy it, and with cells taken out of the block, which the studio does not
 * copy either.
 */
function copyOfInnerBlock(ih) {
  const { sec, ppi, cellPath } = ih.cursor.getCellTableContext() ?? {}
  const range = ih.cursor.getSelectedCellRange?.()
  if (!studioClipboard || !cellPath || !range) return null
  if (ih.cursor.getExcludedCells?.().size > 0) return null
  try {
    const { startRow, startCol, endRow, endCol } = range
    const path = JSON.stringify(cellPath)
    const copied = answerOf(
      ih.wasm.copyTableCellRangeByPath(sec, ppi, path, startRow, startCol, endRow, endCol),
    )
    if (copied?.ok !== true) return null
    const text = ih.wasm.getClipboardText()
    const html = withCells(ih.wasm.doc, ih.wasm.getClipboardHtml())
    return { text, html: studioClipboard.mark(ih, html, text) }
  } catch {
    return null
  }
}

/**
 * The studio's copy event in a cell block, which the menu's Copy reaches too: the same text and
 * table Ctrl+C writes.
 */
export function hancomCopyCells(ih, e) {
  if (ih?.cursor?.isInCellSelectionMode?.() !== true || !e?.clipboardData) return false
  const copied = isInnerBlock(ih) ? copyOfInnerBlock(ih) : copyOfBlock(ih)
  if (copied === null) return false
  e.preventDefault()
  e.clipboardData.setData('text/plain', copied.text)
  e.clipboardData.setData('text/html', copied.html)
  return true
}

/** Ctrl+C / Ctrl+X in a cell block: the cells as text and as a table; cut also empties them. */
function copyCellBlock(ih, cut) {
  if (isInnerBlock(ih)) {
    const copied = copyOfInnerBlock(ih)
    if (copied === null) {
      const inTextBox = nestedTableAt(ih) === 'textBox'
      tellUser(
        koreanUi
          ? inTextBox
            ? '글상자 안의 표에서 고른 칸을 복사하지 못했습니다.'
            : '표 안의 표에서 고른 칸을 복사하지 못했습니다.'
          : inTextBox
            ? 'The selected cells of the table inside a text box could not be copied.'
            : 'The selected cells of the table inside a cell could not be copied.',
      )
      return false
    }
    writeClipboard(copied)
    if (cut) clearCellBlock(ih)
    return true
  }
  const copied = copyOfBlock(ih)
  if (copied === null) return false
  writeClipboard(copied)
  // the async clipboard may still be writing; the cells are on their way, so a cut empties now
  if (cut) clearCellBlock(ih)
  return true
}

/** Ctrl+V or Shift+Insert, whatever the input language. */
function isPasteKey(e) {
  if (e.altKey) return false
  if ((e.ctrlKey || e.metaKey) && !e.shiftKey) return letterOf(e) === 'v'
  return e.shiftKey && !e.ctrlKey && !e.metaKey && e.key === 'Insert'
}

/** The text of one table cell of pasted HTML: <br> and paragraphs become lines. */
function htmlCellText(cell) {
  const doc = cell.ownerDocument
  for (const br of [...cell.querySelectorAll('br')]) br.replaceWith(doc.createTextNode('\n'))
  for (const block of [...cell.querySelectorAll('p, div, li')]) {
    if (block.nextSibling) block.after(doc.createTextNode('\n'))
  }
  return (cell.textContent ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t]*\n[ \t]*/g, '\n')
    .trim()
}

/** The one table of pasted HTML when the HTML holds nothing else, or null. */
function loneTableOf(html) {
  if (!html || !/<table[\s>]/i.test(html)) return null
  const Parser = globalThis.DOMParser
  if (!Parser) return null
  let doc
  try {
    doc = new Parser().parseFromString(html, 'text/html')
  } catch {
    return null
  }
  const tables = [...doc.querySelectorAll('table')].filter(
    (t) => !t.parentElement?.closest('table'),
  )
  if (tables.length !== 1) return null
  const table = tables[0]
  // text beside the table (a copied paragraph around it) is not a cell paste
  for (const style of [...doc.querySelectorAll('style, script, title')]) style.remove()
  const outside = (doc.body?.textContent ?? '').replace(table.textContent ?? '', '')
  if (outside.trim() !== '') return null
  return table
}

/**
 * The cells of a pasted HTML table, row by row, when the clipboard holds just a table (cells
 * from a spreadsheet or another table). A merged source cell keeps its text in its first slot
 * and leaves the slots it spans alone (null). Null when the HTML is not a lone table.
 */
export function cellGridFromHtml(html) {
  const table = loneTableOf(html)
  if (!table) return null
  const grid = []
  const rows = [...table.querySelectorAll('tr')].filter((tr) => tr.closest('table') === table)
  rows.forEach((tr, r) => {
    grid[r] ??= []
    let c = 0
    for (const td of [...tr.children].filter((el) => /^(TD|TH)$/.test(el.tagName))) {
      while (grid[r][c] !== undefined) c += 1
      const rowSpan = Math.max(1, Number(td.getAttribute('rowspan')) || 1)
      const colSpan = Math.max(1, Number(td.getAttribute('colspan')) || 1)
      for (let dr = 0; dr < rowSpan; dr += 1) {
        grid[r + dr] ??= []
        for (let dc = 0; dc < colSpan; dc += 1) grid[r + dr][c + dc] = null
      }
      grid[r][c] = htmlCellText(td)
      c += colSpan
    }
  })
  const width = Math.max(0, ...grid.map((row) => row.length))
  if (grid.length === 0 || width === 0) return null
  return grid.map((row) => Array.from({ length: width }, (_, c) => row[c] ?? null))
}

/** Attribute this editor's cell copy puts on each cell: the cell's own lines, fill and margins. */
const CELL_LOOK_ATTR = 'data-ieum-cell'

/** The cell property keys that attribute carries (getCellProperties' names). */
const CELL_LOOK_KEYS = [
  'borderLeft',
  'borderRight',
  'borderTop',
  'borderBottom',
  'paddingLeft',
  'paddingRight',
  'paddingTop',
  'paddingBottom',
  'applyInnerMargin',
  'verticalAlign',
]

/** A cell's look as this editor's copy carries it; fills other than none or solid stay out. */
function cellLookOf(props) {
  if (!props) return null
  const look = {}
  for (const key of CELL_LOOK_KEYS) if (props[key] !== undefined) look[key] = props[key]
  if (props.fillType === 'none' || props.fillType === 'solid') {
    for (const key of ['fillType', 'fillColor', 'patternColor', 'patternType'])
      if (props[key] !== undefined) look[key] = props[key]
  }
  return look
}

/** Points in one CSS length unit; a bare number is pixels, as browsers read it. */
const CSS_POINTS = { pt: 1, px: 0.75, mm: 72 / 25.4, cm: 72 / 2.54, in: 72, '': 0.75 }

/** A CSS length in points, or 0 when it is none. */
function cssPoints(value) {
  const m = /^(-?\d*\.?\d+)\s*(pt|px|mm|cm|in)?$/i.exec(String(value ?? '').trim())
  return m ? Number(m[1]) * CSS_POINTS[(m[2] ?? '').toLowerCase()] : 0
}

/** The declarations of an inline style, by lower-case name. */
function inlineStyle(el) {
  const out = new Map()
  for (const part of (el.getAttribute('style') ?? '').split(';')) {
    const at = part.indexOf(':')
    if (at > 0) out.set(part.slice(0, at).trim().toLowerCase(), part.slice(at + 1).trim())
  }
  return out
}

const CSS_NAMED_COLORS = { black: '#000000', white: '#ffffff', red: '#ff0000', blue: '#0000ff' }

/** A CSS colour as #rrggbb, or null. */
function cssColor(value) {
  const v = String(value ?? '')
    .trim()
    .toLowerCase()
  if (CSS_NAMED_COLORS[v]) return CSS_NAMED_COLORS[v]
  let m = /^#([0-9a-f]{6})$/.exec(v)
  if (m) return `#${m[1]}`
  m = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/.exec(v)
  if (m) return `#${m[1]}${m[1]}${m[2]}${m[2]}${m[3]}${m[3]}`
  m = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/.exec(v)
  if (m)
    return `#${[m[1], m[2], m[3]].map((n) => Number(n).toString(16).padStart(2, '0')).join('')}`
  return null
}

/** CSS line styles as the engine's line kinds (none, solid, dashed, dotted, double). */
const CSS_LINE_TYPES = { none: 0, hidden: 0, solid: 1, dashed: 2, dotted: 3, double: 8 }

/** A line's thickness in points as the engine's line width step, as its HTML import does. */
function lineWidthStep(points) {
  const mm = points * 0.3528
  const steps = [0.11, 0.14, 0.18, 0.23, 0.28, 0.35, 0.45]
  const step = steps.findIndex((limit) => mm < limit)
  return step === -1 ? 7 : step
}

/** A CSS border value ("solid #000000 0.28pt") as the engine's line, as its HTML import reads it. */
function cssLine(value) {
  let type = 1
  let points = 0
  let color = '#000000'
  for (const token of String(value).match(/\w+\([^)]*\)|\S+/g) ?? []) {
    const word = token.toLowerCase()
    if (word in CSS_LINE_TYPES) type = CSS_LINE_TYPES[word]
    else if (word === 'thin') points = 0.75
    else if (word === 'medium') points = 2.25
    else if (word === 'thick') points = 3.75
    else if (cssColor(word)) color = cssColor(word)
    else if (cssPoints(word) > 0) points = cssPoints(word)
  }
  if (type === 0 || points <= 0.01) return { type: 0, width: 0, color: '#000000' }
  return { type, width: lineWidthStep(points), color }
}

/** A cell's look from its inline style, read the way the engine's HTML table import reads it. */
function cssCellLook(td) {
  const style = inlineStyle(td)
  const look = {}
  const sides = {
    borderLeft: 'left',
    borderRight: 'right',
    borderTop: 'top',
    borderBottom: 'bottom',
  }
  for (const [key, side] of Object.entries(sides)) {
    const value = style.get(`border-${side}`) ?? style.get('border')
    if (value !== undefined) look[key] = cssLine(value)
  }
  const fill = cssColor(style.get('background-color') ?? style.get('background'))
  if (fill)
    Object.assign(
      look,
      fill === '#ffffff' ? { fillType: 'none' } : { fillType: 'solid', fillColor: fill },
    )
  const align = (style.get('vertical-align') ?? td.getAttribute('valign') ?? '').toLowerCase()
  const vertical = { top: 0, middle: 1, center: 1, bottom: 2 }[align]
  if (vertical !== undefined) look.verticalAlign = vertical
  return look
}

/** A cell's size along one axis in HWPUNIT from its style or attribute; 0 when not given. */
function cellExtent(td, name) {
  const value = inlineStyle(td).get(name) ?? td.getAttribute(name)
  return Math.round(cssPoints(value) * 100)
}

/**
 * The cells of a pasted HTML table (셀 붙이기): each one's place and spans, its contents as HTML, its
 * look (lines, fill, vertical alignment, and margins when this editor copied it) and its size in
 * HWPUNIT, 0 where it is not given. `html` is the table alone, without the rows and columns that no
 * cell starts or ends on: the engine would read it as another. Null when the HTML is not a lone
 * table, as for cellGridFromHtml.
 */
export function cellTableFromHtml(html) {
  const table = loneTableOf(html)
  if (!table) return null
  const taken = []
  const cells = []
  const written = []
  const rows = [...table.querySelectorAll('tr')].filter((tr) => tr.closest('table') === table)
  rows.forEach((tr, r) => {
    taken[r] ??= []
    let c = 0
    for (const td of [...tr.children].filter((el) => /^(TD|TH)$/.test(el.tagName))) {
      written.push(td)
      while (taken[r][c]) c += 1
      const rowSpan = Math.max(1, Number(td.getAttribute('rowspan')) || 1)
      const colSpan = Math.max(1, Number(td.getAttribute('colspan')) || 1)
      for (let dr = 0; dr < rowSpan; dr += 1) {
        taken[r + dr] ??= []
        for (let dc = 0; dc < colSpan; dc += 1) taken[r + dr][c + dc] = true
      }
      let own
      try {
        own = JSON.parse(td.getAttribute(CELL_LOOK_ATTR) ?? 'null')
      } catch {
        // an attribute this editor did not write
        own = null
      }
      cells.push({
        row: r,
        col: c,
        rowSpan,
        colSpan,
        // line breaks between tags would read as paragraphs of their own
        content: td.innerHTML.replace(/>\s*\n\s*</g, '><').trim(),
        // only the keys this editor's copy writes reach the engine, whoever wrote the attribute
        look: { ...cssCellLook(td), ...(own && typeof own === 'object' ? cellLookOf(own) : {}) },
        width: cellExtent(td, 'width'),
        height: cellExtent(td, 'height'),
      })
      c += colSpan
    }
  })
  if (cells.length === 0) return null
  const lines = ['row', 'col'].map((axis) => gridLines(cells, axis).of)
  written.forEach((td, i) => {
    const [row, col] = lines.map((of) => of[i])
    td.setAttribute('rowspan', String(row[1] - row[0]))
    td.setAttribute('colspan', String(col[1] - col[0]))
  })
  for (const tr of rows) if (!written.some((td) => td.parentElement === tr)) tr.remove()
  return { cells, html: table.outerHTML }
}

/**
 * Tab-separated rows of plain text, as spreadsheets and this editor's cell copy put them on
 * the clipboard. A field in double quotes may hold tabs, line breaks and doubled quotes.
 */
export function cellGridFromText(text) {
  const source = text.replace(/\r\n?/g, '\n').replace(/\n$/, '')
  if (source === '') return null
  const rows = [[]]
  let field = ''
  let quoted = false
  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i]
    if (quoted) {
      if (ch === '"' && source[i + 1] === '"') {
        field += '"'
        i += 1
      } else if (ch === '"') {
        quoted = false
      } else {
        field += ch
      }
    } else if (ch === '"' && field === '') {
      quoted = true
    } else if (ch === '\t') {
      rows[rows.length - 1].push(field)
      field = ''
    } else if (ch === '\n') {
      rows[rows.length - 1].push(field)
      rows.push([])
      field = ''
    } else {
      field += ch
    }
  }
  rows[rows.length - 1].push(field)
  const width = Math.max(...rows.map((row) => row.length))
  return rows.map((row) => Array.from({ length: width }, (_, c) => row[c] ?? ''))
}

/** The studio's dialog base (handed in with the commands), which the dialogs here build on. */
let modalDialog = null

/** The studio's grid of squares for a new table (TableCreateDialog), handed in the same way. */
let tableGrid = null

/**
 * Whether the caret holds a selection that covers something. rhwp devel can leave the drag
 * anchor on the caret after a click in a cell (a double click in an empty cell), which
 * `hasSelection()` reports though nothing is selected; Hangul has no selection there.
 */
function selectsSomething(cursor) {
  if (typeof cursor.hasSelection !== 'function' || !cursor.hasSelection()) return false
  const range = cursor.getSelectionOrdered?.()
  if (!range) return true
  const { start, end } = range
  const path = (pos) => JSON.stringify(pos.cellPath ?? [])
  return !(
    start.sectionIndex === end.sectionIndex &&
    start.paragraphIndex === end.paragraphIndex &&
    start.parentParaIndex === end.parentParaIndex &&
    start.controlIndex === end.controlIndex &&
    start.cellIndex === end.cellIndex &&
    start.cellParaIndex === end.cellParaIndex &&
    start.charOffset === end.charOffset &&
    path(start) === path(end)
  )
}

/** A cell block copied in this editor, in whichever document. */
const isBlockCopy = (html) => html.includes(CELL_LOOK_ATTR)

/** Those and the studio's copies, of a selected table for one, which it marks. */
const isOwnCopy = (html) => isBlockCopy(html) || /<!--\s*rhwp-studio-clipboard:/.test(html)

/** All of them and what was copied in Hancom's program: cells that bring their contents and looks. */
const isHangulCopy = (html) => isOwnCopy(html) || /hwpEditorBoardContent/.test(html)

/**
 * How a document takes copied cells of Hangul as a table, best first (table-paste.mjs layDown): off
 * the engine's clipboard while it holds this copy, out of the small document a copy in another tab
 * carries, out of the one Hancom's program leaves in its HTML, or from the HTML.
 */
function waysToPaste(ih, html, table) {
  const ways = []
  if (studioClipboard?.isCurrent(ih, html)) {
    ways.push({ whole: true, paste: (wasm, sec, para) => wasm.pasteControl(sec, para, 0) })
  }
  const cells = cellsIn(html)
  if (cells) {
    ways.push({ whole: true, paste: (wasm, sec, para) => layCells(wasm.doc, sec, para, cells) })
  }
  const model = studioClipboard?.modelOf(html)
  if (model && studioClipboard.unknownIn(model)?.length === 0) {
    ways.push({ whole: true, paste: (wasm, sec, para) => wasm.pasteHwpJson(sec, para, 0, model) })
  }
  ways.push({ whole: false, paste: (wasm, sec, para) => wasm.pasteHtml(sec, para, 0, table.html) })
  return ways
}

/** The cells of a lone table in pasted HTML as the table commands paste them, or null. */
export function copiedCells(ih, html) {
  const table = cellTableFromHtml(html)
  if (!table) return null
  // a place that was no cell, since a merged one from outside the block lay over it
  const isHole = ({ content, look, width, height }) =>
    content === '' && !width && !height && Object.keys(look).length === 0
  return {
    cells: table.cells.map((cell) => ({ ...cell, hole: isHole(cell) })),
    ways: waysToPaste(ih, html, table),
  }
}

/**
 * Cells copied here or in another tab and pasted into the body: a table of their own at the caret,
 * which stands as PASTED_TABLE tells.
 */
function pasteCellsInBody(ih, html) {
  const here = isBlockCopy(html) && studioClipboard?.isCurrent(ih, html)
  const carried = here ? null : cellsIn(html)
  if (!here && !carried) return false
  ih.executeOperation({
    kind: 'snapshot',
    operationType: 'ieumPasteCellsInBody',
    operation: (wasm) => {
      if (selectsSomething(ih.cursor)) ih.deleteSelection?.({ deferRecord: true })
      const { sectionIndex: sec, paragraphIndex, charOffset } = ih.cursor.getPosition()
      const made = here
        ? answerOf(wasm.pasteControl(sec, paragraphIndex, charOffset))
        : layCellsAt(wasm.doc, sec, paragraphIndex, charOffset, carried)
      if (made?.ok !== true) throw new Error('the engine made no table')
      const { paraIdx, controlIdx } = made
      wasm.setTableProperties(sec, paraIdx, controlIdx, PASTED_TABLE)
      // the empty paragraph the engine puts after a table is needed only where the text ends
      const next = paraIdx + 1
      if (next + 1 < wasm.getParagraphCount(sec)) wasm.doc?.deleteParagraph?.(sec, next)
      return { sectionIndex: sec, paragraphIndex: next, charOffset: 0 }
    },
  })
  ih.updateCaret?.()
  return true
}

/**
 * The services for a paste into the table the caret or the cell block is in: those of the table
 * inside a cell or a text box when it is one. Null in a header or footer, which none reach.
 */
function pasteServices(ih) {
  const services = { wasm: ih.wasm, getInputHandler: () => ih }
  const held = heldTable(ih)
  if (held && leadsThroughHeaderFooter(ih.wasm, held)) return null
  const target = innerTableTarget(ih)
  return target ? innerTableServices(services, target) : services
}

/**
 * Paste copied cells with the caret in one cell of a table (no block), as Hangul does: the
 * 셀 붙이기 dialog asks where they go (table-dialogs.mjs pasteCells), and they overwrite the table
 * from the caret's cell, come in as rows or columns beside it, or go into the caret's cell as a
 * table of their own (all in table-paste.mjs). Only a clipboard that holds cells is taken, copied
 * here or a table of more than one from Hangul or a spreadsheet; anything else, a selection, and
 * places other than a cell keep the studio's paste. In the body cells copied here become a table
 * (pasteCellsInBody).
 */
function cellPasteAtCaret(ih, e) {
  const cursor = ih?.cursor
  if (!cursor?.getPosition || !ih.wasm || !ih.executeOperation) return false
  const elsewhere = [
    'isInHeaderFooter',
    'isInFootnote',
    'isInPictureObjectSelection',
    'isInTableObjectSelection',
  ].some((mode) => typeof cursor[mode] === 'function' && cursor[mode]())
  if (elsewhere) return false
  const html = e?.clipboardData?.getData?.('text/html') ?? ''
  const pos = cursor.getPosition()
  if (pos && pos.parentParaIndex === undefined) return pasteCellsInBody(ih, html)
  // the text of a text box reads as a cell too
  if (selectsSomething(cursor) || !isTableCellPosition(ih.wasm, pos)) return false
  const values = cellGridFromHtml(html)
  if (!values || values.length * values[0].length < (isOwnCopy(html) ? 1 : 2)) return false
  const services = pasteServices(ih)
  if (!services) return false
  const caret = services.getInputHandler().getCursorPosition()
  const at = { sec: caret.sectionIndex, ppi: caret.parentParaIndex, ci: caret.controlIndex }
  try {
    const props = services.wasm.getCellProperties(at.sec, at.ppi, at.ci, caret.cellIndex)
    if (props?.cellProtect) return false
  } catch {
    return false
  }
  const cells = { copied: copiedCells(ih, html), values, foreign: !isHangulCopy(html) }
  const paste = (mode) => {
    tableCommands.pasteCells(services, cells, mode)
    ih.updateCaret?.()
  }
  if (!modalDialog) {
    // a host without the dialog base (a test): Hangul's default, overwrite
    paste('overwrite')
    return true
  }
  const sides = cells.foreign ? ['up', 'down', 'left', 'right'] : tableCommands.pasteSides(services)
  return tableDialogs.pasteCells({ sides, content: !cells.foreign, paste })
}

/**
 * Paste onto a cell block, as Hangul does when cells are selected first: the copied cells
 * (a spreadsheet range, a table, tab-separated text) overwrite the table's cells from the
 * block's top-left cell, contents only, each cell keeping its own look. Cells of Hangul bring all
 * they hold (table-commands.mjs pasteOnBlock), others their text. A single one fills every selected
 * cell. One undo step, which brings the old contents and the block back.
 * Without a block, copied cells pasted at a caret in a cell go through the 셀 붙이기 dialog
 * (cellPasteAtCaret); anything else the studio pastes as before. True when this took the paste.
 */
export function hancomPasteCells(ih, e) {
  const cursor = ih?.cursor
  if (!cursor?.isInCellSelectionMode?.()) return cellPasteAtCaret(ih, e)
  if (cursor.isProtectedCellSelectionMode?.()) return false
  const context = cursor.getCellTableContext?.()
  const range = cursor.getSelectedCellRange?.()
  if (!context || !range || !ih.wasm || !ih.executeOperation) return false
  const data = e?.clipboardData
  const html = data?.getData?.('text/html') ?? ''
  const text = data?.getData?.('text/plain') ?? ''
  const grid = cellGridFromHtml(html) ?? cellGridFromText(text)
  if (!grid) {
    // not cells (a picture): close the block as the studio does for a key it leaves alone,
    // and its paste goes to the caret as before
    cursor.exitCellSelectionMode?.()
    ih.cellSelectionRenderer?.clear?.()
    ih.updateCaret?.()
    return false
  }
  const services = pasteServices(ih)
  if (!services) return false
  const { wasm } = services
  const view = services.getInputHandler()
  const at = { sec: context.sec, ppi: context.ppi, ci: context.ci }
  let byPlace
  let rowCount
  let colCount
  try {
    const dims = wasm.getTableDimensions(at.sec, at.ppi, at.ci)
    rowCount = dims.rowCount
    colCount = dims.colCount
    byPlace = new Map()
    for (let i = 0; i < dims.cellCount; i += 1) {
      const info = wasm.getCellInfo(at.sec, at.ppi, at.ci, i)
      byPlace.set(`${info.row}:${info.col}`, i)
    }
  } catch {
    return false
  }
  // cells taken out of the block with Ctrl+click (the studio keys them "row,col")
  const excluded = cursor.getExcludedCells?.() ?? new Set()
  const single = grid.length === 1 && grid[0].length === 1
  const spanRows = single ? range.endRow - range.startRow + 1 : grid.length
  const spanCols = single ? range.endCol - range.startCol + 1 : grid[0].length
  /** The block covers what was pasted, as after a paste in Hangul. */
  const coverPasted = () => {
    if (!single) {
      const lastRow = Math.min(rowCount, range.startRow + spanRows) - 1
      const lastCol = Math.min(colCount, range.startCol + spanCols) - 1
      cursor.setCellSelectionAnchor?.(range.startRow, range.startCol)
      cursor.setCellSelectionFocus?.(lastRow, lastCol)
    }
    ih.updateCellSelection?.()
  }
  const copied = isHangulCopy(html) ? copiedCells(ih, html) : null
  if (copied && tableCommands.pasteOnBlock(services, copied)) {
    coverPasted()
    return true
  }
  const writes = []
  let outside = 0
  for (let dr = 0; dr < spanRows; dr += 1) {
    for (let dc = 0; dc < spanCols; dc += 1) {
      const value = single ? grid[0][0] : grid[dr][dc]
      if (value === null) continue
      const row = range.startRow + dr
      const col = range.startCol + dc
      if (row >= rowCount || col >= colCount) {
        outside += 1
        continue
      }
      // a merged cell takes the value of its first slot; the slots it covers are skipped
      const cellIdx = byPlace.get(`${row}:${col}`)
      if (cellIdx === undefined || excluded.has(`${row},${col}`)) continue
      writes.push({ cellIdx, value })
    }
  }
  if (writes.length === 0) {
    if (outside > 0) tableCommands.sayOutside(outside)
    return true
  }
  const selection = cursor.captureCellSelection?.() ?? null
  const caret = view.getCursorPosition?.()
  view.executeOperation({
    kind: 'snapshot',
    operationType: 'ieumPasteCells',
    operation: (bridge) => {
      for (const { cellIdx, value } of writes) writeText(bridge, at, cellIdx, value)
      // the caret's cell may now be shorter than its old offset
      const caretWritten =
        caret?.cellIndex !== undefined && writes.some((w) => w.cellIdx === caret.cellIndex)
      return caretWritten ? { ...caret, cellParaIndex: 0, charOffset: 0 } : caret
    },
    selectionBefore: selection ? { mode: 'cellBlock', state: selection } : null,
  })
  coverPasted()
  if (outside > 0) tableCommands.sayOutside(outside)
  return true
}

/**
 * 줄/칸 추가하기 and 지우기, 셀 나누기 and 합치기, 표 나누기 and 붙이기 (table-commands.mjs), on the caret's
 * table or the cell block's. The studio's commands of the same names, the keys and the mobile
 * table sheet all come here.
 */
export const tableCommands = createTableCommands({
  tellUser,
  korean: () => koreanUi,
  outsideScope,
  /** What 표 나누기 and 표 붙이기 need of a table inside a cell or a text box; null for one in the body. */
  innerTable(services) {
    const target = innerTableOf(services?.wasm)
    if (!target) return null
    const { sec, ppi, ci, path } = target
    /** The paragraph of that cell with this number, and the first cell of a table there. */
    const inCell = (cellParaIndex) => [
      ...path.slice(0, -2).map(stepOf),
      { ...stepOf(path[path.length - 2]), cellParaIndex },
    ]
    const tableIn = (cellParaIndex) => [
      ...inCell(cellParaIndex),
      { controlIndex: 0, cellIndex: 0, cellParaIndex: 0 },
    ]
    return {
      bridge: (view) => view,
      /**
       * Cuts the table through its path; the new one is two paragraphs on in the same cell.
       * `closeUp` takes the blank one in between out and says where the new one's first cell is.
       */
      cut(view, row) {
        const { backCellParaIdx } = view.splitTableByPath(sec, ppi, path, row)
        const firstCellAt = (cellParaIndex) => {
          const cellPath = tableIn(cellParaIndex)
          const [{ cellIndex, cellParaIndex: outerPara }] = cellPath
          return {
            parentParaIndex: ppi,
            controlIndex: ci,
            cellIndex,
            cellParaIndex: outerPara,
            cellPath,
          }
        }
        return {
          wasm: innerTableBridge(view, { ...target, path: tableIn(backCellParaIdx) }),
          at: { sec, ppi, ci },
          closeUp() {
            view.mergeParagraphInCellByPath(sec, ppi, JSON.stringify(inCell(backCellParaIdx - 1)))
            return firstCellAt(backCellParaIdx - 1)
          },
        }
      },
      /** The paragraphs of the cell after the table (table-commands.mjs nextTable). */
      below(view) {
        const pathJson = (para) => JSON.stringify(inCell(para))
        return {
          from: path[path.length - 2].cellParaIndex + 1,
          count: view.getCellParagraphCountByPath(sec, ppi, pathJson(0)),
          isTable: (para) => view.getTableDimensionsByPath(sec, ppi, JSON.stringify(tableIn(para))),
          textOf(para) {
            const length = view.getCellParagraphLengthByPath(sec, ppi, pathJson(para))
            return view.getTextInCellByPath(sec, ppi, pathJson(para), 0, length)
          },
          table: (para) => ({
            wasm: innerTableBridge(view, { ...target, path: tableIn(para) }),
            at: { sec, ppi, ci },
          }),
        }
      },
      join: (view) => view.mergeTableWithNextByPath(sec, ppi, path),
    }
  },
})

/** The dialogs of those commands (table-dialogs.mjs), on the studio's own dialog shell. */
const tableDialogs = createTableDialogs({
  korean: () => koreanUi,
  modalDialog: () => modalDialog,
  tableGrid: () => tableGrid,
  commands: tableCommands,
})

/** The right-click menu of a table (table-menus.mjs) in the studio's language. */
export const hancomTableMenu = (kind, own) => tableMenu(kind, own, koreanUi)

/**
 * Ctrl+Enter adds a row below and Ctrl+Backspace deletes the row the caret is in, as
 * Hangul does in a table cell. Both run the studio's table commands, one undo step each; in a
 * table inside a cell or a text box they reach that table by its path (nestedTableCommand).
 * Outside a table the keys keep their meanings (page break, delete the word before); so does
 * a text box itself, which is no table.
 */
function hancomTableRowKey(ih, e) {
  const cursor = ih?.cursor
  if (!cursor?.isInCell?.()) return false
  if (cursor.isInHeaderFooter?.() || cursor.isInFootnote?.()) return false
  if (cursor.isInCellSelectionMode?.() || cursor.isInTableObjectSelection?.()) return false
  if (ih.isFormMode?.()) return false
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return false
  const pos = ih.getCursorPosition?.()
  if (!pos) return false
  if (!isTableCellPosition(ih?.wasm ?? cursor?.wasm, pos)) return false
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault()
    if (ih.dispatcher?.isEnabled?.('ieum:table-insert-row-below')) {
      ih.dispatcher.dispatch('ieum:table-insert-row-below')
    }
    return true
  }
  if (e.key === 'Backspace' && e.ctrlKey && !e.metaKey) {
    e.preventDefault()
    // the last row stays: the engine refuses to empty a table, and this keeps it quiet
    try {
      const inner = innerTableTarget(ih)
      const dims = inner
        ? innerTableBridge(ih.wasm, inner).getTableDimensions(inner.sec, inner.ppi, inner.ci)
        : ih.wasm?.getTableDimensions?.(pos.sectionIndex, pos.parentParaIndex, pos.controlIndex)
      if (dims?.rowCount <= 1) return true
    } catch {
      // let the command answer; it refuses the last row too
    }
    if (ih.dispatcher?.isEnabled?.('table:delete-row')) {
      ih.dispatcher.dispatch('table:delete-row')
    }
    return true
  }
  return false
}

/** What a drag of a table line does by the keys held: Ctrl sizes the table too, Shift one cell. */
const dragKeys = (e) => {
  const grow = Boolean(e?.ctrlKey || e?.metaKey)
  return { grow, alone: Boolean(e?.shiftKey) && !grow }
}

/** Where a drawn cell lies along an axis ('col' across the page) and across it: from, to. */
const reach = (box, axis) => (axis === 'col' ? [box.x, box.x + box.w] : [box.y, box.y + box.h])
const crossOf = (axis) => (axis === 'col' ? 'row' : 'col')

/**
 * The cell the pointer grabs a table line at: of the cells the line ends (`affected`), the one the
 * pointer is beside. Its number, or undefined.
 */
export function hancomDragCell(ih, edge, affected, pageX, pageY) {
  const boxes = (ih?.cachedCellBboxes ?? []).filter((box) => affected.includes(box.cellIdx))
  const along = edge.type === 'col' ? pageY : pageX
  const beside = boxes.find((box) => {
    const [from, to] = reach(box, crossOf(edge.type))
    return (box.pageIndex ?? edge.pageIndex) === edge.pageIndex && along >= from && along <= to
  })
  return (beside ?? boxes[0])?.cellIdx
}

/**
 * The table a line is dragged on: its bridge, its numbers and its path when it is inside a cell or
 * a text box, with the cell block when that is on this table.
 */
function draggedTable(ih, { tableRef: ref, edge }) {
  const { sec, ppi, ci } = ref
  const inner = depthOf(ref.path) > 1
  const target = inner && { sec, ppi, ci, path: tablePathOf(ref.path), where: 'cell', told: true }
  const at = { sec, ppi, ci, page: edge.pageIndex }
  const { cursor } = ih
  const held = cursor.isInCellSelectionMode?.() ? cursor.getCellTableContext?.() : null
  const isThis = (one) =>
    one?.sec === sec &&
    one.ppi === ppi &&
    one.ci === ci &&
    (inner ? sameTable(one.cellPath, target) : depthOf(one.cellPath) < 2)
  const range =
    isThis(held) && !cursor.isProtectedCellSelectionMode?.()
      ? cursor.getSelectedCellRange?.()
      : null
  const block = range && {
    range,
    excluded: cursor.getExcludedCells?.() ?? new Set(),
    state: cursor.captureCellSelection?.() ?? null,
  }
  return { target, at, wasm: target ? innerTableBridge(ih.wasm, target) : ih.wasm, block }
}

/**
 * Where a dragged table line is, from where the pointer is (`wanted`, page px): it does not go
 * further than the cells beside it can give way, which a column does down to its margins and 1 mm
 * (the studio stopped at 0.7 mm, where the letters of a cell run into the next one). How low a row
 * gets its text says when the drag ends. Called at every move of the mouse, so what the cells allow
 * is kept with the drag for each way of dragging.
 */
export function hancomDragPosition(ih, state, wanted, e) {
  const { grow, alone } = dragKeys(e)
  const way = grow ? 'grow' : alone ? 'alone' : 'move'
  const limits = (state.ieumLimits ??= {})
  try {
    limits[way] ??= dragLimits(ih, state, way)
  } catch {
    limits[way] = { min: state.minResizePos, max: state.maxResizePos }
  }
  return Math.min(Math.max(wanted, limits[way].min), limits[way].max)
}

function dragLimits(ih, state, way) {
  const { edge, bboxes, affectedCellIndices, borderOriginalPos: pos, ieumCell } = state
  const axis = edge.type
  const { at, wasm, block } = draggedTable(ih, state)
  const boxes = bboxes.filter((box) => (box.pageIndex ?? edge.pageIndex) === edge.pageIndex)
  const cell = boxes.find((box) => box.cellIdx === ieumCell)
  const inBlock = (box) => block !== null && holdsCell(block.range, box)
  const ending = boxes.filter((box) => affectedCellIndices.includes(box.cellIdx))
  const moving = ending.filter((box) => {
    if (way === 'grow' || !cell) return true
    return inBlock(cell) ? inBlock(box) : way === 'move' || box === cell
  })
  const overlaps = (a, b) => {
    const [[from, to], [start, end]] = [reach(a, crossOf(axis)), reach(b, crossOf(axis))]
    return from < end - 1 && to > start + 1
  }
  const beyond = boxes.filter(
    (box) => Math.abs(reach(box, axis)[0] - pos) <= 1 && moving.some((own) => overlaps(own, box)),
  )
  const table = axis === 'col' ? tablePropsAt(wasm, at) : null
  const leastPx = (box) => {
    const least =
      axis === 'col'
        ? leastWidthOf(wasm.getCellProperties(at.sec, at.ppi, at.ci, box.cellIdx), table)
        : MIN_CELL_SIZE
    return (least ?? Number.NaN) / HWPUNIT_PER_PX
  }
  const lying = (box) => {
    const [x, end] = reach(box, axis)
    return { cellIdx: box.cellIdx, x, w: end - x }
  }
  const free = { min: -Infinity, max: Infinity }
  return lineDragBounds(
    (way === 'grow' ? moving : [...moving, ...beyond]).map(lying),
    pos,
    leastPx,
    free,
  )
}

/**
 * The end of a drag of a table line, by `delta` (HWPUNIT): table-commands.mjs dragLine, one undo
 * step. The studio sized the cells itself, by the heights they store (282 against about 1,280
 * drawn), and knew one way of dragging (studio-hancom-line-drag). False leaves the drag to it, where
 * the table cannot be read.
 */
export function hancomDragLine(ih, state, delta, e) {
  try {
    const { target, at, wasm, block } = draggedTable(ih, state)
    const pos = ih.getCursorPosition()
    const level = target ? target.path.length - 1 : 0
    const own = target
      ? throughTable(pos?.cellPath, target.path)
      : pos?.sectionIndex === at.sec &&
        pos.parentParaIndex === at.ppi &&
        (pos.cellPath?.[0]?.controlIndex ?? pos.controlIndex) === at.ci
    const cells = readCells(wasm, at)
    const here = {
      ih: {
        wasm,
        executeOperation: (desc) =>
          ih.executeOperation({
            ...desc,
            operation: (bridge) =>
              target ? editInner(bridge, target, desc.operation) : desc.operation(bridge),
          }),
        updateCellSelection: () => ih.updateCellSelection?.(),
      },
      cursor: ih.cursor,
      pos,
      at,
      cells,
      block,
      caret: own ? cells[pos.cellPath?.[level]?.cellIndex ?? pos.cellIndex] : null,
      caretTo: (cellIndex) => ({
        ...pos,
        ...(level === (pos.cellPath?.length ?? 1) - 1 ? { cellIndex } : {}),
        cellPath: pos.cellPath?.map((step, i) => (i === level ? { ...step, cellIndex } : step)),
      }),
    }
    tableCommands.dragLine(here, {
      axis: state.edge.type,
      cellIdx: state.ieumCell,
      delta,
      ...dragKeys(e),
    })
    return true
  } catch (error) {
    console.warn('[hancom-keys] a dragged table line could not be read:', error)
    return false
  }
}

/**
 * Keys whose meaning depends on where the caret is: Hangul's row add/delete in a table
 * cell, and the easy formulas with Ctrl+Shift+H/V/J/B/K/N in a table cell only. Elsewhere
 * the key goes on to the studio (Ctrl+Shift+H, document history; Ctrl+Shift+V, the plain
 * paste). Called ahead of the studio's shortcut table.
 */
export function hancomContextKey(ih, e) {
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return false
  if (e.key === 'PageUp' || e.key === 'PageDown') return documentEdgeKey(ih, e)
  // where no tab strip takes Ctrl+(Shift+)Tab first (a window of its own), the page does
  if (e.key === 'Tab' && e.ctrlKey) {
    const take = MAIN_PROCESS_KEYS[e.shiftKey ? 'ctrl-shift-tab' : 'ctrl-tab']
    if (!take(ih)) return false
    e.preventDefault()
    return true
  }
  if (!e.shiftKey && hancomTableRowKey(ih, e)) return true
  if (!e.shiftKey) return false
  const letter = letterOf(e)
  const formula = letter ? EASY_FORMULAS[letter] : undefined
  const dispatcher = ih.dispatcher
  if (!formula || !dispatcher || !dispatcher.isEnabled(formula.id)) return false
  e.preventDefault()
  dispatcher.dispatch(formula.id)
  return true
}

/**
 * Hangul's Ctrl+PageUp/PageDown (문서의 처음으로, 문서의 끝으로; with Shift the block grows
 * there): the studio's own Ctrl+Home/End do exactly that, the view snapping to the document's
 * edge, so the key is handed to them. The studio's PageUp/PageDown take the key only without
 * Ctrl, and nothing else had it.
 */
function documentEdgeKey(ih, e) {
  if (typeof ih?.handleCtrlKey !== 'function') return false
  const key = e.key === 'PageUp' ? 'Home' : 'End'
  e.preventDefault()
  ih.handleCtrlKey({
    key,
    code: key,
    ctrlKey: e.ctrlKey,
    metaKey: e.metaKey,
    shiftKey: e.shiftKey,
    altKey: false,
    repeat: e.repeat === true,
    isComposing: false,
    preventDefault: () => e.preventDefault(),
    stopPropagation: () => e.stopPropagation?.(),
  })
  return true
}

/** A Ctrl key the module takes before the studio's table: a sequence's first key, or a context key. */
export function hancomCtrlKey(ih, e) {
  return hancomChordStart(ih, e) || hancomContextKey(ih, e)
}

const samePlace = (a, b) =>
  a.sectionIndex === b.sectionIndex &&
  a.parentParaIndex === b.parentParaIndex &&
  a.controlIndex === b.controlIndex &&
  a.cellIndex === b.cellIndex &&
  JSON.stringify(a.cellPath ?? null) === JSON.stringify(b.cellPath ?? null)

const paraOf = (pos) => (pos.parentParaIndex === undefined ? pos.paragraphIndex : pos.cellParaIndex)

/**
 * Hangul's Ctrl+Y: deletes the line the caret is on. A paragraph's last line takes the paragraph
 * break with it, so the line is gone and the next paragraph moves up; the last paragraph of the
 * body or a cell keeps its (now empty) line. Body text and table cells; elsewhere (header, note,
 * a selected object or cell block) it does nothing.
 */
export function deleteLine(ih) {
  const cursor = ih?.cursor
  if (!cursor || ih.isFormMode?.()) return false
  if (cursor.isInHeaderFooter() || cursor.isInFootnote()) return false
  if (cursor.isInPictureObjectSelection() || cursor.isInTableObjectSelection()) return false
  if (cursor.isInCellSelectionMode()) return false
  cursor.clearSelection()
  cursor.moveToLineStart()
  cursor.setAnchor()
  cursor.moveToLineEnd()
  const end = cursor.getPosition()
  cursor.moveHorizontal(1)
  const next = cursor.getPosition()
  // past the line end lies either the next paragraph's start (take the break) or the next line
  // of the same paragraph, or nothing at all (the last line): go back to the line end then
  const tookBreak =
    samePlace(end, next) && paraOf(next) === paraOf(end) + 1 && next.charOffset === 0
  // moveTo keeps the anchor
  if (!tookBreak) cursor.moveTo(end)
  const selection = cursor.getSelection()
  if (
    !selection ||
    (samePlace(selection.anchor, selection.focus) &&
      paraOf(selection.anchor) === paraOf(selection.focus) &&
      selection.anchor.charOffset === selection.focus.charOffset)
  ) {
    cursor.clearSelection()
    return false
  }
  ih.deleteSelection()
  ih.updateCaret?.()
  return true
}

/** What Hangul's 보통 모양 (Alt+Shift+C) takes off; size, font, ratio, spacing and shade stay. */
export const NORMAL_SHAPE = {
  bold: false,
  italic: false,
  underline: false,
  underlineType: 'None',
  strikethrough: false,
  superscript: false,
  subscript: false,
  outlineType: 0,
  shadowType: 0,
  emboss: false,
  engrave: false,
  textColor: '#000000',
}

/** Hangul's 날짜/시간 문자열 (Ctrl+K,D) as it writes it by default: 2026년 10월 23일. */
export function dateString(date = new Date()) {
  return `${date.getFullYear()}년 ${date.getMonth() + 1}월 ${date.getDate()}일`
}

/**
 * The easy formula for the cell the caret is in. The cell must be empty and sit in a table of the
 * body (not a table in a cell), and the formula must evaluate. Writes the result the way the
 * studio's block formulas do (the engine's number, as text), as one undo step.
 */
export function runEasyFormula(services, formula) {
  const ih = services.getInputHandler()
  if (!ih) return false
  const pos = ih.getCursorPosition()
  if (pos.parentParaIndex === undefined || pos.controlIndex === undefined) return false
  if (pos.cellIndex === undefined || (pos.cellPath?.length ?? 0) > 1) return false
  const sec = pos.sectionIndex
  const ppi = pos.parentParaIndex
  const ci = pos.controlIndex
  const wasm = services.wasm
  const paras = wasm.getCellParagraphCount(sec, ppi, ci, pos.cellIndex)
  for (let p = 0; p < paras; p += 1) {
    if (wasm.getCellParagraphLength(sec, ppi, ci, pos.cellIndex, p) > 0) return false
  }
  const { row, col } = wasm.getCellInfo(sec, ppi, ci, pos.cellIndex)
  const text = `=${formula.func}(${formula.range})`
  if (!JSON.parse(wasm.evaluateTableFormula(sec, ppi, ci, row, col, text, false)).ok) return false
  ih.executeOperation({
    kind: 'snapshot',
    operationType: 'tableEasyFormula',
    operation: (bridge) => {
      const done = JSON.parse(bridge.evaluateTableFormula(sec, ppi, ci, row, col, text, true))
      if (!done.ok) throw new Error(`easy formula ${text}`)
      return pos
    },
  })
  return true
}

/** Where a backward search starts: the start of the selection (the last match), or the caret. */
function searchStart(ih) {
  const selection = ih.cursor?.getSelection?.()
  if (!selection) return ih.getCursorPosition()
  const { anchor, focus } = selection
  const anchorFirst =
    anchor.paragraphIndex < focus.paragraphIndex ||
    (anchor.paragraphIndex === focus.paragraphIndex && anchor.charOffset <= focus.charOffset)
  return anchorFirst ? anchor : focus
}

/**
 * Hangul's 거꾸로 찾기 (Ctrl+Q,L): the last search again, towards the start of the document.
 * Without a last search it opens the find box.
 */
export function findBackward(services, studio) {
  const ih = services.getInputHandler()
  const query = studio.FindDialog?.lastQuery
  if (!ih || !query) {
    ih?.dispatcher?.dispatch('edit:find')
    return false
  }
  const at = searchStart(ih)
  const hit = services.wasm.searchText(
    query,
    at.sectionIndex,
    at.paragraphIndex,
    at.charOffset,
    false,
    studio.FindDialog.lastCaseSensitive,
    true,
  )
  studio.navigateToSearchHit(ih, hit)
  return !!hit?.found
}

/** Hangul's page number positions (HWP table 150), in the order the dialog lists them. */
export const PAGE_NUMBER_POSITIONS = [
  { code: 1, ko: '왼쪽 위', en: 'Top left' },
  { code: 2, ko: '가운데 위', en: 'Top center' },
  { code: 3, ko: '오른쪽 위', en: 'Top right' },
  { code: 4, ko: '왼쪽 아래', en: 'Bottom left' },
  { code: 5, ko: '가운데 아래', en: 'Bottom center' },
  { code: 6, ko: '오른쪽 아래', en: 'Bottom right' },
  { code: 7, ko: '바깥쪽 위', en: 'Outside top' },
  { code: 8, ko: '바깥쪽 아래', en: 'Outside bottom' },
  { code: 9, ko: '안쪽 위', en: 'Inside top' },
  { code: 10, ko: '안쪽 아래', en: 'Inside bottom' },
  { code: 0, ko: '없음', en: 'None' },
]

/** The number shapes a page number has in both HWP and HWPX (table 134, codes 0..7). */
export const PAGE_NUMBER_FORMATS = [
  { code: 0, sample: '1, 2, 3' },
  { code: 1, sample: '①, ②, ③' },
  { code: 2, sample: 'I, II, III' },
  { code: 3, sample: 'i, ii, iii' },
  { code: 4, sample: 'A, B, C' },
  { code: 5, sample: 'a, b, c' },
  { code: 6, sample: '가, 나, 다' },
  { code: 7, sample: '一, 二, 三' },
]

/** Hangul's default for a section without one: 1, 2, 3 at the bottom center, with dashes. */
export const PAGE_NUMBER_DEFAULT = { format: 0, position: 5, dash: true }

/**
 * Sets the section's page number (Hangul's 쪽 번호 매기기) through the engine call the
 * studio-hancom-page-number patch hands over: one per section, in its first paragraph, replacing
 * the one there was. One undo step.
 */
export function applyPageNumber(services, setting) {
  const ih = services.getInputHandler()
  if (!ih) return false
  const pos = ih.getCursorPosition()
  ih.executeOperation({
    kind: 'snapshot',
    operationType: 'setPageNumberPos',
    operation: (bridge) => {
      const done = JSON.parse(
        bridge.setPageNumberPos(pos.sectionIndex, setting.format, setting.position, setting.dash),
      )
      if (!done.ok) throw new Error('setPageNumberPos')
      return pos
    },
  })
  return true
}

/** The section's page number as the dialog starts with it: the one it has, or Hangul's default. */
export function currentPageNumber(services, section) {
  try {
    const found = JSON.parse(services.wasm.getPageNumberPos(section))
    if (found?.ok && found.pageNumber) {
      const { format, position, dash } = found.pageNumber
      return { format, position, dash }
    }
  } catch {
    // an engine without the call: the default
  }
  return { ...PAGE_NUMBER_DEFAULT }
}

/** The table a table-object selection points at, with its size; null otherwise. */
function selectedTableOf(ih, wasm) {
  const ref = ih?.getSelectedTableRef?.()
  if (!ref) return null
  try {
    return { ref, dims: wasm.getTableDimensions(ref.sec, ref.ppi, ref.ci) }
  } catch {
    return null
  }
}

/** Shift+PageUp/Down: the selected table goes to the front/back of the objects. */
function orderSelectedTable(services, mode) {
  const ih = services.getInputHandler()
  const table = selectedTableOf(ih, services.wasm)
  if (!ih || !table) return false
  if ((table.ref.cellPath?.length ?? 0) > 1) return false
  let moved = false
  try {
    ih.executeOperation({
      kind: 'snapshot',
      operationType: 'tableOrder',
      operation: (bridge) => {
        const done = bridge.changeShapeZOrder(table.ref.sec, table.ref.ppi, table.ref.ci, mode)
        if (!done?.ok || !done.moves?.length) return null
        moved = true
        return ih.getCursorPosition()
      },
    })
  } catch {
    return false
  }
  if (moved) services.eventBus.emit('table-object-selection-changed', true)
  return moved
}

/** How a selected table stands in the text, by the names the keys and the menu use. */
const TABLE_WRAPS = Object.freeze({
  inline: { treatAsChar: true },
  square: { treatAsChar: false, textWrap: 'Square' },
  top: { treatAsChar: false, textWrap: 'TopAndBottom' },
  front: { treatAsChar: false, textWrap: 'InFrontOfText' },
  back: { treatAsChar: false, textWrap: 'BehindText' },
})

/** The 쪽 번호 매기기 dialog, built on the studio's own dialog base (handed in, not imported). */
function pageNumberDialog(ModalDialog, ko, start, onApply) {
  class PageNumberDialog extends ModalDialog {
    constructor() {
      super(ko ? '쪽 번호 매기기' : 'Page Numbering', 380)
      this.setting = { ...start }
    }

    createBody() {
      const doc = globalThis.document
      const body = doc.createElement('div')
      // The shared dialog skin owns the body padding (studio-plugin/dialog-theme.mjs).
      const heading = (text) => {
        const h = doc.createElement('div')
        h.className = 'dialog-section-title'
        h.textContent = text
        return h
      }
      body.appendChild(heading(ko ? '번호 위치' : 'Position'))
      const grid = doc.createElement('div')
      grid.style.cssText =
        'display:grid;grid-template-columns:repeat(3,1fr);gap:4px 12px;margin:6px 0 12px'
      for (const p of PAGE_NUMBER_POSITIONS) {
        const label = doc.createElement('label')
        label.style.cssText = 'display:flex;align-items:center;gap:4px;white-space:nowrap'
        const input = doc.createElement('input')
        input.type = 'radio'
        input.name = 'ieum-page-number-position'
        input.value = String(p.code)
        input.checked = p.code === this.setting.position
        input.addEventListener('change', () => {
          if (input.checked) this.setting.position = p.code
        })
        label.append(input, ko ? p.ko : p.en)
        grid.appendChild(label)
      }
      body.appendChild(grid)
      body.appendChild(heading(ko ? '번호 모양' : 'Number format'))
      const select = doc.createElement('select')
      select.className = 'dialog-select'
      select.style.margin = '6px 0 12px'
      for (const f of PAGE_NUMBER_FORMATS) {
        const option = doc.createElement('option')
        option.value = String(f.code)
        option.textContent = f.sample
        option.selected = f.code === this.setting.format
        select.appendChild(option)
      }
      select.addEventListener('change', () => {
        this.setting.format = Number(select.value)
      })
      body.appendChild(select)
      const dash = doc.createElement('label')
      dash.style.cssText = 'display:flex;align-items:center;gap:4px'
      const box = doc.createElement('input')
      box.type = 'checkbox'
      box.checked = this.setting.dash
      box.addEventListener('change', () => {
        this.setting.dash = box.checked
      })
      dash.append(box, ko ? '줄표 넣기 (- 1 -)' : 'Dashes (- 1 -)')
      body.appendChild(dash)
      return body
    }

    onConfirm() {
      onApply({ ...this.setting })
      return true
    }
  }
  return new PageNumberDialog()
}

/**
 * Studio UI primitives captured when `hancomCommands` registers in `main.ts`,
 * so plugin dialogs (such as TOC and Index dialogs) reuse the editor's native
 * `ModalDialog` shell and `showToast` notifications without importing studio internals.
 */
export function getStudioModalParts() {
  return {
    ModalDialog: modalDialog,
    showToast: toastSink,
  }
}

/**
 * The commands behind the keys the studio has no command for. `locale` is the studio's, which
 * shows itself in Korean or English only; the labels show in its command palette. `studio` hands
 * over what of the studio a command builds on (the studio-hancom-commands patch passes it):
 * InsertTextCommand, ModalDialog, FindDialog and navigateToSearchHit.
 */
export function hancomCommands(locale, studio = {}) {
  const ko = locale === 'ko'
  koreanUi = ko
  toastSink = studio.showToast ?? toastSink
  insertTabCommand = studio.InsertTabCommand ?? insertTabCommand
  modalDialog = studio.ModalDialog ?? modalDialog
  tableGrid = studio.TableCreateDialog ?? tableGrid
  /**
   * One of the studio's commands with its work done here; its name and its place stay. `execute`
   * is handed the studio's own command too.
   */
  const instead = (id, execute, more = {}) => {
    const own = studio.commandOf?.(id)
    return {
      canExecute: (ctx) => ctx.inTable && !ctx.isFormMode,
      label: id,
      ...own,
      id,
      ...more,
      execute(services, params) {
        execute(services, params, own)
        // a dialog keeps the focus; closing it gives it back to the page
        if (!more.opensDialog) services.getInputHandler()?.focus?.()
      },
    }
  }
  const { insertLines, deleteLines, mergeSelected, cutAtCaret, joinNext, equalize } = tableCommands
  const asks = { opensDialog: true }
  const sizes = {
    canExecute: (ctx) => (ctx.inTable || ctx.inCellSelectionMode) && !ctx.isFormMode,
  }
  const commands = [
    instead(
      'table:create',
      (services, params) => {
        // the menu and the keys open the dialog, as in Hangul; the toolbar's button its grid. A
        // finger has no other way to a size than typing, so there it is the grid too
        const { anchorEl } = params ?? {}
        const button = anchorEl?.closest?.('#menu-bar') ? undefined : anchorEl
        const byFinger = globalThis.matchMedia?.('(pointer: coarse)').matches === true
        if (button || byFinger) tableDialogs.tableGrid(services, button)
        else tableDialogs.createTable(services)
      },
      asks,
    ),
    // in a cell block the menus copy, cut and delete the cells, as the keys do there
    ...['edit:copy', 'edit:cut', 'edit:delete'].flatMap((id) => {
      const own = studio.commandOf?.(id)
      if (!own) return []
      const inBlock = (ctx) =>
        ctx.hasDocument && ctx.inCellSelectionMode && (id === 'edit:copy' || !ctx.isFormMode)
      return {
        ...own,
        canExecute: (ctx) => own.canExecute?.(ctx) === true || inBlock(ctx),
        execute(services, params) {
          const ih = services.getInputHandler()
          if (!ih?.cursor?.isInCellSelectionMode?.()) own.execute(services, params)
          else if (id === 'edit:delete') clearCellBlock(ih)
          else copyCellBlock(ih, id === 'edit:cut')
        },
      }
    }),
    instead('table:insert-row-above', (services) => insertLines(services, 'row', true)),
    instead('table:insert-row-below', (services) => insertLines(services, 'row', false)),
    instead('table:insert-col-left', (services) => insertLines(services, 'col', true)),
    instead('table:insert-col-right', (services) => insertLines(services, 'col', false)),
    instead('table:delete-row', (services) => deleteLines(services, 'row')),
    instead('table:delete-col', (services) => deleteLines(services, 'col')),
    instead('table:cell-merge', mergeSelected),
    // the studio has these two turned off: it could not store such sizes
    instead('table:cell-height-equal', (services) => equalize(services, 'row'), sizes),
    instead('table:cell-width-equal', (services) => equalize(services, 'col'), sizes),
    instead('table:split', cutAtCaret),
    instead('table:attach', joinNext),
    instead('table:cell-split', tableDialogs.splitCells, asks),
    instead('table:insert-row-col', tableDialogs.insertLines, asks),
    instead('table:delete-row-col', tableDialogs.deleteLines, asks),
    instead('table:cell-props', (services) => tableDialogs.props(services), asks),
    instead(
      'format:object-properties',
      // a selected table has the same dialog; other objects keep the studio's
      (services, params, own) =>
        services.getInputHandler()?.isInTableObjectSelection?.()
          ? tableDialogs.props(services)
          : own?.execute(services, params),
      asks,
    ),
    instead('table:border-each', (services) => tableDialogs.cellLook(services), asks),
    instead('table:border-one', (services) => tableDialogs.cellLook(services, { one: true }), asks),
    {
      id: 'ieum:delete-line',
      label: ko ? '한 줄 지우기' : 'Delete Line',
      shortcutLabel: 'Ctrl+Y',
      canExecute: (ctx) => ctx.hasDocument && !ctx.isFormMode,
      execute(services) {
        deleteLine(services.getInputHandler())
      },
    },
  ]
  for (const [letter, { color, ko: nameKo, en }] of Object.entries(TEXT_COLORS)) {
    commands.push({
      id: `ieum:text-color-${letter}`,
      label: ko ? nameKo : en,
      shortcutLabel: `Ctrl+M,${letter.toUpperCase()}`,
      canExecute: (ctx) => ctx.hasDocument && !ctx.isFormMode,
      execute(services) {
        services.eventBus.emit('format-char', { textColor: color })
      },
    })
  }
  commands.push(
    {
      id: 'ieum:normal-shape',
      label: ko ? '보통 모양' : 'Normal Shape',
      shortcutLabel: 'Alt+Shift+C',
      canExecute: (ctx) => ctx.hasDocument && !ctx.isFormMode,
      execute(services) {
        services.eventBus.emit('format-char', { ...NORMAL_SHAPE })
      },
    },
    {
      id: 'ieum:insert-date',
      label: ko ? '날짜/시간 문자열' : 'Date String',
      shortcutLabel: 'Ctrl+K,D',
      canExecute: (ctx) => ctx.hasDocument && !ctx.isFormMode,
      execute(services) {
        const ih = services.getInputHandler()
        if (!ih || !studio.InsertTextCommand) return
        if (ih.cursor?.hasSelection?.()) ih.deleteSelection()
        ih.executeOperation({
          kind: 'command',
          command: new studio.InsertTextCommand(ih.getCursorPosition(), dateString()),
        })
        services.eventBus.emit('document-changed')
        ih.focus?.()
      },
    },
    {
      id: 'ieum:hanja',
      label: ko ? '한자로 바꾸기' : 'Convert to Hanja',
      shortcutLabel: 'F9',
      canExecute: (ctx) => ctx.hasDocument && !ctx.isFormMode,
      execute(services) {
        void convertToHanja(services, { ...studio, locale })
      },
    },
    {
      id: 'ieum:workpane-find',
      label: ko ? '찾기 작업창' : 'Find Pane',
      shortcutLabel: 'Ctrl+F',
      canExecute: (ctx) => ctx.hasDocument,
      execute() {
        globalThis.dispatchEvent?.(
          new CustomEvent(WORKPANE_COMMAND_EVENT, {
            detail: { action: 'open', tab: 'find', focus: true },
          }),
        )
      },
    },
    {
      id: 'ieum:find-backward',
      label: ko ? '거꾸로 찾기' : 'Find Backward',
      shortcutLabel: 'Ctrl+Q,L',
      canExecute: (ctx) => ctx.hasDocument,
      execute(services) {
        findBackward(services, studio)
      },
    },
    {
      // Hangul: 파일 → 문서 정보 (Ctrl+Q,I). Reads the counts when it opens, not before.
      id: 'ieum:document-info',
      opensDialog: true,
      label: ko ? '문서 정보' : 'Document Information',
      shortcutLabel: 'Ctrl+Q,I',
      canExecute: (ctx) => ctx.hasDocument,
      execute(services) {
        openDocumentInfo(studio, services, ko)
      },
    },
    {
      id: 'ieum:page-number',
      opensDialog: true,
      label: ko ? '쪽 번호 매기기' : 'Page Numbering',
      shortcutLabel: 'Ctrl+N,P',
      canExecute: (ctx) => ctx.hasDocument && !ctx.isFormMode,
      execute(services) {
        const ih = services.getInputHandler()
        if (!ih || !studio.ModalDialog) return
        const start = currentPageNumber(services, ih.getCursorPosition().sectionIndex)
        pageNumberDialog(studio.ModalDialog, ko, start, (setting) => {
          applyPageNumber(services, setting)
          ih.focus?.()
        }).show()
      },
    },
    {
      id: 'ieum:table-transpose',
      opensDialog: true,
      label: ko ? '표 뒤집기' : 'Flip Table',
      shortcutLabel: 'T',
      canExecute: (ctx) => (ctx.inTable || ctx.inTableObjectSelection) && !ctx.isFormMode,
      execute(services) {
        tableDialogs.flipTable(services)
      },
    },
    {
      id: 'ieum:table-border-each',
      opensDialog: true,
      label: ko ? '표 테두리' : 'Table Border',
      shortcutLabel: 'L',
      canExecute: (ctx) => ctx.inTableObjectSelection && !ctx.isFormMode,
      execute(services) {
        tableDialogs.props(services, { tab: 'border' })
      },
    },
    {
      id: 'ieum:table-border-background',
      opensDialog: true,
      label: ko ? '표 배경' : 'Table Background',
      shortcutLabel: 'C',
      canExecute: (ctx) => ctx.inTableObjectSelection && !ctx.isFormMode,
      execute(services) {
        tableDialogs.props(services, { tab: 'background' })
      },
    },
    ...[
      ['ieum:cell-border-each', 'each', 'border', 'L', '각 셀 테두리', 'Cell Borders (Each Cell)'],
      [
        'ieum:cell-background-each',
        'each',
        'background',
        'C',
        '각 셀 배경',
        'Cell Shading (Each Cell)',
      ],
      ['ieum:cell-border-one', 'asOne', 'border', 'B', '여러 셀 테두리', 'Cell Borders (As One)'],
      [
        'ieum:cell-background-one',
        'asOne',
        'background',
        'F',
        '여러 셀 배경',
        'Cell Shading (As One)',
      ],
    ].map(([id, applyMode, tab, key, nameKo, nameEn]) => ({
      id,
      opensDialog: true,
      label: ko ? nameKo : nameEn,
      shortcutLabel: key,
      canExecute: (ctx) => ctx.inCellSelectionMode && !ctx.isFormMode,
      execute(services) {
        openCellBlockBorder(services, applyMode === 'asOne', tab)
      },
    })),
    {
      id: 'ieum:table-clear-cells',
      label: ko ? '셀 지우기' : 'Clear Cells',
      shortcutLabel: 'Ctrl+E',
      canExecute: (ctx) => ctx.inCellSelectionMode && !ctx.isFormMode,
      execute(services) {
        clearCellBlock(services.getInputHandler())
      },
    },
    {
      id: 'ieum:table-auto-fill',
      label: ko ? '표 자동 채우기' : 'Table Auto Fill',
      shortcutLabel: 'A',
      canExecute: (ctx) => ctx.inCellSelectionMode && !ctx.isFormMode,
      execute(services) {
        fillCellBlock(services.getInputHandler())
      },
    },
    {
      id: 'ieum:table-insert-row-below',
      label: ko ? '아래에 줄 추가' : 'Insert Row Below',
      canExecute: (ctx) => ctx.inTable && !ctx.isFormMode,
      // Ctrl+Enter is Hangul's 줄 추가하기: the caret goes into the new row
      execute(services) {
        tableCommands.insertLines(services, 'row', false, 1, { follow: true })
      },
    },
    {
      id: 'ieum:table-append-row',
      label: ko ? '끝에 줄 추가' : 'Append Row',
      canExecute: (ctx) => ctx.inTable && !ctx.isFormMode,
      // Tab in the last cell: the caret goes on into the new row's first cell
      execute(services) {
        tableCommands.insertLines(services, 'row', false, 1, { follow: true, fromStart: true })
      },
    },
    {
      id: 'ieum:table-resize',
      label: ko ? '표 크기 조절' : 'Resize Table',
      canExecute: (ctx) => ctx.inTableObjectSelection && !ctx.isFormMode,
      execute(services, params) {
        tableCommands.resizeTable(services, params?.direction)
      },
    },
    {
      id: 'ieum:table-order',
      label: ko ? '표 순서' : 'Table Order',
      canExecute: (ctx) => ctx.inTableObjectSelection && !ctx.isFormMode,
      execute(services, params) {
        orderSelectedTable(services, params?.mode === 'back' ? 'back' : 'front')
      },
    },
    {
      id: 'ieum:table-wrap',
      label: ko ? '표 글자 배치' : 'Table Text Wrap',
      canExecute: (ctx) => ctx.inTableObjectSelection && !ctx.isFormMode,
      execute(services, params) {
        const table = TABLE_WRAPS[params?.mode] ?? TABLE_WRAPS.front
        tableCommands.changeProps(services, { table })
      },
    },
    {
      id: 'ieum:table-block-resize',
      label: ko ? '셀 블록 크기 조절' : 'Resize Cell Block',
      canExecute: (ctx) => ctx.inCellSelectionMode && !ctx.isFormMode,
      execute(services, params) {
        tableCommands.moveLine(services, params?.direction)
      },
    },
    {
      id: 'ieum:table-row-column-resize',
      label: ko ? '줄/칸 전체 크기 조절' : 'Resize Row/Column',
      // with the caret in a cell (Ctrl+Alt+arrow) its own row or column
      canExecute: (ctx) => ctx.inTable && !ctx.isFormMode,
      execute(services, params) {
        tableCommands.resizeSelected(services, params?.direction)
      },
    },
    {
      id: 'ieum:table-cell-resize',
      label: ko ? '셀 크기 조절' : 'Resize Cell',
      canExecute: (ctx) => ctx.inCellSelectionMode && !ctx.isFormMode,
      execute(services, params) {
        tableCommands.moveCellEdge(services, params?.direction)
      },
    },
  )
  for (const [letter, formula] of Object.entries(EASY_FORMULAS)) {
    commands.push({
      id: formula.id,
      label: ko ? formula.ko : formula.en,
      shortcutLabel: `Ctrl+Shift+${letter.toUpperCase()}`,
      canExecute: (ctx) => ctx.hasDocument && ctx.inTable && !ctx.isFormMode,
      execute(services) {
        runEasyFormula(services, formula)
      },
    })
  }
  for (let n = 1; n <= STYLE_KEYS; n += 1) {
    commands.push({
      id: `ieum:style-${n}`,
      label: ko ? `스타일 ${n} 적용` : `Apply Style ${n}`,
      shortcutLabel: `Ctrl+${digitOf(n)}`,
      canExecute: (ctx) => ctx.hasDocument && !ctx.isFormMode,
      execute(services) {
        const style = services.wasm.getStyleList()[n - 1]
        if (style) services.getInputHandler()?.applyStyle(style.id)
      },
    })
  }
  return commands
}

const paraTargetJson = (target) => JSON.stringify(target.path)

/** A paragraph the editor formats (its caret's, or each of a selection's): what it is now. */
function headTargetState(wasm, target) {
  if (target.kind === 'body') {
    return {
      props: wasm.getParaPropertiesAt(target.sec, target.para),
      style: wasm.getStyleAt(target.sec, target.para),
    }
  }
  if (target.kind === 'cell') {
    const at = [
      target.sec,
      target.parentPara,
      target.controlIdx,
      target.cellIdx,
      target.cellParaIdx,
    ]
    return { props: wasm.getCellParaPropertiesAt(...at), style: wasm.getCellStyleAt(...at) }
  }
  // a paragraph of a table in a table: the engine reads its shape by path, not its style
  return {
    props: wasm.getCellParaPropertiesAtByPath(
      target.sec,
      target.parentPara,
      paraTargetJson(target),
    ),
    style: null,
  }
}

function applyHeadStep(wasm, { target, style, paraLevel }) {
  if (target.kind === 'body') {
    if (style) wasm.applyStyle(target.sec, target.para, style.id)
    if (paraLevel === undefined) return
    if (wasm.getParaPropertiesAt(target.sec, target.para).paraLevel !== paraLevel) {
      wasm.applyParaFormat(target.sec, target.para, JSON.stringify({ paraLevel }))
    }
    return
  }
  if (target.kind === 'cell') {
    const at = [
      target.sec,
      target.parentPara,
      target.controlIdx,
      target.cellIdx,
      target.cellParaIdx,
    ]
    if (style) wasm.applyCellStyle(...at, style.id)
    if (paraLevel === undefined) return
    if (wasm.getCellParaPropertiesAt(...at).paraLevel !== paraLevel) {
      wasm.applyParaFormatInCell(...at, JSON.stringify({ paraLevel }))
    }
    return
  }
  if (paraLevel === undefined) return
  wasm.applyParaFormatInCellByPath(
    target.sec,
    target.parentPara,
    paraTargetJson(target),
    JSON.stringify({ paraLevel }),
  )
}

/**
 * Hangul's 한 수준 증가 (delta -1) and 한 수준 감소 (delta 1) on the caret's paragraph or
 * each paragraph of the selection, as one undo step. The studio's own read the level off a
 * style named `개요 N` and applied `개요 N±1`: a paragraph whose level the document set any
 * other way (on the paragraph itself, by a style of another name, a numbered paragraph, a
 * style of the level mapping) did not move, and one that did kept a level set on itself.
 * Here the level is the paragraph's own and the styles' own (planHeadLevelChange), and a
 * paragraph of a mapped style moves to the style mapped to the next level.
 *
 * @returns {boolean} whether any paragraph moved
 */
export function changeHeadLevel(services, delta) {
  const ih = services?.getInputHandler?.()
  const wasm = services?.wasm
  if (!ih || !wasm || (delta !== 1 && delta !== -1)) return false
  try {
    const targets = ih.getParaFormatTargetsAtCursor()
    if (!Array.isArray(targets) || targets.length === 0) return false
    const styles = wasm
      .getStyleList()
      .filter((style) => style.type === undefined || style.type === 0)
    const heads = new Map()
    const headOfStyle = (id) => {
      if (!heads.has(id)) {
        let head = null
        try {
          head = wasm.getStyleDetail(id)?.paraProps ?? null
        } catch {
          // a style the engine cannot describe gives no level
        }
        heads.set(id, head)
      }
      return heads.get(id)
    }
    const { styleMap, appStyleMap } = currentOutlineStyleMaps()

    const steps = []
    for (const target of targets) {
      const { props, style } = headTargetState(wasm, target)
      const byHead = () => {
        const plan = planHeadLevelChange({
          head: props,
          style,
          styles,
          headOfStyle,
          delta,
          styleMap,
        })
        return plan.ok ? { target, style: plan.style, paraLevel: plan.toLevel - 1 } : null
      }
      const byMap = () => {
        if (!style?.name) return null
        const plan = planMappedLevelChange({
          styleName: style.name,
          delta,
          styleMap,
          appStyleMap,
          styles,
        })
        return plan.ok ? { target, style: plan.style } : null
      }
      // an outline paragraph by its level; any other by the level its style is mapped to,
      // and a numbered paragraph without such a style by its number level
      const step = props?.headType === 'Outline' ? byHead() : (byMap() ?? byHead())
      if (step) steps.push(step)
    }
    if (steps.length === 0) return false

    const caret = ih.getCursorPosition()
    ih.executeOperation({
      kind: 'snapshot',
      operationType: 'changeHeadLevel',
      operation: (bridge) => {
        for (const step of steps) applyHeadStep(bridge, step)
        return { ...caret }
      },
    })
    return true
  } catch (err) {
    console.warn('[hancom-keys] changeHeadLevel failed:', err)
    return false
  }
}

/**
 * Menu items for the new commands, each after a studio item, or before it with a ^: [command,
 * after, Korean, English].
 */
export const MENU_ITEMS = [
  ['ieum:page-number', 'page:new-page-num', '쪽 번호 매기기', 'Page Numbering'],
  ['ieum:find-backward', 'edit:find-again', '거꾸로 찾기', 'Find Backward'],
  ['ieum:insert-date', 'insert:symbols', '날짜/시간 문자열', 'Date String'],
  ['ieum:hanja', 'ieum:insert-date', '한자로 바꾸기', 'Convert to Hanja'],
  ['ieum:table-transpose', 'table:transpose-copy', '표 뒤집기', 'Flip Table'],
  ['ieum:table-auto-fill', 'table:cell-width-equal', '표 자동 채우기', 'Table Auto Fill'],
  // Hangul has these in its table menus; the studio had them under the right button only
  ['table:split', 'table:delete-row-col', '표 나누기', 'Split Table'],
  ['table:attach', 'table:split', '표 붙이기', 'Join Tables'],
  ['table:delete', 'table:attach', '표 지우기', 'Delete Table'],
  ['table:caption-toggle', 'table:cell-props', '캡션 넣기', 'Caption'],
  ['table:formula', '^table:block-formula', '계산식', 'Formula'],
  // Hangul keeps 문서 정보 at the end of its File menu, after printing
  ['ieum:document-info', 'file:print', '문서 정보', 'Document Information'],
]

/**
 * Puts the new commands into the studio's menus next to their neighbours. Runs before the studio
 * builds its menu bar from the page, so the items work like its own; their keys come from the
 * commands' labels like every other item's.
 */
export function installHancomMenuItems(doc, locale, mac = onMac()) {
  const ko = locale === 'ko'
  // the page writes some keys into its menu itself; clear the ones that no longer start
  if (!mac) {
    for (const id of LABELS_GONE_OFF_MAC) {
      const shortcut = doc.querySelector(`.md-item[data-cmd="${id}"] .md-shortcut`)
      if (shortcut) shortcut.textContent = ''
    }
  }
  for (const [id, after, nameKo, nameEn] of MENU_ITEMS) {
    const before = after.startsWith('^')
    const anchor = doc.querySelector(`.md-item[data-cmd="${before ? after.slice(1) : after}"]`)
    if (!anchor || doc.querySelector(`.md-item[data-cmd="${id}"]`)) continue
    const item = doc.createElement('div')
    item.className = 'md-item'
    item.dataset.cmd = id
    const icon = doc.createElement('span')
    icon.className = 'md-icon'
    const label = doc.createElement('span')
    label.className = 'md-label'
    label.textContent = ko ? nameKo : nameEn
    item.append(icon, label)
    if (before) anchor.before(item)
    else anchor.after(item)
  }
}

/** Every studio command the keys above run; the build checks the studio still has each. */
export function studioCommandIds() {
  const ids = new Set()
  for (const table of Object.values(CHORDS)) {
    for (const target of Object.values(table)) {
      for (const id of Array.isArray(target) ? target : [target]) ids.add(id)
    }
  }
  for (const [, id] of ADDED_SHORTCUTS) ids.add(id)
  for (const [id] of MENU_ITEMS) ids.add(id)
  for (const id of [...Object.keys(LABELS), ...tableMenuCommands()]) ids.add(id)
  return [...ids].filter((id) => !id.startsWith('ieum:')).sort()
}
