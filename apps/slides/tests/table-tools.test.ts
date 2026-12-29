// What the table commands act on, what they ask of the deck, and what is picked afterwards: as
// measured on PowerPoint for Windows.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { TableRenderNode } from '@genoffice/pptx-render'
import type { ActionCtx } from '../src/renderer/action-context'
import { handleGlobalKeydown } from '../src/renderer/keyboard-actions'
import { setModuleLang, t } from '../src/renderer/i18n/locale'
import * as tableActions from '../src/renderer/table-actions'
import {
  canMerge,
  deleteLines,
  distributeLines,
  drawInTable,
  fitColumn,
  formatCells,
  insertLines,
  mergeCells,
  moveColumnEdge,
  selectLines,
  setLineSize,
  setTableSize,
  setTableStyle,
  sizesOf,
  splitCells,
} from '../src/renderer/table-commands'
import { cellMarginsOf, marginPresetOf } from '../src/renderer/table-margins'
import { makeTableCellSelection, type CellCoord } from '../src/renderer/table-selection'
import { tableStyleLabel } from '../src/renderer/table-styles'
import {
  blockSelection,
  cellBeside,
  sizeOf,
  tableTarget,
  targetIn,
  wholeLines,
} from '../src/renderer/table-target'
import { makeTable } from './helpers/table'

const typed = vi.hoisted(() => ({ caret: undefined as number | undefined, log: [] as string[] }))
vi.mock('../src/renderer/active-edit', async (original) => ({
  ...(await original<object>()),
  caretOffset: () => typed.caret,
  flushActiveEdit: vi.fn(async () => void typed.log.push('saved')),
  editCommitted: vi.fn(async () => {}),
  restoreCaret: vi.fn(async (at: number) => void typed.log.push(`caret ${at}`)),
}))
vi.mock('../src/renderer/TextEditOverlay', () => ({ restoreEditSelection: vi.fn(() => true) }))
vi.mock('../src/renderer/file-actions', () => ({ flushActiveEdit: vi.fn(async () => {}) }))
vi.mock('../src/renderer/clipboard-actions', () => ({}))
vi.mock('../src/renderer/slide-actions', () => ({}))
vi.mock('../src/renderer/show-actions', () => ({}))
vi.mock('../src/renderer/arrange-actions', () => ({}))

const at = (row: number, col: number): CellCoord => ({ row, col })
/** The cells from one to another, as `row,col` */
const names = (cells: readonly CellCoord[]) =>
  cells.map(({ row, col }) => `${row},${col}`).join(' ')

type Over = { from?: CellCoord; to?: CellCoord; typing?: CellCoord; after?: TableRenderNode }
/** The app with `table` selected: cells `from`..`to` picked, or the caret in `typing` */
function makeCtx(table: TableRenderNode, { from, to, typing, after = table }: Over = {}) {
  const slide = { scale: 1, nodes: [table] }
  const api = {
    editTable: vi.fn(async () => ({ slide: { ...slide, nodes: [after] }, sourceId: 'tbl' })),
    editTransform: vi.fn(async () => slide),
    fitTableColumn: vi.fn(async () => slide),
    deleteElement: vi.fn(async () => ({ ...slide, nodes: [] })),
  }
  ;(window as unknown as { slidesApi: unknown }).slidesApi = api
  const ctx = {
    current: 0,
    slide,
    slides: [slide],
    selectedIds: ['tbl'],
    selectedSlides: [0],
    tableSelection: from ? makeTableCellSelection(table, from, to ?? from) : null,
    editing: null,
    editingCell: typing ? { sourceId: 'tbl', ...typing } : null,
    masterItems: null,
    inkTool: 'select',
    viewMode: 'normal',
    findNodeCtx: () => ({ node: table }),
    applySlide: vi.fn(),
    setStatus: vi.fn(),
    setSelectedIds: vi.fn(),
    setTableSelection: vi.fn(),
    setEditingCell: vi.fn(),
    table: { remove: vi.fn() },
  }
  const ops = () => (api.editTable.mock.calls as unknown as Array<[{ ops: unknown[] }]>)[0]?.[0].ops
  const pickedAfter = () => {
    const sel = ctx.setTableSelection.mock.lastCall?.[0] as { cells: CellCoord[] } | null
    return sel && names(sel.cells)
  }
  return { ctx: ctx as unknown as ActionCtx & typeof ctx, api, ops, pickedAfter }
}
const get = (ctx: ActionCtx) => () => ctx

