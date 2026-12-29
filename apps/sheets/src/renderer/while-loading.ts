/**
 * A large workbook can be used before all of it is in the grid, and what a
 * person does in those seconds must not take the part that is there for the
 * whole: formatting a column, copying a table or sorting it would stop at the
 * last loaded row. Whatever goes past the loaded cells waits, and is done as
 * asked, on the cells that were selected then, once the rest has come. So does
 * what takes the results of formulas while they are being calculated.
 */
import type { WorkbookOperation } from '@genoffice/xlsx-gateway/domain/workbook-dsl'
import {
  CanceledError,
  ICommandService,
  IUndoRedoService,
  IUniverInstanceService,
  RedoCommand,
  UndoCommand,
  type IRange,
} from '@univerjs/core'
import {
  getSheetCommandTarget,
  SetSelectionsOperation,
  SheetsSelectionsService,
  type ISelectionWithStyle,
} from '@univerjs/sheets'

import {
  CF_RULE_COMMAND_PATTERN,
  DV_EDIT_COMMAND_PATTERN,
  FILTER_COMMAND_PATTERN,
  MOVE_RANGE_COMMAND,
  MOVE_ROWS_COMMAND,
  OPEN_FILTER_PANEL_OPERATION,
  RANGE_SHIFT_COMMAND_PATTERN,
  SORT_COMMAND_PATTERN,
} from './app-constants'
import { calculated } from './await-recalc'
import { startFullLoad } from './full-load'
import { t } from './i18n/locale'
import { SAVE_RECALC_TIMEOUT_MS } from './save-formula-values'
import { showToast } from './toast-bus'
import { isOfCellsOnly } from './undo-journal'
import {
  journalSuppression,
  lazySheetScreenExtent,
  type LazyWorkbookState,
  type UniverRuntime,
} from './univer-state'

/** Whether the rest of the workbook is on its way into the grid by itself. */
export function isLoadingRest(state: LazyWorkbookState | null): state is LazyWorkbookState {
  return state?.live !== undefined && !state.live.ready
}

/// Ribbon commands that neither read nor change cells.
const NO_CELLS =
  /^(?:zoom-(?:in|out|reset)|toggle-|calc-mode:|comments-pane|note-(?:show|pictures)|shape|visual|insert-(?:picture|textbox|icons|equation|shape|sheet|symbol|now)|page-|print|header-footer|theme|watch|freeze|unfreeze|copy$|cut$|paste)/
/// Ribbon commands that look past the selection, or at every sheet.
const WHOLE_SHEET =
  /^(?:replace|sort|autofn|remove-duplicates|filter|flash-fill|text-to-columns|workbook-statistics|error-checking|trace-|refresh-all|pivot|insert-pivot|slicer|timeline|subtotal|consolidate|data-table|goal-seek|recommended-charts|insert-chart|create-names|merge-workbooks|format-as-table|table|scroll-to-active|spell-check|outline-(?:un)?group:auto|cf-|dv-|convert|import-csv)/

export function ribbonNeedsRest(command: string, selectionLoaded: () => boolean): boolean {
  if (NO_CELLS.test(command)) return false
  return WHOLE_SHEET.test(command) || !selectionLoaded()
}

/// These change how formulas anywhere name the sheet, or take its cells along.
const TAKES_FORMULAS = /^sheet\.command\.(?:set-worksheet-name|remove-sheet|copy-sheet)$/
/// Univer commands that take every cell of a sheet, or its rules, as read.
const TAKES_SHEET = (id: string): boolean =>
  TAKES_FORMULAS.test(id) ||
  SORT_COMMAND_PATTERN.test(id) ||
  FILTER_COMMAND_PATTERN.test(id) ||
  RANGE_SHIFT_COMMAND_PATTERN.test(id) ||
  CF_RULE_COMMAND_PATTERN.test(id) ||
  DV_EDIT_COMMAND_PATTERN.test(id) ||
  id === OPEN_FILTER_PANEL_OPERATION ||
  id === MOVE_RANGE_COMMAND ||
  id === MOVE_ROWS_COMMAND
/// Univer commands that change or read the selected cells.
const TAKES_SELECTION =
  /^sheet\.command\.(?:clear-selection|copy-(?:down|right)$|numfmt|auto-fill$|refill$|text-to-number$|remove-(?:row|col)|set-(?:style|bold|italic|underline|stroke|overline|text|background|horizontal|vertical|font|border|range-|col-auto|col-is-auto|row-is-auto)|reset-)/

