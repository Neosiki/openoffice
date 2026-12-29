/**
 * Undo that puts the edit journal back, not only the grid.
 *
 * Univer takes the state an undo goes back to from the cells in the grid, and
 * replays it as new writes. The file is saved from the journal, and there an
 * undone edit must be no edit at all:
 *
 * - The entries of the cells go back to what they were before the command, and
 *   what Univer writes meanwhile is not recorded (`RESTORE_ENTRIES_MUTATION`).
 *   Without that a save writes every undone cell anew. In a workbook too large
 *   to keep in memory it did worse: cells the grid did not hold read as empty,
 *   and the save emptied them in the file.
 * - Entries are known by row and column. Where the command moved rows, those it
 *   replaced afterwards go back before the rows do, and the others after.
 * - A format is undone as a format (`asFormats`), and the formulas the grid
 *   shows results of (live-formulas.ts) are put back as texts
 *   (`RESTORE_FORMULAS_MUTATION`): Univer's undo knows only the results.
 * - Rows or columns that were deleted come back with what the grid held of
 *   them. The deletion itself is taken out of the journal (`restoring`), and
 *   the cells that come with the lines are not edits.
 */
import { CommandType, ICommandService, type ICellData, type Nullable } from '@univerjs/core'
import { FormulaDataModel } from '@univerjs/engine-formula'

import {
  MOVE_RANGE_MUTATION,
  MOVE_ROWS_MUTATION,
  REMOVE_NUMFMT_MUTATION,
  REORDER_RANGE_MUTATION,
  ROW_COLUMN_MUTATIONS,
  SET_NUMFMT_MUTATION,
  SET_RANGE_VALUES_MUTATION,
} from './app-constants'
import {
  recordBulkConstantFill,
  restoreJournalCells,
  type EditJournal,
  type EntriesBefore,
  type JournalEntry,
  type StructuralJournalOp,
} from './edit-journal'
import { FormulaRuns, runTextAt, spanOf, type CellSpan } from './formula-runs'
import type { PlacedRun } from './formula-reach'
import type { FormulaSnapshot, LiveFormulas } from './live-formulas'
import { cellsInGrid } from './shared-formula-journal'
import { isLookOnly } from './text-keeps-kind'
import {
  fileFormulaText,
  installJournalSuppressionUndoFilter,
  lazySheetScreenExtent,
  undoItemHook,
  type LazyWorkbookState,
  type UndoRedoItemLike,
  type UniverRuntime,
} from './univer-state'

const RESTORE_LINES_MUTATION = 'sheets.mutation.restore-lines'
const RESTORE_ENTRIES_MUTATION = 'sheets.mutation.restore-journal-entries'
const RESTORE_FORMULAS_MUTATION = 'sheets.mutation.restore-formula-texts'

/// Formulas filled down this far are journaled as one range.
const LONG_RUN = 64

/// The mutations the journal records as entries of cells.
const WRITES_CELLS = new Set([
  SET_RANGE_VALUES_MUTATION,
  SET_NUMFMT_MUTATION,
  REMOVE_NUMFMT_MUTATION,
  REORDER_RANGE_MUTATION,
  MOVE_RANGE_MUTATION,
])

interface MutationLike {
  readonly id: string
  readonly params?: unknown
}
interface UndoItem extends UndoRedoItemLike {
  undoMutations: MutationLike[]
  readonly redoMutations: readonly MutationLike[]
}

const isInsert = ({ id }: MutationLike): boolean =>
  ROW_COLUMN_MUTATIONS[id]?.kind.startsWith('insert') === true
const isRemoval = ({ id }: MutationLike): boolean =>
  ROW_COLUMN_MUTATIONS[id]?.kind.startsWith('remove') === true
const movesLines = ({ id }: MutationLike): boolean =>
  id in ROW_COLUMN_MUTATIONS || id === MOVE_ROWS_MUTATION
const movesCells = (step: MutationLike): boolean =>
  movesLines(step) || step.id === REORDER_RANGE_MUTATION || step.id === MOVE_RANGE_MUTATION

/** The lines an undo under way has brought back, in screen coordinates. */
export const restoring: {
  active: boolean
  readonly spans: { sheetId: string; axis: 'row' | 'column'; start: number; end: number }[]
} = { active: false, spans: [] }