beforeEach(() => {
  vi.clearAllMocks()
  typed.caret = undefined
  typed.log = []
  document.body.innerHTML = ''
})

describe('what a command acts on', () => {
  const table = makeTable(4, 4)

  it('is the cells picked, the cell typed in, or the whole table', () => {
    const picked = tableTarget(makeCtx(table, { from: at(1, 1), to: at(2, 1) }).ctx)
    expect(picked).toMatchObject({ rows: [1, 2], cols: [1, 1], cells: [at(1, 1), at(2, 1)] })
    const typing = tableTarget(makeCtx(table, { typing: at(3, 0) }).ctx)
    expect(typing).toMatchObject({ rows: [3, 3], cols: [0, 0], cells: [at(3, 0)] })
    expect(tableTarget(makeCtx(table).ctx)).toMatchObject({
      rows: [0, 3],
      cols: [0, 3],
      cells: null,
    })
  })

  it('counts every row and column a merged cell lies over', () => {
    const merged = makeTable(4, 4, { merged: [{ row: 1, col: 1, gridSpan: 2, rowSpan: 2 }] })
    expect(targetIn(merged, [at(1, 1)])).toMatchObject({ rows: [1, 2], cols: [1, 2] })
    expect(names(blockSelection(merged, { rows: [2, 2] })!.cells)).toBe('1,1 2,0 2,3')
  })

  it('tells whole rows and columns from cells, and from all of them', () => {
    const lines = (from: CellCoord, to: CellCoord) =>
      wholeLines(targetIn(table, makeTableCellSelection(table, from, to).cells))
    expect(lines(at(1, 0), at(1, 3))).toBe('rows')
    expect(lines(at(0, 2), at(3, 3))).toBe('cols')
    expect(lines(at(0, 0), at(3, 3))).toBeNull()
    expect(lines(at(1, 1), at(1, 3))).toBeNull()
    expect(wholeLines(targetIn(table, null))).toBeNull()
  })

  it('has a size where the rows and columns agree on it', () => {
    const uneven = makeTable(2, 3, { gridX: [0, 100, 200, 350] })
    expect(sizeOf(targetIn(uneven, [at(0, 0), at(0, 1)]), 'cols')).toBe(100)
    expect(sizeOf(targetIn(uneven, null), 'cols')).toBeNull()
    expect(sizesOf(targetIn(uneven, [at(1, 2)]), 0.5)).toEqual({
      row: 80 * 9525,
      col: 300 * 9525,
      w: 600 * 9525,
      h: 160 * 9525,
    })
  })
})

describe('an arrow out of several cells', () => {
  const table = makeTable(4, 4)
  const go = (from: CellCoord, to: CellCoord, dir: Parameters<typeof cellBeside>[1], tbl = table) =>
    names([cellBeside(targetIn(tbl, makeTableCellSelection(tbl, from, to).cells), dir)])

  it.each([
    ['two cells', at(1, 1), at(1, 2), '1,3', '1,1', '0,1', '2,1'],
    ['a block', at(1, 1), at(2, 2), '1,3', '1,1', '0,1', '3,1'],
    ['a row', at(1, 0), at(1, 3), '2,0', '1,0', '0,0', '2,0'],
    ['a column', at(0, 1), at(3, 1), '0,2', '0,1', '0,1', '3,1'],
    ['all of them', at(0, 0), at(3, 3), '3,3', '0,0', '0,0', '3,3'],
  ] as const)('goes beside %s', (_name, from, to, right, left, up, down) => {
    expect(go(from, to, 'right')).toBe(right)
    expect(go(from, to, 'left')).toBe(left)
    expect(go(from, to, 'up')).toBe(up)
    expect(go(from, to, 'down')).toBe(down)
  })

  it('goes by what is seen in a table from right to left', () => {
    const mirrored = makeTable(4, 4, { rtl: true })
    expect(go(at(1, 1), at(1, 2), 'left', mirrored)).toBe('1,3')
    expect(go(at(1, 1), at(1, 2), 'right', mirrored)).toBe('1,1')
  })
})

