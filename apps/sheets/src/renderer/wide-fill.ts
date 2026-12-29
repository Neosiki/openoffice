/**
 * Filling a great many cells: Ctrl+D, Ctrl+R, the fill handle and its menu.
 *
 * Univer reads every cell to fill, makes objects for all of them and for the
 * undo. Over `WIDE_CELLS` a fill is the filled cells copied over the target as
 * one change (cell-tiles.ts); where they go on as a series, Univer's own rules
 * work out the values.
 */
import {
  Direction,
  ICommandService,
  IUndoRedoService,
  IUniverInstanceService,
  sequenceExecute,
  type ICellData,
  type IRange,
  type Nullable,
  type Workbook,
} from '@univerjs/core'
import {
  AUTO_FILL_APPLY_TYPE,
  AutoFillController,
  IAutoFillService,
  type IAutoFillLocation,
  type ISheetAutoFillHook,
} from '@univerjs/sheets'

import { createCellTiler, type Value } from './cell-tiles'
import { plainCellValue } from './edit-journal'
import type { LazyWorkbookState, UniverRuntime } from './univer-state'
import { cellsIn, WIDE_CELLS, type WideEdits } from './wide-edits'

/** The copied cells of one line, by the kind of what they hold. */
type CopiedLine = Readonly<Record<string, readonly unknown[]>>

/// Univer keeps these to itself.
interface FillServiceInternals {
  direction: Direction
  autoFillLocation: IAutoFillLocation | null
  applyType: AUTO_FILL_APPLY_TYPE
  getActiveHooks(): ISheetAutoFillHook[]
  setShowMenu(show: boolean): void
  triggerAutoFill(
    unitId: string,
    subUnitId: string,
    source: IRange,
    selection: IRange,
    applyType?: AUTO_FILL_APPLY_TYPE,
  ): Promise<boolean>
  fillData(applyType: AUTO_FILL_APPLY_TYPE): boolean
}
interface FillControllerInternals {
  _getCopyData(location: IAutoFillLocation, direction: Direction): CopiedLine[]
  _getApplyData(
    copied: CopiedLine,
    sourceLength: number,
    targetLength: number,
    direction: Direction,
    applyType: AUTO_FILL_APPLY_TYPE,
    hasStyle: boolean,
    location: IAutoFillLocation,
  ): Nullable<ICellData>[]
  _shouldDisableSeries(copied: CopiedLine[]): boolean
  _getPreferredApplyType(copied: CopiedLine[]): AUTO_FILL_APPLY_TYPE
}

const { COPY, SERIES, ONLY_FORMAT, NO_FORMAT } = AUTO_FILL_APPLY_TYPE