/** Whether these cells are the content of lines that just came back. */
export function isRestoredContent(sheetId: string, cellValue: unknown): boolean {
  if (!restoring.active || typeof cellValue !== 'object' || cellValue === null) return false
  const spans = restoring.spans.filter((span) => span.sheetId === sheetId)
  if (spans.length === 0) return false
  const within = (axis: 'row' | 'column', line: number): boolean =>
    spans.some((span) => span.axis === axis && line >= span.start && line <= span.end)
  for (const [row, cells] of Object.entries(cellValue)) {
    if (within('row', Number(row))) continue
    for (const column of Object.keys((cells ?? {}) as object)) {
      if (!within('column', Number(column))) return false
    }
  }
  return true
}

export function noteRestoredLines(sheetId: string, op: StructuralJournalOp): void {
  if (!('index' in op)) return
  restoring.spans.push({
    sheetId,
    axis: op.kind === 'insert-cols' ? 'column' : 'row',
    start: op.index,
    end: op.index + op.count - 1,
  })
}

type Cell = Nullable<ICellData>
interface CellWrite {
  readonly unitId: string
  readonly subUnitId: string
  readonly cellValue?: Readonly<Record<string, Readonly<Record<string, Cell>>>>
}

const writesOf = (steps: readonly MutationLike[]): CellWrite[] =>
  steps.flatMap(({ id, params }) => (id === SET_RANGE_VALUES_MUTATION ? [params as CellWrite] : []))

function* cellsOf({ cellValue }: CellWrite): Generator<[row: number, column: number, cell: Cell]> {
  for (const row in cellValue) {
    const cells = cellValue[row]!
    for (const column in cells) yield [Number(row), Number(column), cells[column]]
  }
}

const isSame = (a: unknown, b: unknown): boolean => (a ?? null) === (b ?? null)

/** Whether `now` holds what `was` did, however it looks. */
const holdsAsBefore = (was: ICellData, now: Cell): boolean =>
  !was.p &&
  !now?.p &&
  isSame(was.v, now?.v) &&
  (isSame(was.t, null) || isSame(was.t, now?.t)) &&
  isSame(was.f, now?.f) &&
  isSame(was.si, now?.si)

/**
 * The undo of a format, which Univer writes with all that the cell held, as one
 * of the format alone. The content did not change, and written again it would
 * be an edit: of a formula the grid has only the result, and that would take
 * its place.
 */
function asFormats(item: UndoItem, runtime: UniverRuntime): MutationLike[] {
  const { undoMutations, redoMutations } = item
  const given = writesOf(redoMutations)
  // The cells are not where they were.
  if (given.length === 0 || redoMutations.some(movesCells)) return undoMutations
  return undoMutations.map((step) => {
    if (step.id !== SET_RANGE_VALUES_MUTATION) return step
    const write = step.params as CellWrite
    const same = given.filter(({ subUnitId }) => subUnitId === write.subUnitId)
    const isRestyled = (row: number, column: number): boolean => {
      let isGiven = false
      for (const { cellValue } of same) {
        const cell = cellValue?.[row]?.[column]
        if (cell === undefined) continue
        if (!isLookOnly(cell)) return false
        isGiven = true
      }
      return isGiven
    }
    const cellAt = cellsInGrid(runtime, write.subUnitId)
    const cellValue: Record<number, Record<number, Cell>> = {}
    for (const [row, column, cell] of cellsOf(write)) {
      const isLook = cell && isRestyled(row, column) && holdsAsBefore(cell, cellAt(row, column))
      ;(cellValue[row] ??= {})[column] = isLook ? { s: cell.s, custom: cell.custom ?? null } : cell
    }
    return { ...step, params: { ...write, cellValue } }
  })
}

/// Cell protection has no undo of its own (recordNeutralStyleEdit), so it
/// stays when the edit it was recorded on top of is taken back.
function protectionOf(entry: JournalEntry | undefined): JournalEntry | null {
  const { protectionLocked, protectionHidden } = entry?.style ?? {}
  if (!entry || (protectionLocked === undefined && protectionHidden === undefined)) return null
  return {
    row: entry.row,
    column: entry.column,
    hasValue: false,
    value: null,
    style: {
      ...(protectionLocked === undefined ? {} : { protectionLocked }),
      ...(protectionHidden === undefined ? {} : { protectionHidden }),
    },
  }
}

function restoreEntries(journal: EditJournal, before: EntriesBefore): void {
  for (const [sheetId, entries] of before) {
    const cells = journal.cells.get(sheetId)
    const back: JournalEntry[] = []
    for (const [key, was] of entries) {
      const own = protectionOf(cells?.get(key))
      const next = was && own ? { ...was, style: { ...was.style, ...own.style } } : (was ?? own)
      if (next) back.push(next)
      else cells?.delete(key)
    }
    restoreJournalCells(journal, sheetId, back)
  }
}

/// The cells of each sheet that were in the grid when the command began.
const windows = new WeakMap<LazyWorkbookState, ReadonlyMap<string, CellSpan>>()