describe('commands', () => {
  const table = makeTable(4, 4)

  it.each([
    ['above', { kind: 'insert-row', index: 1, before: true, count: 2 }, '1,0 1,1'],
    ['below', { kind: 'insert-row', index: 2, before: false, count: 2 }, '3,0 3,1'],
    ['left', { kind: 'insert-col', index: 0, before: true, count: 1 }, '0,0 1,0'],
    ['right', { kind: 'insert-col', index: 0, before: false, count: 1 }, '0,1 1,1'],
  ] as const)('puts as many in %s as are picked and picks those', async (side, op, firstTwo) => {
    const { ctx, ops, pickedAfter } = makeCtx(table, {
      from: at(1, 0),
      to: at(2, 0),
      after: makeTable(6, 5),
    })
    await insertLines(get(ctx), side)
    expect(ops()).toEqual([{ op: 'tableStructure', ...op }])
    expect(pickedAfter()!.startsWith(firstTwo)).toBe(true)
    expect(ctx.applySlide).toHaveBeenCalledOnce()
  })

  it('turns left and right around where the columns run from right to left', async () => {
    const { ctx, ops } = makeCtx(makeTable(2, 2, { rtl: true }), { from: at(0, 1) })
    await insertLines(get(ctx), 'left')
    expect(ops()).toEqual([
      { op: 'tableStructure', kind: 'insert-col', index: 1, before: false, count: 1 },
    ])
  })

  it('saves the text being typed before the table changes around it', async () => {
    const { ctx, ops } = makeCtx(table, { typing: at(1, 1) })
    await insertLines(get(ctx), 'below')
    expect(typed.log).toEqual(['saved'])
    expect(ops()).toMatchObject([{ index: 1, count: 1 }])
    expect(ctx.setEditingCell).toHaveBeenCalledWith(null)
  })

  it('goes on typing where the caret was after a command that only changes the look', async () => {
    typed.caret = 3
    const { ctx } = makeCtx(table, { typing: at(1, 1) })
    await setTableStyle(get(ctx), { bandRow: false })
    expect(ctx.setEditingCell).toHaveBeenCalledWith(
      expect.objectContaining({ sourceId: 'tbl', row: 1, col: 1 }),
    )
    expect(typed.log).toEqual(['saved', 'caret 3'])
  })

  it('takes the rows picked out, and with all of them the table', async () => {
    const some = makeCtx(table, { from: at(2, 0), to: at(3, 1), after: makeTable(2, 4) })
    await deleteLines(get(some.ctx), 'rows')
    expect(some.ops()).toEqual([{ op: 'tableStructure', kind: 'delete-row', index: 2, count: 2 }])
    expect(some.pickedAfter()).toBe('1,0 1,1 1,2 1,3')
    const all = makeCtx(table, { from: at(0, 0), to: at(3, 0) })
    await deleteLines(get(all.ctx), 'rows')
    expect(all.api.editTable).not.toHaveBeenCalled()
    expect(all.api.deleteElement).toHaveBeenCalledWith({ slideIndex: 0, sourceId: 'tbl' })
    expect(all.ctx.setSelectedIds).toHaveBeenCalledWith([])
  })

  it('merges the cells picked, and leaves a single one alone', async () => {
    const one = makeCtx(table, { from: at(1, 1) })
    expect(canMerge(tableTarget(one.ctx))).toBe(false)
    await mergeCells(get(one.ctx))
    expect(one.api.editTable).not.toHaveBeenCalled()
    const some = makeCtx(table, {
      from: at(1, 1),
      to: at(2, 2),
      after: makeTable(4, 4, { merged: [{ row: 1, col: 1, gridSpan: 2, rowSpan: 2 }] }),
    })
    await mergeCells(get(some.ctx))
    expect(some.ops()).toEqual([
      { op: 'tableMerge', kind: 'merge-range', row: 1, col: 1, row2: 2, col2: 2 },
    ])
    expect(some.pickedAfter()).toBe('1,1')
  })

  it('splits each cell picked and picks all the pieces', async () => {
    const { ctx, ops, pickedAfter } = makeCtx(table, {
      from: at(1, 1),
      to: at(1, 2),
      after: makeTable(4, 6),
    })
    await splitCells(get(ctx), 2, 1)
    expect(ops()).toMatchObject([
      { op: 'tableMerge', kind: 'split', cols: 2, rows: 1, cells: [at(1, 1), at(1, 2)] },
    ])
    expect(pickedAfter()).toBe('1,1 1,2 1,3 1,4')
  })

  it('says so when the deck does not take a command, and leaves what is picked', async () => {
    const { ctx, api } = makeCtx(table, { from: at(1, 1), to: at(1, 2) })
    api.editTable.mockResolvedValueOnce(null as never)
    await mergeCells(get(ctx))
    expect(ctx.setStatus).toHaveBeenCalledWith(t('appStatusMergeFailed'))
    expect(ctx.applySlide).not.toHaveBeenCalled()
    expect(ctx.setTableSelection).not.toHaveBeenCalled()
  })

  it('sizes and evens out the rows and columns picked', async () => {
    const uneven = makeTable(2, 3, { gridX: [0, 100, 150, 350] })
    const wide = makeCtx(uneven, { from: at(0, 1), to: at(0, 2) })
    await setLineSize(get(wide.ctx), 'cols', 720000, true)
    expect(wide.ops()).toEqual([
      { op: 'setTableColWidth', col: 1, wEmu: 720000 },
      { op: 'setTableColWidth', col: 2, wEmu: 720000 },
    ])
    const even = makeCtx(uneven, { from: at(0, 1), to: at(0, 2) })
    await distributeLines(get(even.ctx), 'cols')
    expect(even.ops()).toEqual([
      { op: 'setTableColWidth', col: 1, wEmu: 125 * 9525 },
      { op: 'setTableColWidth', col: 2, wEmu: 125 * 9525 },
    ])
    // a single cell stands for the whole table here
    const all = makeCtx(uneven, { from: at(0, 1) })
    await distributeLines(get(all.ctx), 'cols')
    expect(all.ops()).toHaveLength(3)
  })

  it('formats the cells picked, and a style always the whole table', async () => {
    const cells = makeCtx(table, { from: at(1, 1), to: at(1, 2) })
    await formatCells(get(cells.ctx), { shadingColor: '#FF0000' })
    expect(cells.ops()).toEqual([
      { op: 'setTableStyle', shadingColor: '#FF0000', cells: [at(1, 1), at(1, 2)] },
    ])
    const style = makeCtx(table, { from: at(1, 1), to: at(1, 2) })
    await setTableStyle(get(style.ctx), { firstRow: true })
    expect(style.ops()).toEqual([{ op: 'setTableStyle', firstRow: true }])
    expect(style.ctx.setTableSelection).toHaveBeenCalledWith(
      expect.objectContaining({ cells: [at(1, 1), at(1, 2)] }),
    )
  })

  it('picks whole rows and columns, or the table', async () => {
    const { ctx, pickedAfter } = makeCtx(table, { typing: at(2, 1) })
    await selectLines(get(ctx), 'rows')
    expect(pickedAfter()).toBe('2,0 2,1 2,2 2,3')
    await selectLines(get(ctx), 'table')
    expect(pickedAfter()).toBeNull()
  })

  it('moves the line between two columns and leaves the table as wide as it was', async () => {
    const inner = makeCtx(table)
    await moveColumnEdge(get(inner.ctx), 'tbl', 1, 130)
    expect(inner.ops()).toEqual([
      { op: 'setTableColWidth', col: 1, wEmu: 130 * 9525 },
      { op: 'setTableColWidth', col: 2, wEmu: 70 * 9525 },
    ])
    const outer = makeCtx(table)
    await moveColumnEdge(get(outer.ctx), 'tbl', 3, 130)
    expect(outer.ops()).toEqual([{ op: 'setTableColWidth', col: 3, wEmu: 130 * 9525 }])
  })

  it('sizes the table, its text too with the proportion locked', async () => {
    const { ctx, api } = makeCtx(table)
    await setTableSize(get(ctx), 'w', 800 * 9525, false)
    expect(api.editTransform).toHaveBeenLastCalledWith(
      expect.objectContaining({ wPx: 800, hPx: 160 }),
    )
    await setTableSize(get(ctx), 'w', 800 * 9525, true)
    expect(api.editTransform).toHaveBeenLastCalledWith(
      expect.objectContaining({ wPx: 800, hPx: 320, scaleText: true }),
    )
    await fitColumn(get(ctx), 'tbl', 2)
    expect(api.fitTableColumn).toHaveBeenCalledWith({ slideIndex: 0, sourceId: 'tbl', col: 2 })
  })
})