export function installWideFill(ctx: {
  readonly runtime: UniverRuntime
  readonly lazyWorkbookRef: { readonly current: LazyWorkbookState | null }
  readonly edits: WideEdits
}): { dispose(): void } {
  const injector = ctx.runtime.univer.__getInjector()
  const service = injector.get(IAutoFillService) as unknown as FillServiceInternals
  const controller = injector.get(AutoFillController) as unknown as FillControllerInternals
  const tiler = createCellTiler(ctx)

  /** Which way the selection goes on from the source, and the part of it to fill. */
  const planOf = (
    source: IRange,
    selection: IRange,
  ): { direction: Direction; fill: IRange } | null => {
    const { startRow, endRow, startColumn, endColumn } = selection
    const rows = startRow === source.startRow && endRow === source.endRow
    const columns = startColumn === source.startColumn && endColumn === source.endColumn
    if (columns && startRow < source.startRow && endRow === source.endRow) {
      return { direction: Direction.UP, fill: { ...selection, endRow: source.startRow - 1 } }
    }
    if (columns && endRow > source.endRow && startRow === source.startRow) {
      return { direction: Direction.DOWN, fill: { ...selection, startRow: source.endRow + 1 } }
    }
    if (rows && startColumn < source.startColumn && endColumn === source.endColumn) {
      return {
        direction: Direction.LEFT,
        fill: { ...selection, endColumn: source.startColumn - 1 },
      }
    }
    if (rows && endColumn > source.endColumn && startColumn === source.startColumn) {
      return {
        direction: Direction.RIGHT,
        fill: { ...selection, startColumn: source.endColumn + 1 },
      }
    }
    return null
  }

  const linesOf = (range: IRange, isShown: (row: number) => boolean) => {
    const rows: number[] = []
    for (let row = range.startRow; row <= range.endRow; row += 1) if (isShown(row)) rows.push(row)
    const width = range.endColumn - range.startColumn + 1
    return { rows, cols: Array.from({ length: width }, (_column, at) => range.startColumn + at) }
  }

  const fill = (
    location: IAutoFillLocation,
    direction: Direction,
    applyType: AUTO_FILL_APPLY_TYPE,
  ): boolean | undefined => {
    const { source, target, unitId, subUnitId } = location
    const place = { unitId, subUnitId }
    const down = direction === Direction.DOWN || direction === Direction.UP
    const back = direction === Direction.UP || direction === Direction.LEFT
    const [from, to] = down ? [source.rows, target.rows] : [source.cols, target.cols]
    // Going back, the line before the source gets what its last line has.
    const first = back ? (from.length - (to.length % from.length)) % from.length : 0
    const lines = [...from.slice(first), ...from.slice(0, first)]
    const copied = tiler.cellsOf(
      place,
      down ? { rows: lines, cols: source.cols } : { rows: source.rows, cols: lines },
    )
    if (!copied) return undefined
    let valueAt: ((row: number, column: number) => Value) | undefined
    if (applyType === SERIES || applyType === NO_FORMAT) {
      const data = controller._getCopyData(location, direction)
      if (!controller._shouldDisableSeries(data)) {
        if (back) return undefined
        const series = data.map((line) =>
          controller
            ._getApplyData(line, from.length, to.length, direction, SERIES, true, location)
            .map((cell) => (plainCellValue(cell?.v, cell?.t) as Value) ?? null),
        )
        valueAt = (row, column) => (down ? series[column]?.[row] : series[row]?.[column])
      }
    }
    const [rows, cols] = [
      [...source.rows, ...target.rows],
      [...source.cols, ...target.cols],
    ]
    return tiler.tile({
      ...{ source: copied, place, target },
      content: applyType !== ONLY_FORMAT,
      formulas: true,
      look: applyType !== NO_FORMAT,
      validation: applyType === COPY || applyType === SERIES,
      ...(valueAt ? { valueAt } : {}),
      selection: {
        startRow: Math.min(rows[0]!, target.rows[0]!),
        endRow: Math.max(source.rows.at(-1)!, rows.at(-1)!),
        startColumn: Math.min(cols[0]!, target.cols[0]!),
        endColumn: Math.max(source.cols.at(-1)!, cols.at(-1)!),
      },
    })
  }

  let last: { location: IAutoFillLocation; step: unknown } | null = null

  const run = (
    location: IAutoFillLocation,
    applyType: AUTO_FILL_APPLY_TYPE,
  ): boolean | undefined => {
    const filled = fill(location, service.direction, applyType)
    if (!filled) return filled
    service.applyType = applyType
    last = { location, step: injector.get(IUndoRedoService).pitchTopUndoElement() }
    service.setShowMenu(true)
    return true
  }

  const originalTrigger = service.triggerAutoFill.bind(service)
  service.triggerAutoFill = async (unitId, subUnitId, source, selection, applyType) => {
    last = null
    const plan = planOf(source, selection)
    const place = { unitId, subUnitId }
    const usual = (): Promise<boolean> =>
      originalTrigger(unitId, subUnitId, source, selection, applyType)
    if (!plan || cellsIn(plan.fill) < WIDE_CELLS || !tiler.takes(place)) return usual()
    const sheet = injector
      .get(IUniverInstanceService)
      .getUnit<Workbook>(unitId)
      ?.getSheetBySheetId(subUnitId)
    if (!sheet) return usual()
    const isShown = (row: number): boolean => !sheet.getRowFiltered(row)
    const location: IAutoFillLocation = {
      ...place,
      source: linesOf(source, isShown),
      target: linesOf(plan.fill, isShown),
    }
    if (location.source.rows.length === 0 || location.target.rows.length === 0) return usual()
    service.direction = plan.direction
    service.autoFillLocation = location
    const preferred = (): AUTO_FILL_APPLY_TYPE => {
      const data = controller._getCopyData(location, plan.direction)
      const own = controller._shouldDisableSeries(data)
        ? COPY
        : controller._getPreferredApplyType(data)
      // The last hook with an opinion has the say, as in Univer.
      return service
        .getActiveHooks()
        .filter((hook) => hook.id !== 'default')
        .reduce((type, hook) => hook.onBeforeFillData?.(location, plan.direction) || type, own)
    }
    return run(location, applyType ?? preferred()) ?? usual()
  }

  /// The menu beside a fill: the same fill in another way.
  const originalFill = service.fillData.bind(service)
  service.fillData = (applyType) => {
    const undoRedo = injector.get(IUndoRedoService)
    const top = undoRedo.pitchTopUndoElement()
    if (!last || !top || last.step !== top || last.location !== service.autoFillLocation) {
      return originalFill(applyType)
    }
    const { location } = last
    if (!sequenceExecute(top.undoMutations, injector.get(ICommandService)).result) return false
    undoRedo.popUndoToRedo()
    return run(location, applyType) ?? false
  }

  return {
    dispose() {
      service.triggerAutoFill = originalTrigger
      service.fillData = originalFill
    },
  }
}
