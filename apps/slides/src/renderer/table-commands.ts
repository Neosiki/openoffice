/**
 * The commands of the table tabs, the cell menu and the keys, on what is picked in a table. Each is
 * one undo step, and leaves picked what PowerPoint leaves picked (measured there).
 */
import type { TableRenderNode } from '@genoffice/pptx-render'
import type { SetEffectsPatch, TableOp, TablePenPatch, TableStylePatch } from '../shared/ipc'
import type { ActionCtx } from './action-context'
import { caretOffset, editCommitted, flushActiveEdit, restoreCaret } from './active-edit'
import { restoreEditSelection } from './TextEditOverlay'
import { FIT_WIDTH } from './app-constants'
import { t, type StringKey } from './i18n/locale'
import { nextCellSession } from './table-actions'
import { NEAR_PX, tableGesture, type Point, type TableTool } from './table-draw'
import type { TableCellSelection } from './table-selection'
import {
  blockSelection,
  cellsOf,
  countOf,
  sizeOf,
  tableTarget,
  targetIn,
  type Axis,
  type Span,
  type TableTarget,
} from './table-target'

type GetCtx = () => ActionCtx
type Side = 'above' | 'below' | 'left' | 'right'
/** What is picked after a command; the same cells, or the caret where it was, when it is left out */
type Then = (table: TableRenderNode, was: TableTarget) => TableCellSelection | null

const EMU_PER_PX = 9525
/** view px to EMU, on the slide shown */
const emuOf = (ctx: ActionCtx, px: number): number => (px / (ctx.slide?.scale || 1)) * EMU_PER_PX

const lengthOf = ([first, last]: Span): number => last - first + 1
const steps = ([first, last]: Span): number[] =>
  Array.from({ length: last - first + 1 }, (_, i) => first + i)

/** Saves the text being typed in a cell, and says where the caret was in it. */
async function saveTyped(getCtx: GetCtx): Promise<number | undefined> {
  // while a field of the ribbon has the focus the text stays open without it
  if (getCtx().editingCell && !document.activeElement?.closest('.slide-text-editor'))
    restoreEditSelection()
  const caret = caretOffset()
  await flushActiveEdit(getCtx())
  await editCommitted(getCtx())
  return caret
}

interface RunOptions {
  then?: Then
  /** what the status line says when the deck does not take the ops */
  failed?: StringKey
  /** left for something else: nothing is picked anew, and the caret stays out of the cell */
  leave?: boolean
}

/** Runs the ops `make` gives for the table as it is with what was typed in it saved. */
async function run(
  getCtx: GetCtx,
  make: (target: TableTarget, ctx: ActionCtx) => TableOp[],
  { then, failed = 'appStatusTableFailed', leave }: RunOptions = {},
): Promise<void> {
  const before = getCtx()
  const { editingCell: typed, tableSelection: picked } = before
  const target = tableTarget(before)
  if (!target) return
  const caret = await saveTyped(getCtx)
  const ctx = getCtx()
  const { sourceId } = target.table
  const table = ctx.slide?.nodes.find((n) => n.sourceId === sourceId)
  if (table?.type !== 'table') return
  const was = targetIn(table, target.cells)
  const ops = make(was, ctx)
  if (!ops.length) return
  const r = await window.slidesApi.editTable({ slideIndex: ctx.current, sourceId, ops })
  const now = getCtx()
  if (!r) return now.setStatus(t(failed))
  now.applySlide(ctx.current, r.slide)
  if (leave) return
  now.setSelectedIds([r.sourceId])
  if (then) {
    const after = r.slide.nodes.find((n) => n.sourceId === r.sourceId)
    now.setEditingCell(null)
    now.setTableSelection(after?.type === 'table' ? then(after, was) : null)
  } else if (typed) {
    const { row, col } = typed
    now.setEditingCell({ sourceId: r.sourceId, row, col, session: nextCellSession() })
    if (caret !== undefined) await restoreCaret(caret)
  } else if (picked) now.setTableSelection({ ...picked, sourceId: r.sourceId })
}