describe('keys on the cells picked', () => {
  const table = makeTable(4, 4)
  const press = (ctx: ActionCtx, key: string, init: KeyboardEventInit = {}) =>
    handleGlobalKeydown(ctx, new KeyboardEvent('keydown', { key, cancelable: true, ...init }))

  it('Backspace takes whole rows out, and of cells only the text', () => {
    const clear = vi.spyOn(tableActions, 'clearSelectedTableCells').mockResolvedValue()
    const row = makeCtx(table, { from: at(1, 0), to: at(1, 3) }).ctx
    press(row, 'Backspace')
    expect(row.table.remove).toHaveBeenCalledWith('rows')
    expect(clear).not.toHaveBeenCalled()
    press(row, 'Delete')
    const cells = makeCtx(table, { from: at(1, 0), to: at(1, 2) }).ctx
    press(cells, 'Backspace')
    expect(cells.table.remove).not.toHaveBeenCalled()
    expect(clear).toHaveBeenCalledTimes(2)
    clear.mockRestore()
  })

  it('Tab goes into the first of several, and on from a single one', () => {
    const several = makeCtx(table, { from: at(2, 2), to: at(1, 1) }).ctx
    press(several, 'Tab')
    expect(several.setEditingCell).toHaveBeenCalledWith(
      expect.objectContaining({ row: 1, col: 1, selectAll: true }),
    )
    const one = makeCtx(table, { from: at(1, 3) }).ctx
    press(one, 'Tab')
    expect(one.setEditingCell).toHaveBeenCalledWith(expect.objectContaining({ row: 2, col: 0 }))
  })

  it('an arrow goes beside them, and with Shift takes more of them', () => {
    const { ctx } = makeCtx(table, { from: at(1, 0), to: at(1, 3) })
    press(ctx, 'ArrowRight')
    expect(ctx.setEditingCell).toHaveBeenCalledWith(
      expect.objectContaining({ row: 2, col: 0, selectAll: true }),
    )
    const more = makeCtx(table, { from: at(1, 0), to: at(1, 3) })
    press(more.ctx, 'ArrowDown', { shiftKey: true })
    expect(more.pickedAfter()!.split(' ')).toHaveLength(8)
  })

  it.each(['Escape', 'F2'])('%s picks the table as a whole', (key) => {
    const { ctx } = makeCtx(table, { from: at(1, 0), to: at(1, 1) })
    press(ctx, key)
    expect(ctx.setTableSelection).toHaveBeenCalledWith(null)
    expect(ctx.setEditingCell).not.toHaveBeenCalled()
    expect(ctx.setSelectedIds).not.toHaveBeenCalled()
  })
})

