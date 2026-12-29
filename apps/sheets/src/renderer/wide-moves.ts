/**
 * Moving cells in a workbook whose formulas the app keeps (live-formulas.ts):
 * dragging them, cut and paste, Insert Cells and Delete Cells.
 *
 * Univer goes over the cells one by one, and the only formulas it knows to
 * follow are those of its engine. Here a move is one change of any size
 * (wide-edits.ts), and every formula reads afterwards what Excel would make of
 * it (moved-cells.ts). Merges, conditional formats and the like are still up to
 * Univer's plugins.
 */
import {
  IUniverInstanceService,
  Rectangle,
  type ICellData,
  type ICommand,
  type IMutationInfo,
  type IRange,
  type IStyleData,
  type Nullable,
  type Workbook,
  type Worksheet,
} from '@univerjs/core'
import {
  AddWorksheetMergeMutation,
  alignToMergedCellsBorders,
  DeleteRangeMoveLeftCommand,
  DeleteRangeMoveUpCommand,
  followSelectionOperation,
  getPrimaryForRange,
  getSheetCommandTarget,
  InsertRangeMoveDownCommand,
  InsertRangeMoveRightCommand,
  MoveRangeCommand,
  SetSelectionsOperation,
  SheetInterceptorService,
  SheetsSelectionsService,
  type IAddWorksheetMergeMutationParams,
  type IMoveRangeCommandParams,
} from '@univerjs/sheets'
import { MAX_GRID_COLUMNS, MAX_GRID_ROWS } from '@genoffice/xlsx-gateway/shared/grid-bounds'

import type { Rows } from './cell-restyle'
import type { CellSpan } from './formula-runs'
import { growGridTo } from './grid-growth'
import { shifted, type CellMove } from './moved-cells'
import { journalSuppression, type LazyWorkbookState, type UniverRuntime } from './univer-state'
import { cellsIn, replaceCommand, type MoveChange, type WideEdits } from './wide-edits'

export interface WideMovesContext {
  readonly runtime: UniverRuntime
  readonly lazyWorkbookRef: { readonly current: LazyWorkbookState | null }
  readonly edits: WideEdits
  /** The cells belong to an array formula, or one would read other cells. */
  readonly onArrayFormula: () => void
}

interface SheetPlace {
  readonly unitId: string
  readonly sheetId: string
  readonly sheet: Worksheet
}

type Change = Omit<MoveChange, 'kind'>

/** The last line of a range that has a cell; -1: none has. */
function lastFilled(sheet: Worksheet, range: CellSpan, axis: 'row' | 'column'): number {
  const matrix = sheet.getCellMatrix()
  const rows = matrix.getMatrix() as Rows
  let last = -1
  for (let row = Math.min(range.endRow, matrix.getLength() - 1); row >= range.startRow; row -= 1) {
    for (const key in rows[row]) {
      const column = Number(key)
      if (column < range.startColumn || column > range.endColumn || !rows[row]![column]) continue
      if (axis === 'row') return row
      last = Math.max(last, column)
    }
  }
  return last
}

/** A range of whole columns or rows goes on to the end of the sheet. */
function toTheEnd(range: IRange, sheet: Worksheet): CellSpan {
  const rows = Number.isNaN(range.startRow) || range.startRow === 0
  const columns = Number.isNaN(range.startColumn) || range.startColumn === 0
  return {
    startRow: range.startRow || 0,
    endRow: rows && !(range.endRow < sheet.getRowCount() - 1) ? MAX_GRID_ROWS - 1 : range.endRow,
    startColumn: range.startColumn || 0,
    endColumn:
      columns && !(range.endColumn < sheet.getColumnCount() - 1)
        ? MAX_GRID_COLUMNS - 1
        : range.endColumn,
  }
}

const span = ({ startRow, endRow, startColumn, endColumn }: CellSpan): CellSpan => ({
  startRow,
  endRow,
  startColumn,
  endColumn,
})

const inGrid = (sheet: Worksheet, area: CellSpan): CellSpan => ({
  ...span(area),
  endRow: Math.min(area.endRow, sheet.getRowCount() - 1),
  endColumn: Math.min(area.endColumn, sheet.getColumnCount() - 1),
})

/** A merge both in the cells that moved and where they went comes back once, not twice. */
function mergedOnce(steps: readonly IMutationInfo[]): IMutationInfo[] {
  const seen = new Set<string>()
  return steps.map((step) => {
    if (step.id !== AddWorksheetMergeMutation.id) return step
    const params = step.params as IAddWorksheetMergeMutationParams
    const ranges = params.ranges.filter((range) => {
      const at = Object.values(span(range)).join()
      const key = `${params.subUnitId}:${at}`
      return !seen.has(key) && seen.add(key)
    })
    return { ...step, params: { ...params, ranges } }
  })
}