/** A command begins: what the one before it replaced is no longer asked for. */
export function beginUndoStep(state: LazyWorkbookState): void {
  const { replaced } = state.editJournal
  if (!replaced) return
  replaced.before = new Map()
  replaced.earlier = []
  if (!state.flags.preloadComplete) windows.set(state, new Map(state.loadedRanges))
}

/**
 * Whether the grid had all the cells the command changed or took away. Those
 * past the data have nothing to lose. While a large workbook is loading, a
 * command that goes past the loaded cells waits (while-loading.ts).
 */
function gridHeld(
  state: LazyWorkbookState,
  written: readonly EntriesBefore[],
  redos: readonly MutationLike[],
): boolean {
  if (state.flags.preloadComplete || state.live) return true
  const window = windows.get(state) ?? state.loadedRanges
  const holds = (sheetId: string, span: CellSpan, goneRows = 0, goneColumns = 0): boolean => {
    const extent = lazySheetScreenExtent(state, sheetId)
    if (!extent) return true
    const endRow = Math.min(span.endRow, extent.rows + goneRows - 1)
    const endColumn = Math.min(span.endColumn, extent.columns + goneColumns - 1)
    if (span.startRow > endRow || span.startColumn > endColumn) return true
    const held = window.get(sheetId)
    return (
      held !== undefined &&
      span.startRow >= held.startRow &&
      endRow <= held.endRow &&
      span.startColumn >= held.startColumn &&
      endColumn <= held.endColumn
    )
  }
  for (const before of written) {
    for (const [sheetId, entries] of before) {
      for (const key of entries.keys()) {
        const [row, column] = key.split(':').map(Number) as [number, number]
        const at = { startRow: row, endRow: row, startColumn: column, endColumn: column }
        if (!holds(sheetId, at)) return false
      }
    }
  }
  return redos.filter(isRemoval).every(({ id, params }) => {
    const { subUnitId, range } = params as { subUnitId: string; range: CellSpan }
    return ROW_COLUMN_MUTATIONS[id]!.axis === 'row'
      ? holds(subUnitId, range, range.endRow - range.startRow + 1)
      : holds(subUnitId, range, 0, range.endColumn - range.startColumn + 1)
  })
}

interface RestoreEntriesParams {
  readonly state: LazyWorkbookState
  readonly before?: EntriesBefore
  /** From the first of the steps to the last, nothing that is written is recorded. */
  readonly at?: 'start' | 'end'
  /** The sheets, where the grid did not hold every cell the command changed. */
  readonly stale: readonly string[]
}

/** Whether an undo step puts journal entries back; `only-there`: and nothing
 * but them knows what some of the cells held. */
export function restoresJournalEntries(step: MutationLike): false | 'also' | 'only-there' {
  if (step.id !== RESTORE_ENTRIES_MUTATION) return false
  return (step.params as RestoreEntriesParams).stale.length > 0 ? 'only-there' : 'also'
}

/** Whether a step puts back cells where they are, as this session's journal has them. */
export function isOfCellsOnly({
  undoMutations,
}: {
  readonly undoMutations: readonly MutationLike[]
}): boolean {
  const others = undoMutations.filter(({ id }) => id !== RESTORE_ENTRIES_MUTATION)
  return (
    others.length < undoMutations.length &&
    // the app's own steps are for a great many cells, and for formulas
    !others.some((step) => step.id.startsWith('sheets.mutation.') || movesCells(step))
  )
}

/**
 * The undo with the steps that put entries back. `written`: what the command
 * replaced up to each time it moved lines, and since. The undo moves them back
 * in the opposite order.
 */
function withEntries(
  undos: readonly MutationLike[],
  written: readonly EntriesBefore[],
  state: LazyWorkbookState,
  stale: readonly string[],
): MutationLike[] {
  const step = (params: Pick<RestoreEntriesParams, 'before' | 'at'>): MutationLike => ({
    id: RESTORE_ENTRIES_MUTATION,
    params: { ...params, state, stale },
  })
  const left = [...written]
  return [
    step({ at: 'start', before: left.pop()! }),
    ...undos.flatMap((undo) => (movesLines(undo) ? [undo, step({ before: left.pop()! })] : [undo])),
    step({ at: 'end' }),
  ]
}

interface RestoreFormulasParams {
  readonly before: FormulaSnapshot
  /** `before` has the formulas of some cells, not all of the workbook. */
  readonly only?: true
  /** Those of them that are Univer's engine's once the step is taken back. */
  readonly taken?: readonly PlacedRun[]
  /** The change was saved since: taking it back is an edit of its own. */
  readonly saved?: true
}