/** As many new rows or columns as are picked, beside them, and those are picked then. */
export function insertLines(getCtx: GetCtx, side: Side): Promise<void> {
  const axis: Axis = side === 'above' || side === 'below' ? 'rows' : 'cols'
  const where = ({ table, cells, ...span }: TableTarget) => {
    // columns run the other way in a table from right to left
    const before = side === 'above' || side === (table.rtl ? 'right' : 'left')
    const [first, last] = span[axis]
    // beside a whole table there is one new row or column
    const count = cells ? last - first + 1 : 1
    return { before, count, index: before ? first : last }
  }
  return run(
    getCtx,
    (target) => {
      const { before, count, index } = where(target)
      const kind = axis === 'rows' ? 'insert-row' : 'insert-col'
      return [{ op: 'tableStructure', kind, index, before, count }]
    },
    {
      then: (table, was) => {
        const { before, count, index } = where(was)
        const at = before ? index : index + 1
        return blockSelection(table, { [axis]: [at, at + count - 1] })
      },
      failed: 'appStatusTableInsertFailed',
    },
  )
}

/** Takes the rows or columns picked out of the table; with all of them the table goes. */
export function deleteLines(getCtx: GetCtx, axis: Axis): Promise<void> {
  const target = tableTarget(getCtx())
  if (target && lengthOf(target[axis]) === countOf(target.table, axis)) return deleteTable(getCtx)
  return run(
    getCtx,
    ({ [axis]: [first, last] }) => [
      {
        op: 'tableStructure',
        kind: axis === 'rows' ? 'delete-row' : 'delete-col',
        index: first,
        count: last - first + 1,
      },
    ],
    {
      then: (table, { [axis]: [first] }) => {
        const at = Math.min(first, countOf(table, axis) - 1)
        return blockSelection(table, { [axis]: [at, at] })
      },
    },
  )
}

export async function deleteTable(getCtx: GetCtx): Promise<void> {
  const target = tableTarget(getCtx())
  if (!target) return
  await saveTyped(getCtx)
  const { current } = getCtx()
  const slide = await window.slidesApi.deleteElement({
    slideIndex: current,
    sourceId: target.table.sourceId,
  })
  if (!slide) return
  getCtx().setSelectedIds([])
  getCtx().applySlide(current, slide)
}

/** Whether there are cells to merge: two or more picked */
export const canMerge = (target: TableTarget | null): boolean => (target?.cells?.length ?? 0) > 1

export function mergeCells(getCtx: GetCtx): Promise<void> {
  if (!canMerge(tableTarget(getCtx()))) return Promise.resolve()
  return run(
    getCtx,
    ({ rows, cols }) => [
      {
        op: 'tableMerge',
        kind: 'merge-range',
        row: rows[0],
        col: cols[0],
        row2: rows[1],
        col2: cols[1],
      },
    ],
    {
      then: (table, { rows, cols }) => blockSelection(table, { rows, cols }),
      failed: 'appStatusMergeFailed',
    },
  )
}

/** Every cell picked becomes that many columns and rows, and all the pieces are picked. */
export function splitCells(getCtx: GetCtx, cols: number, rows: number): Promise<void> {
  return run(
    getCtx,
    (target, ctx) => {
      const cells = cellsOf(target)
      const { gridY } = target.table
      const rowHeights = gridY.slice(1).map((y, i) => emuOf(ctx, y - gridY[i]!))
      return [{ op: 'tableMerge', kind: 'split', ...cells[0]!, cells, cols, rows, rowHeights }]
    },
    {
      // what there is more of now has all come in between the first and the last one
      then: (table, was) => {
        const grown = (axis: Axis): Span => {
          const more = countOf(table, axis) - countOf(was.table, axis)
          return [was[axis][0], was[axis][1] + more]
        }
        return blockSelection(table, { rows: grown('rows'), cols: grown('cols') })
      },
      failed: 'appStatusTableSplitFailed',
    },
  )
}