export function installWideMoves(ctx: WideMovesContext): { dispose(): void } {
  const { runtime, lazyWorkbookRef, edits } = ctx
  const injector = runtime.univer.__getInjector()
  const instances = injector.get(IUniverInstanceService)
  const interceptors = injector.get(SheetInterceptorService)

  const liveOf = (unitId: string) => {
    const state = lazyWorkbookRef.current
    if (!state?.live?.ready || journalSuppression.active) return null
    return unitId === `file-${state.file.sha256}` ? state.live : null
  }

  const make = (
    from: SheetPlace,
    to: SheetPlace,
    change: Change,
    command: { readonly id: string; readonly params: object },
    selection: { readonly redo: IMutationInfo; readonly undo: IMutationInfo | null },
  ): boolean => {
    const live = liveOf(from.unitId)
    if (!live) return false
    const { move } = change
    if (live.movesArrayFormula(move, from.sheetId, to.sheetId)) {
      ctx.onArrayFormula()
      return false
    }
    return live.asOneStep(() => {
      // Univer's engine follows a move by rules of its own.
      live.takeOverAll()
      const before = interceptors.onCommandExecute(command)
      const after = interceptors.afterCommandExecute(command)
      return edits.move(from, change, {
        first: {
          redos: before.preRedos ?? [],
          undos: [
            ...mergedOnce(before.undos),
            ...after.undos,
            ...(selection.undo ? [selection.undo] : []),
          ],
        },
        then: {
          redos: [...before.redos, selection.redo, ...after.redos],
          undos: before.preUndos ?? [],
        },
      })
    })
  }

  const placeOf = (unitId: string, sheetId: string): SheetPlace | null => {
    const sheet = instances.getUnit<Workbook>(unitId)?.getSheetBySheetId(sheetId)
    return sheet ? { unitId, sheetId, sheet } : null
  }

  // ------------------------------------------------------- dragged or cut cells

  const cut = (params: IMoveRangeCommandParams | undefined): boolean | undefined => {
    const target = getSheetCommandTarget(instances)
    if (!params || !target) return undefined
    const unitId = params.toUnitId ?? params.fromUnitId ?? target.unitId
    const fromId = params.fromSubUnitId ?? target.subUnitId
    const toId = params.toSubUnitId ?? fromId
    if (params.fromUnitId && params.toUnitId && params.fromUnitId !== params.toUnitId) {
      return undefined
    }
    const [from, to] = [placeOf(unitId, fromId), placeOf(unitId, toId)]
    if (!from || !to || !liveOf(unitId)) return undefined
    const { fromRange, toRange } = params
    const range = toTheEnd(fromRange, from.sheet)
    const [down, right] = [
      (toRange.startRow || 0) - range.startRow,
      (toRange.startColumn || 0) - range.startColumn,
    ]
    if (fromId === toId && down === 0 && right === 0) return true
    // Univer says itself that merged cells are in the way.
    const aligned = alignToMergedCellsBorders(toRange, to.sheet, false)
    if (!Rectangle.equals(toRange, aligned)) return undefined
    const rows = lastFilled(from.sheet, range, 'row')
    const cells =
      rows < 0
        ? null
        : { ...range, endRow: rows, endColumn: lastFilled(from.sheet, range, 'column') }
    const arrives = cells && shifted(cells, down, right)
    if (arrives) {
      const { endRow, endColumn } = arrives
      if (!growGridTo(runtime, toId, endRow + 1, endColumn + 1)) return false
    }
    const [left, taken] = [inGrid(from.sheet, range), inGrid(to.sheet, shifted(range, down, right))]
    const move: CellMove = {
      kind: 'cut',
      range,
      down,
      right,
      fromSheet: from.sheet.getName(),
      toSheet: to.sheet.getName(),
    }
    const across = fromId !== toId
    const areas = across ? [left] : [taken, ...Rectangle.subtract(left, taken).map(span)]
    const change: Change = {
      ...{ move, toSheetId: toId, cells, areas },
      toAreas: across ? [taken] : [],
      formats: [],
    }
    const select = (place: SheetPlace, at: IRange): IMutationInfo => ({
      id: SetSelectionsOperation.id,
      params: {
        unitId,
        subUnitId: place.sheetId,
        selections: [{ range: at, primary: getPrimaryForRange(at, place.sheet), style: null }],
      },
    })
    return make(
      from,
      to,
      change,
      { id: MoveRangeCommand.id, params },
      {
        redo: select(to, toRange),
        undo: select(from, fromRange),
      },
    )
  }

  // -------------------------------------------------- inserted or deleted cells

  const push = (
    id: string,
    kind: 'insert' | 'delete',
    axis: 'row' | 'column',
    params: { range?: IRange } | undefined,
  ): boolean | undefined => {
    const target = getSheetCommandTarget(instances)
    if (!target || !liveOf(target.unitId)) return undefined
    const selections = injector.get(SheetsSelectionsService)
    // Univer says itself that selections lie on top of each other.
    if (kind === 'insert' && !params?.range && selections.isOverlapping()) return undefined
    const range = params?.range ?? selections.getCurrentLastSelection()?.range
    if (!range) return undefined
    const { unitId, subUnitId: sheetId, worksheet: sheet, workbook } = target
    const place = { unitId, sheetId, sheet }
    const given = toTheEnd(range, sheet)
    const size =
      axis === 'row' ? given.endRow - given.startRow + 1 : given.endColumn - given.startColumn + 1
    const far = kind === 'insert' ? size : -size
    const beyond =
      axis === 'row'
        ? { ...given, startRow: kind === 'insert' ? given.startRow : given.endRow + 1 }
        : { ...given, startColumn: kind === 'insert' ? given.startColumn : given.endColumn + 1 }
    const rest =
      axis === 'row'
        ? { ...beyond, endRow: MAX_GRID_ROWS - 1 }
        : { ...beyond, endColumn: MAX_GRID_COLUMNS - 1 }
    const last = lastFilled(sheet, rest, axis)
    const cells =
      last < 0 ? null : { ...rest, ...(axis === 'row' ? { endRow: last } : { endColumn: last }) }
    const [down, right] = axis === 'row' ? [far, 0] : [0, far]
    if (cells && kind === 'insert') {
      const { endRow, endColumn } = shifted(cells, down, right)
      const [rows, columns] = axis === 'row' ? [endRow + 1, 0] : [0, endColumn + 1]
      if (!growGridTo(runtime, sheetId, rows, columns)) return false
    }
    // From the first inserted or deleted cell to the last that changes.
    const end = axis === 'row' ? given.endRow : given.endColumn
    const until = Math.max(end, last < 0 ? 0 : last + Math.max(far, 0))
    const area = inGrid(sheet, {
      ...given,
      ...(axis === 'row' ? { endRow: until } : { endColumn: until }),
    })
    const name = sheet.getName()
    const move: CellMove = {
      ...{ kind, range: given, down, right },
      ...{ fromSheet: name, toSheet: name },
    }
    const change: Change = {
      ...{ move, toSheetId: sheetId, cells, areas: [area], toAreas: [] },
      formats: kind === 'insert' ? formatsBeside(place, given, axis) : [],
    }
    return make(
      place,
      place,
      change,
      { id, params: { range } },
      {
        redo: followSelectionOperation(range, workbook, sheet),
        undo: null,
      },
    )
  }

  /** Inserted cells look like the ones above them, or to the left. */
  const formatsBeside = (
    { unitId, sheet }: SheetPlace,
    range: CellSpan,
    axis: 'row' | 'column',
  ): MoveChange['formats'] => {
    const styles = instances.getUnit<Workbook>(unitId)?.getStyles()
    const looks: (CellSpan & { style: IStyleData })[] = []
    const add = (cell: Nullable<ICellData>, at: Partial<CellSpan>): void => {
      const style = cell && styles?.getStyleByCell(cell)
      if (style) looks.push({ ...span(range), ...at, style })
    }
    if (cellsIn(range) > sheet.getRowCount() * sheet.getColumnCount()) return looks
    if (axis === 'row') {
      for (let column = range.startColumn; column <= range.endColumn; column += 1) {
        const above = range.startRow > 0 ? sheet.getCellRaw(range.startRow - 1, column) : null
        add(above, { startColumn: column, endColumn: column })
      }
      return looks
    }
    for (let row = range.startRow; row <= range.endRow; row += 1) {
      const before = range.startColumn > 0 ? sheet.getCellRaw(row, range.startColumn - 1) : null
      add(before, { startRow: row, endRow: row })
    }
    return looks
  }

  type Shift = ICommand<{ range?: IRange }>
  const restore = [
    replaceCommand(MoveRangeCommand as ICommand<IMoveRangeCommandParams>, cut),
    ...(
      [
        [InsertRangeMoveDownCommand, 'insert', 'row'],
        [InsertRangeMoveRightCommand, 'insert', 'column'],
        [DeleteRangeMoveUpCommand, 'delete', 'row'],
        [DeleteRangeMoveLeftCommand, 'delete', 'column'],
      ] as const
    ).map(([command, kind, axis]) =>
      replaceCommand(command as Shift, (params) => push(command.id, kind, axis, params)),
    ),
  ]
  return {
    dispose() {
      for (const undo of restore) undo()
    },
  }
}