export function commandNeedsRest(id: string, rangesLoaded: () => boolean): boolean {
  return TAKES_SHEET(id) || (TAKES_SELECTION.test(id) && !rangesLoaded())
}

/** The ranges a command names, or the selected ones. */
export function commandRanges(runtime: UniverRuntime, params: unknown): IRange[] {
  const { range, ranges, targetRange, sourceRange } = (params ?? {}) as {
    range?: IRange
    ranges?: IRange[]
    targetRange?: IRange
    sourceRange?: IRange
  }
  const named = [range, ...(ranges ?? []), targetRange, sourceRange].filter(
    (one): one is IRange => typeof one?.startRow === 'number',
  )
  return named.length > 0 ? named : selections(runtime).map((selection) => selection.range)
}

const selections = (runtime: UniverRuntime): readonly ISelectionWithStyle[] =>
  runtime.univer.__getInjector().get(SheetsSelectionsService).getCurrentSelections()

/** Whether the grid holds every cell the file has in these ranges of a sheet, by default the open one. */
export function rangesAreLoaded(
  runtime: UniverRuntime,
  state: LazyWorkbookState,
  ranges: readonly IRange[],
  sheetId = runtime.univerAPI.getActiveWorkbook()?.getActiveSheet()?.getSheetId(),
): boolean {
  if (sheetId === undefined || state.flags.preloadComplete) return true
  const extent = lazySheetScreenExtent(state, sheetId)
  if (!extent) return true
  const loaded = state.loadedRanges.get(sheetId)
  return ranges.every((range) => {
    // A whole row or column names its other end NaN.
    const endRow = Math.min(range.endRow || extent.rows - 1, extent.rows - 1)
    const endColumn = Math.min(range.endColumn || extent.columns - 1, extent.columns - 1)
    const startRow = range.startRow || 0
    const startColumn = range.startColumn || 0
    if (startRow > endRow || startColumn > endColumn) return true
    return (
      loaded !== undefined &&
      startRow >= loaded.startRow &&
      endRow <= loaded.endRow &&
      startColumn >= loaded.startColumn &&
      endColumn <= loaded.endColumn
    )
  })
}

/// Univer commands that take what cells show, not only the formulas in them.
const TAKES_RESULTS = /^(?:univer|sheet)\.command\.(?:copy|cut)$/

export function commandTakesResults(id: string): boolean {
  return (
    TAKES_RESULTS.test(id) ||
    SORT_COMMAND_PATTERN.test(id) ||
    FILTER_COMMAND_PATTERN.test(id) ||
    id === OPEN_FILTER_PANEL_OPERATION
  )
}

/// The same among the ribbon's commands and the operations it builds.
const RIBBON_TAKES_RESULTS =
  /^(?:copy$|cut$|paste-special|sort|filter|remove-duplicates|flash-fill|text-to-columns|workbook-statistics|error-checking|pivot|insert-pivot|refresh-all|slicer|timeline|subtotal|consolidate|recommended-charts|merge-workbooks)/
const OPS_TAKE_RESULTS = new Set<WorkbookOperation['op']>([
  'copy_range',
  'move_range',
  'convert_to_values',
  'sort_range',
  'set_filter_criteria',
  'add_pivot',
  'refresh_pivot',
])

export function ribbonTakesResults(command: string): boolean {
  return RIBBON_TAKES_RESULTS.test(command)
}

export function opsTakeResults(ops: readonly WorkbookOperation[]): boolean {
  return ops.some(({ op }) => OPS_TAKE_RESULTS.has(op))
}

export interface LoadContext {
  readonly runtime: UniverRuntime
  readonly lazyWorkbookRef: { readonly current: LazyWorkbookState | null }
  readonly setMessage: (message: string) => void
}

/// A wait that is over by then passes without a word.
const UNNOTICED_MS = 400

function announce({ setMessage }: LoadContext, notice: string): void {
  setMessage(notice)
  showToast(notice, 'info')
}

const waiting = new Set<Promise<unknown>>()

/** Told when something begins to wait, and when nothing does any more. */
export const waitingEdits: { any: boolean; onChange: (() => void) | null } = {
  any: false,
  onChange: null,
}

function noteWaiting(): void {
  if (waitingEdits.any === waiting.size > 0) return
  waitingEdits.any = waiting.size > 0
  waitingEdits.onChange?.()
}

/**
 * Settles when nothing that was asked for waits any more, so that a save takes
 * it along; after `patience` milliseconds the save goes without it.
 */