const sized = (axis: Axis, line: number, emu: number): TableOp =>
  axis === 'rows'
    ? { op: 'setTableRowHeight', row: line, hEmu: emu }
    : { op: 'setTableColWidth', col: line, wEmu: emu }

/** Each row picked as high as this, or each column as wide. Without `goOn` the field was left for something else. */
export const setLineSize = (
  getCtx: GetCtx,
  axis: Axis,
  emu: number,
  goOn: boolean,
): Promise<void> =>
  run(getCtx, (target) => steps(target[axis]).map((line) => sized(axis, line, emu)), {
    leave: !goOn,
  })

/** The rows or columns picked share the room they have, as they are drawn; all of them for a single one. */
export function distributeLines(getCtx: GetCtx, axis: Axis): Promise<void> {
  return run(getCtx, (target, ctx) => {
    const { table } = target
    const span: Span = lengthOf(target[axis]) > 1 ? target[axis] : [0, countOf(table, axis) - 1]
    const grid = axis === 'rows' ? table.gridY : table.gridX
    const each = emuOf(ctx, (grid[span[1] + 1]! - grid[span[0]]!) / lengthOf(span))
    return steps(span).map((line) => sized(axis, line, each))
  })
}

export type CellMargins = Record<'l' | 'r' | 't' | 'b', number>

export const setCellMargins = (
  getCtx: GetCtx,
  margins: Partial<CellMargins> | null,
): Promise<void> =>
  run(getCtx, (target) => [{ op: 'setTableCellMargins', cells: cellsOf(target), margins }])

/** A style, or one of its options: always for the whole table */
export const setTableStyle = (getCtx: GetCtx, patch: TableStylePatch): Promise<void> =>
  run(getCtx, () => [{ op: 'setTableStyle', ...patch }])

/** Shading and borders: for the cells picked */
export const formatCells = (getCtx: GetCtx, patch: TableStylePatch): Promise<void> =>
  run(getCtx, ({ cells }) => [{ op: 'setTableStyle', ...patch, ...(cells ? { cells } : {}) }])

/** A shadow or a reflection of the table picked; null takes it away. */
export const setTableEffects = (
  getCtx: GetCtx,
  effects: Pick<SetEffectsPatch, 'shadow' | 'reflection'>,
): Promise<void> => run(getCtx, () => [{ op: 'setEffects', effects }])

/**
 * A drag of the table pen or the eraser, from one point of the slide to another (px). The table it was
 * on is selected then, a new one too. Nothing happens where it means nothing.
 */
export async function drawInTable(
  getCtx: GetCtx,
  tool: TableTool,
  from: Point,
  to: Point,
  pen: TablePenPatch,
): Promise<void> {
  const ctx = getCtx()
  const { slide, current } = ctx
  const gesture = slide && tableGesture(slide, tool, from, to, ctx.zoom)
  if (!gesture) return
  const emu = (px: number) => Math.round(emuOf(ctx, px))
  let r
  if (gesture.kind === 'table') {
    const { x, y, w, h } = gesture
    const offset = { x: emu(x), y: emu(y), cx: emu(w), cy: emu(h) }
    r = await window.slidesApi.drawTable({ slideIndex: current, offset, pen })
  } else {
    const { table } = gesture
    const op: TableOp =
      gesture.kind === 'diagonal'
        ? {
            op: 'setTableStyle',
            cells: [{ row: gesture.cell.row, col: gesture.cell.col }],
            borderPreset: gesture.preset,
            ...pen,
          }
        : lineOp(gesture)
    function lineOp({ axis, ...line }: Extract<typeof gesture, { kind: 'line' }>): TableOp {
      // the engine counts from the first column of the file
      const wide = table.gridX[table.gridX.length - 1] ?? 0
      const col = (x: number) => emu(table.rtl ? wide - x : x)
      const [across, along] = axis === 'cols' ? [col, emu] : [emu, col]
      return {
        op: 'drawTableLine',
        tool,
        axis,
        at: across(line.at),
        from: along(line.from),
        to: along(line.to),
        near: emu(NEAR_PX / ctx.zoom),
        rowHeights: table.gridY.slice(1).map((y, i) => emu(y - table.gridY[i]!)),
        ...pen,
      }
    }
    r = await window.slidesApi.editTable({
      slideIndex: current,
      sourceId: table.sourceId,
      ops: [op],
    })
  }
  if (!r) return
  const now = getCtx()
  now.applySlide(current, r.slide)
  now.setTableSelection(null)
  now.setSelectedIds([r.sourceId])
  now.openContextTab('tableDesign')
}