/** An undo step as it is on the other side of a save; `undefined`: it takes no part there. */
export function undoStepAfterSave<T extends MutationLike>(step: T): T | undefined | 'as-is' {
  if (step.id === RESTORE_ENTRIES_MUTATION) return undefined
  if (step.id !== RESTORE_FORMULAS_MUTATION) return 'as-is'
  return { ...step, params: { ...(step.params as RestoreFormulasParams), saved: true } }
}

/** The formulas that were in cells where the undo writes only their results. */
function formulasBefore(state: LazyWorkbookState, item: UndoItem): RestoreFormulasParams | null {
  const { live, editJournal } = state
  const changed = live?.takeBefore()
  if (changed) return changed
  const found = new Map<string, FormulaRuns>()
  for (const write of writesOf(item.undoMutations)) {
    const { subUnitId: sheetId } = write
    const entries = editJournal.replaced?.before.get(sheetId)
    for (const [row, column, cell] of cellsOf(write)) {
      if (!cell || isLookOnly(cell) || cell.f || isSame(cell.v, null)) continue
      if (!live && entries?.get(`${row}:${column}`)?.hasValue) continue
      const text = live
        ? live.textAt(sheetId, row, column)
        : fileFormulaText(state, sheetId, row, column)
      if (text === undefined) continue
      if (live?.ready) return { before: live.snapshot() }
      let runs = found.get(sheetId)
      if (!runs) found.set(sheetId, (runs = new FormulaRuns()))
      runs.put(column, [{ column, row, count: 1, text }])
    }
  }
  if (found.size === 0) return null
  return { before: new Map([...found].map(([id, runs]) => [id, runs.snapshot()])), only: true }
}

const runsIn = (before: FormulaSnapshot): PlacedRun[] =>
  [...before].flatMap(([sheetId, columns]) =>
    [...columns.values()].flatMap((runs) => runs.map((run) => ({ sheetId, run }))),
  )

/** Gives the app the formulas back, and tells which it did not have. */
function putBack(live: LiveFormulas, { before, only }: RestoreFormulasParams): PlacedRun[] {
  if (!only) return live.restore(before)
  const placed = runsIn(before)
  for (const sheetId of before.keys()) {
    const runs = placed.filter((one) => one.sheetId === sheetId).map(({ run }) => run)
    live.rangeWritten(sheetId, runs.map(spanOf), runs)
  }
  return placed
}

/**
 * Writes formulas into their cells, in a workbook whose formulas the app does
 * not keep: opened again after a save it was small enough for Univer's engine,
 * or too large to load.
 */
function writeFormulas(
  runtime: UniverRuntime,
  { editJournal, formulaMode, file }: LazyWorkbookState,
  before: FormulaSnapshot,
): void {
  const injector = runtime.univer.__getInjector()
  const [commands, model] = [injector.get(ICommandService), injector.get(FormulaDataModel)]
  const unitId = `file-${file.sha256}`
  const cells = new Map<string, Record<number, Record<number, ICellData>>>()
  for (const { sheetId, run } of runsIn(before)) {
    const entries = editJournal.cells.get(sheetId)
    for (let row = run.row; row < run.row + run.count; row += 1) {
      const text = runTextAt(run, row)
      // Of a workbook that is not all in the grid, those the undo wrote over.
      const entry = entries?.get(`${row}:${run.column}`)
      const isThere = formulaMode
        ? model.getFormulaStringByCell(row, run.column, sheetId, unitId) === text
        : !entry?.hasValue || entry.formula !== undefined
      if (isThere) continue
      const cellValue = cells.get(sheetId) ?? {}
      cells.set(sheetId, cellValue)
      ;(cellValue[row] ??= {})[run.column] = { f: text, si: null, p: null }
    }
  }
  for (const [subUnitId, cellValue] of cells) {
    const params: CellWrite = { unitId, subUnitId, cellValue }
    commands.syncExecuteCommand(SET_RANGE_VALUES_MUTATION, params)
  }
}

/** Records formulas that came back in a file that was saved without them. */
function recordFormulas(editJournal: EditJournal, returned: readonly PlacedRun[]): void {
  for (const { sheetId, run } of returned) {
    const { column, count, text } = run
    if (count >= LONG_RUN) {
      const fill = { sheetId, ...spanOf(run), value: null, formula: text }
      recordBulkConstantFill(editJournal, fill)
      continue
    }
    const known = editJournal.cells.get(sheetId)
    const entries = Array.from({ length: count }, (_unused, step) => {
      const row = run.row + step
      // The format an entry has by now stays.
      const { rich: _rich, ...had } = known?.get(`${row}:${column}`) ?? {}
      return { ...had, row, column, hasValue: true, value: null, formula: runTextAt(run, row) }
    })
    restoreJournalCells(editJournal, sheetId, entries)
  }
}