export async function whatWaits(patience = SAVE_RECALC_TIMEOUT_MS): Promise<void> {
  const allDone = async (): Promise<void> => {
    while (waiting.size > 0) await Promise.allSettled(waiting)
  }
  let timer: ReturnType<typeof setTimeout> | undefined
  const enough = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, patience)
  })
  await Promise.race([allDone(), enough])
  clearTimeout(timer)
}

/** Runs `action` when `ready` says so, on the sheet and the cells selected now; undefined: it did not. */
function inPlace<Result>(
  context: LoadContext,
  ready: Promise<boolean>,
  action: () => Result | Promise<Result>,
): Promise<Result | undefined> {
  const done = runInPlace(context, ready, action)
  const forget = (): void => {
    waiting.delete(done)
    noteWaiting()
  }
  waiting.add(done)
  noteWaiting()
  done.then(forget, forget)
  return done
}

async function runInPlace<Result>(
  context: LoadContext,
  ready: Promise<boolean>,
  action: () => Result | Promise<Result>,
): Promise<Result | undefined> {
  const { runtime, lazyWorkbookRef } = context
  const injector = runtime.univer.__getInjector()
  const state = lazyWorkbookRef.current
  const target = getSheetCommandTarget(injector.get(IUniverInstanceService))
  const chosen = selections(runtime).map((selection) => ({ ...selection }))
  const isReady = await ready
  if (lazyWorkbookRef.current !== state) {
    // A save that went without it opened the workbook again: say so.
    const path = lazyWorkbookRef.current?.file.path
    if (path && path === state?.file.path) announce(context, t('appChangeWhileSavingLost'))
    return undefined
  }
  if (!isReady) return undefined
  if (target && chosen.length > 0) {
    const { unitId, subUnitId } = target
    const workbook = runtime.univerAPI.getActiveWorkbook()
    const worksheet = workbook?.getSheetBySheetId(subUnitId)
    if (!worksheet) return undefined
    if (workbook?.getActiveSheet()?.getSheetId() !== subUnitId) workbook?.setActiveSheet(worksheet)
    injector.get(ICommandService).syncExecuteCommand(SetSelectionsOperation.id, {
      unitId,
      subUnitId,
      selections: chosen,
    })
  }
  return action()
}

/** Runs `action` once the workbook is loaded; undefined: it was closed, or could not be loaded. */
export function afterLoading<Result>(
  context: LoadContext,
  action: () => Result | Promise<Result>,
): Promise<Result | undefined> {
  const { runtime, lazyWorkbookRef, setMessage } = context
  const state = lazyWorkbookRef.current
  announce(context, t('appWaitsForLoad'))
  const loaded = startFullLoad(runtime, lazyWorkbookRef, setMessage).then(
    () => state?.flags.preloadComplete === true,
    () => false,
  )
  return inPlace(context, loaded, action)
}

/**
 * An undo waits as well. After a save the steps of before are there at once, and
 * rows would move, or formulas return, under the part that is still to come. A
 * cell typed since is taken back right away.
 */
export function installUndoWait(
  context: LoadContext,
  isCellEditing: () => boolean,
): { dispose(): void } {
  const { runtime, lazyWorkbookRef } = context
  const injector = runtime.univer.__getInjector()
  const commands = injector.get(ICommandService)
  const steps = injector.get(IUndoRedoService)
  // Univer's own event of the facade leaves out undo and redo.
  return commands.beforeCommandExecuted(({ id, params }) => {
    if (id !== UndoCommand.id && id !== RedoCommand.id) return
    if (journalSuppression.active || isCellEditing()) return
    if (!isLoadingRest(lazyWorkbookRef.current)) return
    const step = id === UndoCommand.id ? steps.pitchTopUndoElement() : steps.pitchTopRedoElement()
    if (!step || isOfCellsOnly(step)) return
    void afterLoading(context, () => commands.executeCommand(id, params))
    throw new CanceledError()
  })
}

/** Runs `action` once every formula has its result; undefined: the workbook was closed. */
export function afterCalculating<Result>(
  context: LoadContext,
  action: () => Result | Promise<Result>,
): Promise<Result | undefined> {
  const { runtime, lazyWorkbookRef } = context
  const notice = setTimeout(() => announce(context, t('appWaitsForResults')), UNNOTICED_MS)
  const ready = calculated(runtime, lazyWorkbookRef.current?.live)
  return inPlace(
    context,
    ready.finally(() => clearTimeout(notice)),
    action,
  )
}