/** Select: the table, or all of the rows or columns the cells picked are in */
export async function selectLines(getCtx: GetCtx, what: Axis | 'table'): Promise<void> {
  const target = tableTarget(getCtx())
  if (!target) return
  await saveTyped(getCtx)
  const { sourceId } = target.table
  const { slide, setSelectedIds, setTableSelection } = getCtx()
  const table = slide?.nodes.find((n) => n.sourceId === sourceId)
  setSelectedIds([sourceId])
  setTableSelection(
    what !== 'table' && table?.type === 'table'
      ? blockSelection(table, { [what]: target[what] })
      : null,
  )
}

/** The table as high or wide as this. In proportion the other way too, its text and margins with it. */
export async function setTableSize(
  getCtx: GetCtx,
  side: 'w' | 'h',
  emu: number,
  inProportion: boolean,
): Promise<void> {
  const target = tableTarget(getCtx())
  if (!target || !(emu > 0)) return
  await saveTyped(getCtx)
  const ctx = getCtx()
  const { sourceId } = target.table
  const node = ctx.slide?.nodes.find((n) => n.sourceId === sourceId)
  if (!node || !ctx.slide) return
  const { box } = node
  const by = ((emu / EMU_PER_PX) * ctx.slide.scale) / box[side]
  const r = await window.slidesApi.editTransform({
    slideIndex: ctx.current,
    sourceId,
    xPx: box.x,
    yPx: box.y,
    wPx: side === 'w' || inProportion ? box.w * by : box.w,
    hPx: side === 'h' || inProportion ? box.h * by : box.h,
    rotationDeg: box.rotationDeg ?? 0,
    fitWidthPx: FIT_WIDTH,
    ...(inProportion ? { scaleText: true } : {}),
  })
  if (r) getCtx().applySlide(ctx.current, r)
}

/** The line after a column dragged: that is as wide as this, and the next one gives the room. */
export async function moveColumnEdge(
  getCtx: GetCtx,
  sourceId: string,
  col: number,
  wPx: number,
): Promise<void> {
  const ctx = getCtx()
  const table = ctx.slide?.nodes.find((n) => n.sourceId === sourceId)
  if (table?.type !== 'table') return
  const next = table.gridX[col + 2]
  const ops = [sized('cols', col, emuOf(ctx, wPx))]
  if (next !== undefined)
    ops.push(sized('cols', col + 1, emuOf(ctx, next - table.gridX[col]! - wPx)))
  const r = await window.slidesApi.editTable({ slideIndex: ctx.current, sourceId, ops })
  if (r) getCtx().applySlide(ctx.current, r.slide)
}

/** A column as wide as its longest line: a double click on its edge */
export async function fitColumn(getCtx: GetCtx, sourceId: string, col: number): Promise<void> {
  const { current } = getCtx()
  const slide = await window.slidesApi.fitTableColumn({ slideIndex: current, sourceId, col })
  if (slide) getCtx().applySlide(current, slide)
}

/** The sizes the fields of the ribbon show (EMU); null when the rows or columns picked differ */
export function sizesOf(
  target: TableTarget,
  scale: number,
): { row: number | null; col: number | null; w: number; h: number } {
  const emu = (px: number) => (px / scale) * EMU_PER_PX
  const line = (axis: Axis) => {
    const px = sizeOf(target, axis)
    return px === null ? null : emu(px)
  }
  const { w, h } = target.table.box
  return { row: line('rows'), col: line('cols'), w: emu(w), h: emu(h) }
}
