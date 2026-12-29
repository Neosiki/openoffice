/**
 * The right-click menus of a table, one for the caret in a cell, one for a cell block and one for a
 * selected table, with the entries and the order Hancom Hangul 2024 has in each (looked at from
 * outside, 2026-12-26). What Hangul has and this editor has not is left out (표마당, 차트, 교정 부호, 태그);
 * what only this editor has comes after. The studio had one menu of thirty entries for the first two.
 */
import { holdsCell } from './table-grid.mjs'

/** Where the entries go that others put into the studio's menu: memos, the app's writing help, contents. */
const OTHERS = Symbol('others')

const BORDERS = {
  menu: ['셀 테두리/배경', 'Cell Borders/Shading'],
  items: ['table:border-each', 'table:border-one'],
}
const EASY = {
  menu: ['쉬운 계산식', 'Quick Formulas'],
  items: [
    'ieum:easy-sum-left',
    'ieum:easy-sum-above',
    'ieum:easy-avg-left',
    'ieum:easy-avg-above',
    'ieum:easy-product-left',
    'ieum:easy-product-above',
  ],
}
const BLOCK_SUMS = {
  menu: ['블록 계산식', 'Block Formulas'],
  items: ['table:block-sum', 'table:block-avg', 'table:block-product', 'table:block-formula'],
}
const NUMBERS = {
  menu: ['1,000 단위 구분 쉼표', 'Number Format'],
  items: ['table:thousand-sep', 'table:decimal-add', 'table:decimal-remove'],
}
const TRANSPOSE = {
  menu: ['행/열 바꿈', 'Transpose'],
  items: ['table:transpose-copy', 'table:transpose-paste'],
}
const order = (mode, shortcut, ko, en) => ({
  id: 'ieum:table-order',
  params: { mode },
  shortcut,
  label: [ko, en],
})
const wrap = (mode, shortcut, ko, en) => ({
  id: 'ieum:table-wrap',
  params: { mode },
  shortcut,
  label: [ko, en],
})
const ORDER = {
  menu: ['순서', 'Order'],
  items: [
    order('front', 'Shift+PageUp', '맨 앞으로', 'Bring to Front'),
    order('back', 'Shift+PageDown', '맨 뒤로', 'Send to Back'),
  ],
}
const PLACE = {
  menu: ['배치', 'Text Wrapping'],
  items: [
    wrap('inline', '', '글자처럼 취급', 'As a Character'),
    wrap('square', '', '어울림', 'Square'),
    wrap('top', '', '자리 차지', 'Top and Bottom'),
    wrap('front', 'Shift+Home', '글 앞으로', 'In Front of Text'),
    wrap('back', 'Shift+End', '글 뒤로', 'Behind Text'),
  ],
}

const MENUS = {
  caret: [
    ['edit:cut', 'edit:copy', 'edit:paste', 'edit:format-copy', 'edit:format-paste'],
    ['insert:symbols'],
    ['format:char-shape', 'format:para-shape', 'format:style-dialog', 'format:para-num-shape'],
    [OTHERS],
    [
      'table:cell-props',
      BORDERS,
      'table:cell-split',
      'table:insert-row-col',
      'table:delete-row-col',
    ],
    [EASY, 'table:formula'],
    ['ieum:table-transpose', 'table:caption-toggle', 'table:split', 'table:attach', 'table:delete'],
  ],
  block: [
    ['edit:cut', 'edit:copy', 'edit:paste', 'ieum:table-clear-cells'],
    ['format:char-shape', 'format:para-shape', 'format:style-dialog'],
    [OTHERS],
    ['table:cell-props', BORDERS],
    ['table:cell-height-equal', 'table:cell-width-equal', 'table:cell-merge', 'table:cell-split'],
    ['table:insert-row-col', 'table:delete-row-col'],
    ['ieum:table-auto-fill', NUMBERS, BLOCK_SUMS, TRANSPOSE],
  ],
  object: [
    ['table:cell-props'],
    ['edit:cut', 'edit:copy', 'edit:paste', 'table:delete'],
    [ORDER, PLACE],
    ['table:caption-toggle', 'ieum:table-transpose', 'table:attach'],
    [OTHERS],
  ],
}

/** Entries named here and not by the command: those that open a dialog say so. */
const LABELS = {
  'format:char-shape': ['글자 모양...', 'Character Shape...'],
  'format:para-shape': ['문단 모양...', 'Paragraph Shape...'],
  'format:style-dialog': ['스타일...', 'Styles...'],
  'format:para-num-shape': ['문단 번호 모양...', 'Numbering...'],
  'insert:symbols': ['문자표...', 'Symbols...'],
  'table:cell-props': ['표/셀 속성...', 'Table/Cell Properties...'],
  'table:border-each': ['각 셀마다 적용...', 'Each Cell...'],
  'table:border-one': ['하나의 셀처럼 적용...', 'As One Cell...'],
  'table:cell-split': ['셀 나누기...', 'Split Cells...'],
  'table:insert-row-col': ['줄/칸 추가하기...', 'Insert Rows/Columns...'],
  'table:delete-row-col': ['줄/칸 지우기...', 'Delete Rows/Columns...'],
  'table:formula': ['계산식...', 'Formula...'],
  'ieum:table-transpose': ['표 뒤집기...', 'Flip Table...'],
  'table:transpose-copy': ['복사', 'Copy'],
  'table:transpose-paste': ['붙여넣기', 'Paste'],
}