describe('the pen and the eraser', () => {
  const PX = 9525
  const pen = { borderWidthPt: 1, borderDash: 'solid' }
  const point = (table: TableRenderNode, x: number, y: number) => ({
    x: table.box.x + x,
    y: table.box.y + y,
  })
  const drawing = (table: TableRenderNode) => {
    const all = makeCtx(table)
    const more = { zoom: 1, openContextTab: vi.fn() }
    Object.assign(all.ctx, more)
    const drawTable = vi.fn(async () => ({ slide: { nodes: [] }, sourceId: 'new' }))
    Object.assign(all.api, { drawTable })
    return { ...all, ...more, drawTable }
  }

  it('asks for the line in EMU, with the rows as they are drawn', async () => {
    const table = makeTable(2, 2)
    const { ctx, ops } = drawing(table)
    await drawInTable(get(ctx), 'pen', point(table, 30, 3), point(table, 32, 36), pen)
    expect(ops()).toEqual([
      {
        op: 'drawTableLine',
        tool: 'pen',
        axis: 'cols',
        at: 30 * PX,
        from: 3 * PX,
        to: 36 * PX,
        near: 8 * PX,
        rowHeights: [40 * PX, 40 * PX],
        ...pen,
      },
    ])
    expect(ctx.setSelectedIds).toHaveBeenCalledWith(['tbl'])
  })

  it('counts from the first column of the file in a table from right to left', async () => {
    const table = makeTable(2, 2, { rtl: true })
    const { ctx, ops } = drawing(table)
    await drawInTable(get(ctx), 'pen', point(table, 30, 3), point(table, 32, 36), pen)
    expect(ops()).toMatchObject([{ axis: 'cols', at: 170 * PX, from: 3 * PX }])
  })

  it('gives a cell its diagonal, and an empty place a table', async () => {
    const table = makeTable(2, 2)
    const { ctx, ops, drawTable, openContextTab } = drawing(table)
    await drawInTable(get(ctx), 'pen', point(table, 110, 35), point(table, 190, 5), pen)
    expect(ops()).toEqual([
      { op: 'setTableStyle', cells: [at(0, 1)], borderPreset: 'diagonalUp', ...pen },
    ])
    await drawInTable(get(ctx), 'pen', { x: 400, y: 300 }, { x: 500, y: 350 }, pen)
    expect(drawTable).toHaveBeenCalledWith({
      slideIndex: 0,
      offset: { x: 400 * PX, y: 300 * PX, cx: 100 * PX, cy: 50 * PX },
      pen,
    })
    expect(ctx.setSelectedIds).toHaveBeenLastCalledWith(['new'])
    expect(openContextTab).toHaveBeenLastCalledWith('tableDesign')
  })
})