export interface UndoJournalContext {
  readonly runtime: UniverRuntime
  readonly lazyWorkbookRef: { readonly current: LazyWorkbookState | null }
  /** The journal went back: count its edits again. `stale`: sheets whose
   * window in the grid may lack cells the undo could not bring back. */
  readonly onRestored: (stale: readonly string[]) => void
}

export function installUndoJournal(ctx: UndoJournalContext): { dispose(): void } {
  // It calls the hook set below.
  installJournalSuppressionUndoFilter()
  const commands = ctx.runtime.univer.__getInjector().get(ICommandService)
  const lines = commands.registerCommand({
    id: RESTORE_LINES_MUTATION,
    type: CommandType.MUTATION,
    handler: (_accessor, params?: { phase: 'start' | 'end' }) => {
      restoring.active = params?.phase === 'start'
      restoring.spans.length = 0
      // An undo that breaks off does not get to its end.
      if (restoring.active) queueMicrotask(() => (restoring.active = false))
      return true
    },
  })
  const entries = commands.registerCommand({
    id: RESTORE_ENTRIES_MUTATION,
    type: CommandType.MUTATION,
    handler: (_accessor, params?: RestoreEntriesParams) => {
      const state = ctx.lazyWorkbookRef.current
      if (!params || !state || params.state !== state) return false
      const { editJournal, partial } = state
      if (params.before) restoreEntries(editJournal, params.before)
      const { replaced } = editJournal
      if (params.at && replaced) {
        replaced.undoing = params.at === 'start'
        if (replaced.undoing) queueMicrotask(() => (replaced.undoing = false))
      } else {
        // The lines have moved, and formulas went back since.
        partial?.linesChanged()
      }
      if (params.at === 'end') ctx.onRestored(params.stale)
      return true
    },
  })
  const formulas = commands.registerCommand({
    id: RESTORE_FORMULAS_MUTATION,
    type: CommandType.MUTATION,
    handler: (_accessor, params?: RestoreFormulasParams) => {
      const state = ctx.lazyWorkbookRef.current
      if (!params || !state) return false
      const { live, editJournal } = state
      const returned = live && putBack(live, params)
      if (!params.saved) {
        live?.handBack(params.taken ?? [])
        return true
      }
      if (returned) recordFormulas(editJournal, returned)
      else writeFormulas(ctx.runtime, state, params.before)
      ctx.onRestored([])
      return true
    },
  })
  const complete = (pushed: UndoRedoItemLike): void => {
    const item = pushed as UndoItem
    if (item.undoMutations.some(isInsert)) {
      const mark = (phase: 'start' | 'end'): MutationLike => ({
        id: RESTORE_LINES_MUTATION,
        params: { unitId: item.unitID, phase },
      })
      item.undoMutations = [mark('start'), ...item.undoMutations, mark('end')]
    }
    const state = ctx.lazyWorkbookRef.current
    // The formula bar is a document with steps of its own.
    if (!state || item.unitID !== `file-${state.file.sha256}`) return
    item.undoMutations = asFormats(item, ctx.runtime)
    const texts = formulasBefore(state, item)
    if (texts) {
      item.undoMutations = [...item.undoMutations, { id: RESTORE_FORMULAS_MUTATION, params: texts }]
    }
    const { replaced } = state.editJournal
    if (!replaced) return
    const { undoMutations: undos, redoMutations: redos } = item
    const steps = [...undos, ...redos]
    // An undo that moves lines in some other way than the command did has its
    // writes recorded: as edits of their own they are right as well.
    const isMirrored = undos.filter(movesLines).length === replaced.earlier.length
    if (isMirrored && steps.some(({ id }) => WRITES_CELLS.has(id))) {
      const written = [...replaced.earlier, replaced.before]
      const sheets = steps.flatMap(({ params }) => {
        const { subUnitId } = (params ?? {}) as { subUnitId?: string }
        return subUnitId ? [subUnitId] : []
      })
      const stale = gridHeld(state, written, redos) ? [] : [...new Set(sheets)]
      item.undoMutations = withEntries(undos, written, state, stale)
    }
    beginUndoStep(state)
  }
  undoItemHook.current = complete
  return {
    dispose() {
      lines.dispose()
      entries.dispose()
      formulas.dispose()
      // Another workbook may have been opened before this one was put away.
      if (undoItemHook.current === complete) undoItemHook.current = null
      restoring.active = false
    },
  }
}