/** The commands the menus name; whatever else is in the studio's own ones came from others. */
const KNOWN = new Set(
  Object.values(MENUS)
    .flat(2)
    .flatMap((entry) => entry.items ?? entry)
    .filter((entry) => entry !== OTHERS)
    .map((entry) => entry.id ?? entry),
)
export const tableMenuCommands = () => [...KNOWN]

/**
 * The menu of `kind` ('caret', 'block' or 'object') for the context menu (context-menu.mjs), in
 * Korean or English. `own` is the studio's list for the place, from which others' entries are kept.
 */
export function tableMenu(kind, own, korean) {
  const say = (texts) => texts?.[korean ? 0 : 1]
  const command = (entry) => {
    const { id, params, shortcut, label } = typeof entry === 'string' ? { id: entry } : entry
    return { type: 'command', commandId: id, params, shortcut, label: say(label ?? LABELS[id]) }
  }
  const others = (own ?? []).filter(
    ({ type, commandId }) => type !== 'separator' && !KNOWN.has(commandId),
  )
  const itemsOf = (entry) => {
    if (entry === OTHERS) return others
    if (!entry.menu) return [command(entry)]
    return [{ type: 'menu', label: say(entry.menu), items: entry.items.map(command) }]
  }
  return MENUS[kind]
    .map((group) => group.flatMap(itemsOf))
    .filter((group) => group.length > 0)
    .flatMap((group, i) => (i === 0 ? group : [{ type: 'separator' }, ...group]))
}

const samePath = (a, b) =>
  a?.length === b?.length &&
  a.every(
    (step, i) =>
      step.controlIndex === b[i].controlIndex &&
      (i === a.length - 1 ||
        (step.cellIndex === b[i].cellIndex && step.cellParaIndex === b[i].cellParaIndex)),
  )
const pathOf = (pos) =>
  pos.cellPath?.length
    ? pos.cellPath
    : [
        {
          controlIndex: pos.controlIndex,
          cellIndex: pos.cellIndex,
          cellParaIndex: pos.cellParaIndex,
        },
      ]

/** Whether a cell block holds the cell a place is in. */
function inCellBlock(ih, hit) {
  const { cursor } = ih
  const table = cursor.getCellTableContext?.()
  const range = cursor.getSelectedCellRange?.()
  if (!table || !range || table.sec !== hit.sectionIndex || table.ppi !== hit.parentParaIndex) {
    return false
  }
  const path = pathOf(hit)
  const depth = table.cellPath?.length ?? 1
  if (
    path.length < depth ||
    !samePath(path.slice(0, depth), table.cellPath ?? [{ controlIndex: table.ci }])
  ) {
    return false
  }
  try {
    const { cellIndex } = path[depth - 1]
    const cell =
      depth > 1
        ? ih.wasm.getCellInfoByPath(table.sec, table.ppi, JSON.stringify(path.slice(0, depth)))
        : ih.wasm.getCellInfo(table.sec, table.ppi, table.ci, cellIndex)
    return holdsCell(range, cell) && !cursor.getExcludedCells?.()?.has(`${cell.row},${cell.col}`)
  } catch {
    return false
  }
}

/** Whether a place lies in the selected text, when that is within one cell. */
function inSelectedText(ih, hit) {
  const selection = ih.cursor.hasSelection?.() ? ih.getSelection?.() : null
  if (!selection) return false
  const { start, end } = selection
  const cellOf = (pos) =>
    JSON.stringify([
      pos.sectionIndex,
      pos.parentParaIndex,
      pathOf(pos).map((step, i, all) =>
        i === all.length - 1
          ? [step.controlIndex, step.cellIndex]
          : [step.controlIndex, step.cellIndex, step.cellParaIndex],
      ),
    ])
  if (
    start.parentParaIndex === undefined ||
    cellOf(start) !== cellOf(hit) ||
    cellOf(end) !== cellOf(hit)
  )
    return false
  const place = (pos) => (pathOf(pos).at(-1).cellParaIndex ?? 0) * 1e6 + pos.charOffset
  return place(hit) >= place(start) && place(hit) <= place(end)
}

/**
 * A right click in a table: the caret goes to the cell that was clicked, as in Hangul, unless the
 * click was on a cell block or on selected text, which it keeps. The studio left the caret where
 * it was, and its menu worked on that cell. Returns the kind of menu to show.
 */
export function rightClickInTable(ih, hit) {
  const { cursor } = ih
  const inBlock = cursor.isInCellSelectionMode?.() === true
  if (inBlock && inCellBlock(ih, hit)) return 'block'
  if (!inBlock && inSelectedText(ih, hit)) return 'caret'
  if (inBlock) ih.exitCellSelectionMode?.()
  cursor.clearSelection?.()
  cursor.moveToHit?.(hit)
  cursor.resetPreferredX?.()
  ih.updateCaret?.()
  ih.selectionRenderer?.clear?.()
  return 'caret'
}