describe('margins and names', () => {
  const cell = (l: number, tb = 4.8) => ({ text: { insets: { l, r: l, t: tb, b: tb } } })
  const cells = (...all: ReturnType<typeof cell>[]) =>
    all as unknown as Parameters<typeof cellMarginsOf>[0]

  it('tells which preset the cells have their margins by', () => {
    expect(marginPresetOf(cells(cell(9.6), cell(9.6)), 1)).toBe('normal')
    expect(marginPresetOf(cells(cell(0, 0)), 1)).toBe('none')
    expect(marginPresetOf(cells(cell(2.4, 2.4)), 0.5)).toBe('narrow')
    expect(marginPresetOf(cells(cell(9.6), cell(0, 0)), 1)).toBeNull()
    expect(cellMarginsOf(cells(cell(9.6), cell(4.8)), 1)).toMatchObject({ l: null, t: 45720 })
  })

  it('names a style in the language of the app', () => {
    const said = (key: string, vars?: Record<string, unknown>) =>
      `${key}${JSON.stringify(vars ?? '')}`
    const name = (style: string) => tableStyleLabel(said as never, style)
    expect(name('No Style, Table Grid')).toBe('ribbonTsGrid""')
    expect(name('Medium Style 2')).toBe('ribbonTsMediumN{"n":"2"}')
    expect(name('Dark Style 2 - Accent 1/Accent 2')).toContain('"n":"1/2"')
    setModuleLang('ko')
    expect(tableStyleLabel(t, 'Medium Style 2 - Accent 1')).toBe('보통 스타일 2 - 강조 1')
  })
})
