/**
 * Keeps the formulas of a large, fully loaded workbook calculated.
 *
 * Univer's engine holds a tree node per formula, which half a million of them
 * do not fit. So the file's formulas are not handed to it: the grid shows the
 * results the file came with, the texts sit here as stretches (formula-runs.ts),
 * and an edit has the formulas it reaches (formula-reach.ts) calculated by the
 * app itself (formula-compile.ts), each after those it reads. Where the app has
 * no function of its own, the engine works out the text without keeping it.
 */
import type { RowColumnOp } from '@genoffice/xlsx-gateway/gateway/xlsx-structure'
import { CellValueType, CommandType, ICommandService, type IRange } from '@univerjs/core'
import {
  FormulaDataModel,
  IActiveDirtyManagerService,
  ICalculateFormulaService,
} from '@univerjs/engine-formula'
import { SheetsFilterService } from '@univerjs/sheets-filter'
import { TableManager } from '@univerjs/sheets-table'

import { isManualCalculation } from './calc-options'
import {
  recordBulkConstantFill,
  type JournalEntry,
  type RangeContent,
  type StructuralJournalOp,
} from './edit-journal'
import { engineFormulas } from './engine-formulas'
import {
  Findings,
  type CellRows,
  type Host,
  type SheetView,
  type WorkbookView,
} from './formula-areas'
import { compileFormula, type Evaluate } from './formula-compile'
import { hasUntrackedReference, usedDefinedNames } from './formula-closure'
import { estimateQuadraticCost, MAX_QUADRATIC_COST } from './formula-cost'
import { extractFunctionNames } from './formula-functions'
import { parseFormula, type FormulaNode, type RangeNode } from './formula-parse'
import {
  FormulaReaders,
  inOrder,
  reachedFormulas,
  readsInText,
  readsOf,
  type ChangedCells,
  type PlacedRun,
  type Reached,
  type ReadRange,
} from './formula-reach'
import {
  FormulaRuns,
  movedSpan,
  partOfRun,
  renamedSheet,
  runTextAt,
  spanOf,
  type CellSpan,
  type FormulaRun,
} from './formula-runs'
import {
  crosses,
  lostCells,
  movedFormula,
  movedRange,
  movingCells,
  shifted,
  type CellMove,
} from './moved-cells'
import {
  cellScalar,
  digits15,
  FormulaError,
  formulaError,
  isError,
  UNSURE,
  type Scalar,
} from './formula-scalars'
import { formulaEngineIdle } from './formula-stream-hold'
import { noteWorkbookNumerals } from './number-string'
import { namesNoTable, renamedTable, tableReader, tableShapes } from './structured-references'
import { tablePlaces } from './table-places'
import { journalSuppression, type LazyWorkbookState, type UniverRuntime } from './univer-state'
import {
  forceRepaintActiveSheet,
  formulaKeepsCache,
  hasUsableCachedValue,
  recalculableNameBodies,
  setRecalculableTables,
} from './univer-sync'
import { highestOf, lowestOf } from './value-reach'

/// Tells Univer's engine which cells got new results, so that the formulas it
/// holds follow. The cells are written before.
const RESULTS_MUTATION = 'sheets.mutation.formula-results'
/// Work between two breaks for input and painting, and how long the first
/// stretch may take: what is done by then shows without a flicker.
const SLICE_MS = 24
const FIRST_SLICE_MS = 250
/// A calculation that takes longer than this tells how far it is.
const QUIET_MS = 800
const ENGINE_POLL_MS = 20
/// Formulas written at once from this number on are not left to the engine, nor
/// is one that reads this many cells: it takes the engine seconds, in one go,
/// when each of them is looked for among all the others (COUNTIF of a range).
const BULK_FORMULAS = 1_000
const MANY_CELLS = 2_000
/// Results that go back and forth between the engine and the app this often
/// without an edit run in a circle.
const MAX_ROUNDS = 60

const VOLATILE = new Set(['TODAY', 'NOW', 'RAND', 'RANDBETWEEN', 'OFFSET', 'INDIRECT'])
/// Their results depend on where cells are, not only on what they hold.
const POSITIONAL = new Set(['ROW', 'COLUMN', 'CELL', 'OFFSET', 'INDIRECT', 'ADDRESS'])
const FILTERED = new Set(['SUBTOTAL', 'AGGREGATE'])

interface Reading {
  readonly node: FormulaNode | null
  readonly reads: readonly ReadRange[]
  /** Who works it out; `kept`: nobody can, and the file's result stays. */
  readonly by: 'app' | 'engine' | 'kept'
  readonly volatile: boolean
  readonly positional: boolean
  readonly filtered: boolean
  /** It may read cells its text does not name. */
  readonly unknown: boolean
  /** The tables it names (tableReader). */
  readonly tables: ReadonlySet<string>
}

export type FormulaSnapshot = ReadonlyMap<string, ReturnType<FormulaRuns['snapshot']>>

export interface LiveFormulasEvents {
  /** Cells got new results. */
  onResults(sheetId: string, range: IRange): void
  /** An edit reached formulas nobody here can calculate. */
  onKept(count: number): void
  /** How many formulas a long calculation has left; null: it is done. */
  onProgress(left: number | null): void
}

/// Why a calculation ends early.
const MOVED = new Error('Formulas or cells moved')
const CLOSED = new Error('The workbook was closed')

const breathe = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))

function byColumn(runs: readonly FormulaRun[]): Map<number, FormulaRun[]> {
  const columns = new Map<number, FormulaRun[]>()
  for (const run of runs) {
    const column = columns.get(run.column)
    if (column) column.push(run)
    else columns.set(run.column, [run])
  }
  return columns
}

const spilledCells = (
  { row, column }: Pick<FormulaRun, 'row' | 'column'>,
  { rows, columns }: NonNullable<FormulaRun['spilled']>,
): CellSpan => ({
  startRow: row,
  endRow: row + rows - 1,
  startColumn: column,
  endColumn: column + columns - 1,
})

/** Entries as stretches of rows, column by column. */
function columnSpans(entries: Iterable<Pick<JournalEntry, 'row' | 'column'>>): CellSpan[] {
  const open = new Map<number, { startRow: number; endRow: number }>()
  const spans: CellSpan[] = []
  const close = (column: number, span: { startRow: number; endRow: number }): void => {
    spans.push({ ...span, startColumn: column, endColumn: column })
  }
  for (const { row, column } of entries) {
    const span = open.get(column)
    if (span && row === span.endRow + 1) span.endRow = row
    else {
      if (span) close(column, span)
      open.set(column, { startRow: row, endRow: row })
    }
  }
  for (const [column, span] of open) close(column, span)
  return spans
}

export class LiveFormulas {
  /** By sheet, in the grid's rows and columns. Filled while the workbook loads. */
  readonly runs = new Map<string, FormulaRuns>()
  /** Every sheet is in the grid, and edits are followed. */
  ready = false

  private readings = new WeakMap<FormulaRun, Reading>()
  /** Where the tables were when those were made, and how they were for the results there are. */
  private tablesSeen = ''
  private tablesCalculated = new Map<string, string>()
  private tableEvents: { unsubscribe(): void }[] = []
  private readers: FormulaReaders | null = null
  private extents = new Map<string, { lastRow: number; lastColumn: number }>()
  private changed: ChangedCells[] = []
  /** Formula cells to calculate whatever else changed. */
  private dirty: ChangedCells[] = []
  private timer: ReturnType<typeof setTimeout> | null = null
  /** What the calculation under way is about. */
  private underWay: ChangedCells[] | null = null
  /** Counts what moves formulas or cells about; a calculation under way starts over. */
  private version = 0
  /** When the calculation under way lets go of the window next, and when it began. */
  private until = 0
  private began = 0
  private told = false
  private rounds = 0
  private before: FormulaSnapshot | null = null
  /** The engine's own formulas the command took over, where they were. */
  private taken: PlacedRun[] = []
  private steps = 0
  /** The sheets' names, for one that is gone by the time it is told of. */
  private names = new Map<string, string>()
  private closed = false

  constructor(
    private readonly runtime: UniverRuntime,
    private readonly state: LazyWorkbookState,
    private readonly events: LiveFormulasEvents,
  ) {}

  // -------------------------------------------------------------- the texts

  textAt(sheetId: string, row: number, column: number): string | undefined {
    // Until the load ends the texts sit at the file's rows and columns.
    if (!this.ready && (this.state.editJournal.structuralOps.get(sheetId)?.length ?? 0) > 0) {
      return undefined
    }
    return this.runs.get(sheetId)?.textAt(row, column)
  }

  /** The formulas of a range, each as one that is filled down from its first cell. */
  *formulasIn(sheetId: string, range: CellSpan): Generator<RangeContent> {
    for (const run of this.runs.get(sheetId)?.within(range) ?? []) {
      yield { sheetId, ...spanOf(run), value: null, formula: run.text }
    }
  }

  runsOf(sheetId: string): FormulaRuns {
    let runs = this.runs.get(sheetId)
    if (!runs) this.runs.set(sheetId, (runs = new FormulaRuns()))
    return runs
  }

  // ------------------------------------------------------------- the events

  /** The workbook is loaded: takes in what was edited meanwhile. */
  start(changed: readonly ChangedCells[]): void {
    const { editJournal } = this.state
    for (const [sheetId, ops] of editJournal.structuralOps) {
      for (const op of ops) this.shiftAll(sheetId, op)
    }
    for (const [sheetId, entries] of editJournal.cells) {
      const written = [...entries.values()].filter(
        (entry) => entry.hasValue || entry.formula !== undefined,
      )
      const runs = this.runs.get(sheetId)
      for (const span of columnSpans(written)) {
        runs?.cut(span.startColumn, span.startRow, span.endRow)
      }
    }
    this.ready = true
    this.changed.push(...changed)
    this.watchTables()
    const view = this.workbookView()
    for (const placed of this.all()) {
      const reading = this.reading(placed, view)
      if (reading.by === 'kept') continue
      if (reading.volatile || (reading.unknown && reading.by === 'engine')) this.markDirty(placed)
    }
    this.markMissing()
    this.schedule()
  }

  private markDirty({ sheetId, run }: PlacedRun): void {
    this.dirty.push({ sheetId, ...spanOf(run) })
  }

  /** These need calculating, and the file's results of them are not to be trusted. */
  private markStale(sheetId: string, stale: readonly FormulaRun[]): void {
    for (const run of stale) {
      this.runsOf(sheetId).put(run.column, [{ ...run, stale: true }])
      this.markDirty({ sheetId, run })
    }
  }

  /** Formulas the file has no result for, as from a program that does not calculate. */
  private markMissing(): void {
    for (const [sheetId, runs] of this.runs) {
      const cells = this.cellsOf(sheetId)
      const missing: FormulaRun[] = []
      for (const run of runs.runs()) {
        if (run.spilled) continue
        let first = -1
        for (let row = run.row; row <= run.row + run.count; row += 1) {
          const past = row === run.row + run.count
          const cell = cells?.[row]?.[run.column]
          const empty = !past && (cell?.v ?? cell?.p ?? null) === null
          if (empty && first < 0) first = row
          else if (!empty && first >= 0) {
            missing.push(partOfRun(run, first, row - 1))
            first = -1
          }
        }
      }
      this.markStale(sheetId, missing)
    }
    this.moved()
  }

  /** Before a command: what it does to the formulas can be taken back. */
  commandBegins(): void {
    if (this.steps > 0) return
    this.before = null
    this.taken = []
  }

  /** A step to undo of its own; commands that run in between, as to scroll, are part of it. */
  asOneStep<T>(make: () => T): T {
    this.commandBegins()
    this.steps += 1
    try {
      return make()
    } finally {
      this.steps -= 1
    }
  }

  /** The formulas as they were before the command, if it changed any. */
  takeBefore(): { before: FormulaSnapshot; taken: readonly PlacedRun[] } | null {
    const { before, taken } = this
    this.before = null
    this.taken = []
    if (!before && taken.length === 0) return null
    return { before: before ?? this.snapshot(), taken }
  }

  /** What is under way has to be calculated again. */
  private interrupt(): void {
    if (!this.underWay) return
    this.dirty.push(...this.underWay)
    this.underWay = []
  }

  /** The formulas are about to change or move. */
  private touch(): void {
    this.interrupt()
    this.before ??= this.snapshot()
  }

  /** The texts of all formulas, for `restore`. */
  snapshot(): FormulaSnapshot {
    return new Map([...this.runs].map(([sheetId, runs]) => [sheetId, runs.snapshot()]))
  }

  /** Cells got other content; `cellValue` as the mutation wrote it. */
  contentWritten(
    sheetId: string,
    entries: readonly JournalEntry[],
    cellValue: CellRows | undefined,
  ): void {
    if (!this.ready || entries.length === 0) return
    this.rounds = 0
    const runs = this.runsOf(sheetId)
    const spans = columnSpans(entries)
    const formulas = entries.filter((entry) => entry.formula !== undefined)
    const own =
      formulas.length > BULK_FORMULAS
        ? formulas
        : formulas.filter((entry) => this.isHeavy(sheetId, entry))
    const covered = spans.filter(
      ({ startColumn, startRow, endRow }) =>
        !runs.within({ startRow, endRow, startColumn, endColumn: startColumn }).next().done,
    )
    if (covered.length > 0 || own.length > 0) {
      this.touch()
      for (const span of covered) runs.cut(span.startColumn, span.startRow, span.endRow)
      if (own.length > 0) this.takeOver(sheetId, own, cellValue)
      this.moved()
    }
    const extent = this.extents.get(sheetId)
    for (const span of spans) {
      this.changed.push({ sheetId, ...span })
      if (extent) extent.lastRow = Math.max(extent.lastRow, span.endRow)
    }
    this.schedule()
  }

  /** Every cell of the ranges got other content; `formulas`: those of them that have one now. */
  rangeWritten(
    sheetId: string,
    ranges: readonly CellSpan[],
    formulas: readonly FormulaRun[] = [],
  ): void {
    if (!this.ready || ranges.length === 0) return
    this.rounds = 0
    const runs = this.runsOf(sheetId)
    const gone = ranges.flatMap((range) => {
      const columns = new Set([...runs.overlapping(range)].map(([run]) => run.column))
      return [...columns].map((column) => [column, range.startRow, range.endRow] as const)
    })
    if (gone.length > 0 || formulas.length > 0) {
      this.touch()
      for (const stretch of gone) runs.cut(...stretch)
      for (const [column, added] of byColumn(formulas)) runs.put(column, added)
      for (const run of formulas) this.markDirty({ sheetId, run })
      this.moved()
    }
    for (const range of ranges) this.changed.push({ sheetId, ...range })
    // The sheet may end further down now, for the formulas that read whole columns.
    this.extents.delete(sheetId)
    this.schedule()
  }

  /** Takes the engine's own formulas of a range away from it, which then go where the cells go. */
  takeOverRange(sheetId: string, range: CellSpan): void {
    if (!this.ready) return
    const formulas: FormulaRun[] = []
    const cellValue: CellRows = {}
    for (const [row, column, text] of this.engineFormulas(sheetId)) {
      if (row < range.startRow || row > range.endRow) continue
      if (column < range.startColumn || column > range.endColumn) continue
      formulas.push({ column, row, count: 1, text })
      ;(cellValue[row] ??= {})[column] = { f: null, si: null }
    }
    if (formulas.length === 0) return
    const { before } = this
    this.touch()
    this.writeQuietly(sheetId, cellValue)
    for (const run of formulas) this.runsOf(sheetId).put(run.column, [run])
    // They are not the command's own change: its undo gives them back (`handBack`).
    this.before = before
    this.taken.push(...formulas.map((run) => ({ sheetId, run })))
    this.moved()
  }

  /**
   * Gives the engine the formulas a command took over, once it is taken back:
   * the steps before that one know them as the engine's.
   */
  handBack(taken: readonly PlacedRun[]): void {
    if (!this.ready || taken.length === 0) return
    this.interrupt()
    const sheets = new Map<string, CellRows>()
    for (const { sheetId, run } of taken) {
      const { column, row, text } = run
      this.runsOf(sheetId).cut(column, row, row)
      const cellValue = sheets.get(sheetId) ?? {}
      sheets.set(sheetId, cellValue)
      ;(cellValue[row] ??= {})[column] = { f: text, si: null }
    }
    for (const [sheetId, cellValue] of sheets) this.writeQuietly(sheetId, cellValue)
    this.moved()
    this.schedule()
  }

  private writeQuietly(sheetId: string, cellValue: CellRows): void {
    const suppressed = journalSuppression.active
    journalSuppression.active = true
    try {
      this.runtime.univerAPI.syncExecuteCommand('sheet.mutation.set-range-values', {
        unitId: this.workbook?.getUnitId(),
        subUnitId: sheetId,
        cellValue,
      })
    } finally {
      journalSuppression.active = suppressed
    }
  }

  /** Takes over all formulas of the workbook, for a change that the engine has other rules for. */
  takeOverAll(): void {
    const everything = { startRow: 0, endRow: Infinity, startColumn: 0, endColumn: Infinity }
    for (const sheet of this.workbook?.getSheets() ?? []) {
      this.takeOverRange(sheet.getSheetId(), everything)
    }
  }

  /** The formulas the engine holds, but for those whose results fill cells of their own. */
  private engineFormulas(sheetId: string): ReturnType<typeof engineFormulas> {
    return engineFormulas(this.runtime, sheetId)
  }

  /**
   * Whether cells of the range belong to an array formula. The save has no way
   * to write one, so it stays where the file has it.
   */
  hasArrayFormula(sheetId: string, range: CellSpan): boolean {
    for (const { spilled, row, column } of this.runs.get(sheetId)?.runs() ?? []) {
      if (spilled && crosses(range, spilledCells({ row, column }, spilled))) return true
    }
    const unitId = this.workbook?.getUnitId() ?? ''
    const model = this.runtime.univer.__getInjector().get(FormulaDataModel)
    const arrays = model.getArrayFormulaRange()[unitId]?.[sheetId] as
      Record<number, Record<number, IRange>> | undefined
    return Object.values(arrays ?? {}).some((columns) =>
      Object.values(columns).some((cells) => crosses(range, cells)),
    )
  }

  /** Whether an array formula would have to be written anew because of the move. */
  movesArrayFormula(move: CellMove, fromId: string, toId: string): boolean {
    const [moving, lost] = [movingCells(move), lostCells(move)]
    if (this.hasArrayFormula(fromId, moving)) return true
    if (lost && this.hasArrayFormula(toId, lost)) return true
    for (const { sheetId, run } of this.all()) {
      if (!run.spilled) continue
      if (movedFormula(run.text, move, this.nameOf(sheetId), false).text !== run.text) return true
    }
    return false
  }

  /**
   * Cells went elsewhere, and their formulas with them. Gives the formulas that
   * stayed where they were and have another text now.
   */
  cellsMoved(move: CellMove, fromId: string, toId: string): PlacedRun[] {
    if (!this.ready) return []
    this.rounds = 0
    this.touch()
    const [moving, lost] = [movingCells(move), lostCells(move)]
    // What is still to be calculated may have moved, or not.
    const both = (span: ChangedCells): ChangedCells[] => {
      const moved = span.sheetId === fromId ? movedRange(span, move) : null
      return moved ? [span, { sheetId: toId, ...moved }] : [span]
    }
    this.changed = this.changed.flatMap(both)
    this.dirty = this.dirty.flatMap(both)
    const rewritten: PlacedRun[] = []
    const changed: PlacedRun[] = []
    const arrived: FormulaRun[] = []
    for (const [sheetId, runs] of this.runs) {
      const after = runs.moveCells(move, this.nameOf(sheetId))
      const left = new Set(after.left)
      arrived.push(...left)
      for (const run of after.rewritten) rewritten.push({ sheetId, run })
      for (const run of after.changed) {
        changed.push({ sheetId: left.has(run) ? toId : sheetId, run })
      }
    }
    for (const [column, runs] of byColumn(arrived)) this.runsOf(toId).put(column, runs)
    for (const placed of changed) this.markDirty(placed)
    this.moved()
    for (const [sheetId, runs] of this.runs) {
      this.markStale(
        sheetId,
        [...runs.runs()].filter((run) => this.reading({ sheetId, run }).positional),
      )
    }
    this.changed.push(
      { sheetId: fromId, ...moving },
      { sheetId: toId, ...shifted(moving, move.down, move.right) },
      ...(lost ? [{ sheetId: toId, ...lost }] : []),
    )
    this.schedule()
    return rewritten
  }

  /** Tells Univer's engine that cells have other values, for the formulas it holds. */
  tellEngine(sheetId: string, range: IRange): void {
    const unitId = this.workbook?.getUnitId()
    const results = [{ sheetId, range: { ...range } }]
    this.runtime.univerAPI.syncExecuteCommand(RESULTS_MUTATION, { unitId, results })
  }

  /**
   * Whether the app itself calculates such a formula where it reads a lot, or is
   * filled into a lot of rows. It works out once what cells and ranges have in
   * common, and lets the window go on in between; the engine does neither.
   */
  calculates(sheetId: string, text: string, { row, count } = { row: 0, count: 1 }): boolean {
    const host = this.hostOf({ sheetId, run: { column: 0, row, count, text } })
    if (!this.ready || !host) return false
    const view = this.workbookView()
    const node = parseFormula(text, tableReader(view.tables, { row, count }))
    return node !== null && compileFormula(node, host, view, new Findings(false), true) !== null
  }

  /** Whether a formula written into the cell reads a lot, and has one result that the app works out. */
  private isHeavy(sheetId: string, { row, column, formula }: JournalEntry): boolean {
    const run: FormulaRun = { column, row, count: 1, text: formula! }
    const view = this.workbookView()
    const { node, reads } = this.reading({ sheetId, run }, view)
    const host = this.hostOf({ sheetId, run })
    if (this.cellsRead(reads) < MANY_CELLS || !node || !host) return false
    const evaluate = compileFormula(node, host, view, new Findings(false), true)
    if (!evaluate) return false
    // INDEX has one result unless it is asked for row or column 0.
    return (
      !extractFunctionNames(run.text).includes('INDEX') ||
      valueOrUnsure(evaluate, row) !== undefined
    )
  }

  /** How many cells a formula reads, by the first of those it was filled into. */
  private cellsRead(reads: readonly ReadRange[]): number {
    return reads.reduce((sum, { sheetId, range }) => {
      const sheet = this.sheetView(sheetId)
      if (!sheet) return sum
      const { startRow, endRow, startColumn, endColumn } = range
      const rows = Math.min(endRow ?? Infinity, sheet.lastRow) - (startRow ?? 0) + 1
      const columns = Math.min(endColumn ?? Infinity, sheet.lastColumn) - (startColumn ?? 0) + 1
      return sum + Math.max(0, rows) * Math.max(0, columns)
    }, 0)
  }

  /** Whether the engine would go through a range again for each cell of another, for minutes on end. */
  private isBeyondEngine({ sheetId, run }: PlacedRun): boolean {
    const sheets = (this.workbook?.getSheets() ?? []).map((sheet) => ({
      name: sheet.getName(),
      rows: sheet.getCellMatrix().getLength(),
      columns: sheet.getColumnCount(),
    }))
    return estimateQuadraticCost(run.text, this.nameOf(sheetId), sheets) > MAX_QUADRATIC_COST
  }

  /** Takes formulas that were just written away from the engine. */
  private takeOver(
    sheetId: string,
    formulas: readonly JournalEntry[],
    cellValue: CellRows | undefined,
  ): void {
    const cells = this.cellsOf(sheetId)
    const last = new Map<number, { run: FormulaRun; shared: string | undefined }>()
    const taken = new Map<number, FormulaRun[]>()
    for (const { row, column, formula } of formulas) {
      const cell = cells?.[row]?.[column]
      if (cell) {
        delete cell.f
        delete cell.si
      }
      const shared = cellValue?.[row]?.[column]?.si ?? undefined
      const above = last.get(column)
      const follows =
        above !== undefined &&
        above.run.row + above.run.count === row &&
        ((shared !== undefined && shared === above.shared) || runTextAt(above.run, row) === formula)
      const run: FormulaRun = follows
        ? { ...above.run, count: above.run.count + 1 }
        : { column, row, count: 1, text: formula! }
      const list = taken.get(column) ?? []
      if (follows) list[list.length - 1] = run
      else list.push(run)
      taken.set(column, list)
      last.set(column, { run, shared })
    }
    const runs = this.runsOf(sheetId)
    for (const [column, added] of taken) {
      runs.put(column, added)
      for (const run of added) this.markDirty({ sheetId, run })
    }
  }

  /** Cells changed without their formulas being written over: results, restored lines. */
  cellsChanged(sheetId: string, range: CellSpan): void {
    if (!this.ready) return
    this.changed.push({ sheetId, ...range })
    this.extents.delete(sheetId)
    this.schedule()
  }

  /** Univer's engine wrote results. */
  engineResults(sheetId: string, cellValue: CellRows | undefined): void {
    if (!this.ready || !cellValue) return
    this.rounds += 1
    if (this.rounds > MAX_ROUNDS) return
    const cells = Object.entries(cellValue).flatMap(([row, columns]) =>
      Object.keys(columns ?? {}).map((column) => ({ row: Number(row), column: Number(column) })),
    )
    for (const span of columnSpans(cells)) this.changed.push({ sheetId, ...span })
    this.schedule()
  }

  linesChanged(sheetId: string, op: StructuralJournalOp): void {
    if (!this.ready || !('index' in op)) return
    this.rounds = 0
    this.touch()
    this.shiftAll(sheetId, op)
    this.schedule()
  }

  private shiftAll(sheetId: string, op: StructuralJournalOp): void {
    if (!('index' in op)) return
    const moved = (span: ChangedCells): ChangedCells[] =>
      span.sheetId === sheetId ? movedSpan(op, span).map((at) => ({ sheetId, ...at })) : [span]
    this.changed = this.changed.flatMap(moved)
    this.dirty = this.dirty.flatMap(moved)
    const name = this.nameOf(sheetId)
    for (const [id, runs] of this.runs) {
      const resized = runs.shift(op, name, id === sheetId)
      const positional = [...runs.runs()].filter(
        (run) => this.reading({ sheetId: id, run }).positional,
      )
      this.markStale(id, [...resized, ...positional])
    }
    this.moved()
  }

  /** `from`: for each row of the range, the row its cells came from. */
  sorted(sheetId: string, range: CellSpan, from: readonly number[]): void {
    if (!this.ready) return
    this.rounds = 0
    this.touch()
    this.runs.get(sheetId)?.reorder(range, from)
    this.moved()
    this.changed.push({ sheetId, ...range })
    this.dirty.push({ sheetId, ...range })
    this.schedule()
  }

  /** Rows were hidden or shown, by a filter or by hand. */
  rowsHidden(): void {
    if (!this.ready) return
    this.dirtyWhere((reading) => reading.filtered)
    if (this.dirty.length > 0) this.schedule()
  }

  sheetRenamed(from: string, to: string): void {
    this.touch()
    for (const [sheetId, name] of this.names) if (name === from) this.names.set(sheetId, to)
    for (const runs of this.runs.values()) runs.rewrite((text) => renamedSheet(text, from, to))
    this.moved()
  }

  sheetRemoved(sheetId: string): void {
    const name = this.names.get(sheetId)
    if (!this.ready || name === undefined) return
    this.touch()
    this.runs.delete(sheetId)
    for (const [id, runs] of this.runs) {
      this.markStale(
        id,
        runs.rewrite((text) => renamedSheet(text, name, null)),
      )
    }
    this.moved()
    this.schedule()
  }

  private watchTables(): void {
    const tables = this.runtime.univer.__getInjector().get(TableManager)
    this.tablesCalculated = tableShapes(tablePlaces(this.runtime, this.state))
    const changed = (): void => this.tablesChanged()
    this.tableEvents = [
      tables.tableAdd$.subscribe(changed),
      tables.tableDelete$.subscribe(changed),
      tables.tableNameChanged$.subscribe(({ tableName, oldTableName }) => {
        const renamed = this.reword((text) => renamedTable(text, oldTableName, tableName))
        // Univer does the same with the formulas it has. The save names them all.
        for (const { sheetId, run } of renamed) {
          const range = { sheetId, ...spanOf(run) }
          recordBulkConstantFill(this.state.editJournal, {
            ...range,
            value: null,
            formula: run.text,
          })
        }
        changed()
      }),
      tables.tableRangeChanged$.subscribe(changed),
    ]
  }

  /** Puts other texts in place of formulas that come to the same; gives those it changed. */
  reword(rewrite: (text: string, row: number) => string): PlacedRun[] {
    if (!this.ready) return []
    this.touch()
    const reworded = [...this.runs].flatMap(([sheetId, runs]) =>
      runs.rewrite(rewrite).map((run) => ({ sheetId, run })),
    )
    if (reworded.length > 0) this.moved()
    return reworded
  }

  /** Tables are elsewhere, or have other rows or columns: formulas may name other cells than before. */
  private tablesChanged(): void {
    if (this.closed) return
    this.interrupt()
    this.moved()
    const tables = tablePlaces(this.runtime, this.state)
    const [now, before] = [tableShapes(tables), this.tablesCalculated]
    this.tablesCalculated = now
    const others = [...now.keys(), ...before.keys()].filter(
      (key) => now.get(key) !== before.get(key),
    )
    if (others.length > 0) {
      setRecalculableTables(new Set(tables.keys()))
      this.readings = new WeakMap()
      const names = new Set(others)
      this.dirtyWhere(
        ({ by, tables }) => by !== 'kept' && [...tables].some((key) => names.has(key)),
      )
    }
    this.schedule()
  }

  /** Names were defined, changed or removed. */
  namesChanged(): void {
    if (!this.ready) return
    this.readings = new WeakMap()
    this.moved()
    this.dirtyWhere((reading) => reading.unknown && reading.by !== 'kept')
    this.schedule()
  }

  sheetCopied(from: string, to: string): void {
    const source = this.runs.get(from)
    if (!source) return
    this.touch()
    this.runsOf(to).restore(source.snapshot())
    this.moved()
  }

  /** Puts the formulas back; gives those that read otherwise than just before. */
  restore(before: FormulaSnapshot): PlacedRun[] {
    const now = new Map(this.runs)
    this.runs.clear()
    const differing: PlacedRun[] = []
    for (const [sheetId, columns] of before) {
      const runs = this.runsOf(sheetId)
      runs.restore(columns)
      const current = now.get(sheetId)
      for (const run of runs.runs()) {
        let row = run.row
        for (const part of current?.within(spanOf(run)) ?? []) {
          if (part.row > row) differing.push({ sheetId, run: partOfRun(run, row, part.row - 1) })
          if (runTextAt(run, part.row) !== part.text) {
            const last = part.row + part.count - 1
            differing.push({ sheetId, run: partOfRun(run, part.row, last) })
          }
          row = part.row + part.count
        }
        const last = run.row + run.count - 1
        if (row <= last) differing.push({ sheetId, run: partOfRun(run, row, last) })
      }
    }
    this.moved()
    for (const placed of differing) this.markDirty(placed)
    this.schedule()
    return differing
  }

  /** F9: what waits in manual mode, and what changes by itself. */
  calculateNow(): void {
    if (!this.ready) return
    this.dirtyWhere((reading) => reading.volatile && reading.by !== 'kept')
    this.schedule(true)
  }

  /** A formula of the sheet that would name nothing any more after these lines of `from` are deleted. */
  losingCells(sheetId: string, from: string, op: RowColumnOp): string | undefined {
    const engine = new FormulaRuns()
    for (const [row, column, text] of this.engineFormulas(sheetId)) {
      engine.put(column, [{ column, row, count: 1, text }])
    }
    for (const runs of [this.runs.get(sheetId), engine]) {
      const lost = runs?.losing(op, this.nameOf(from), sheetId === from)
      if (lost !== undefined) return lost
    }
    return undefined
  }

  /** The columns whose formulas a sort of the range leaves as they are. */
  unsortedColumns(sheetId: string, range: IRange): ReadonlySet<number> {
    const columns = new Set<number>()
    for (const run of this.runs.get(sheetId)?.within(range) ?? []) {
      if (run.count === range.endRow - range.startRow + 1) columns.add(run.column)
    }
    return columns
  }

  /** The formulas that read these cells themselves, not by way of another formula. */
  readersOf(cells: ChangedCells): ChangedCells[] {
    const readers = this.formulaReaders(this.workbookView())
    const reached = reachedFormulas(readers, [cells], [], () => false)
    return [...reached.values()].flatMap(({ sheetId, run, rows }) =>
      rows.spans.map(([startRow, endRow]) => ({
        sheetId,
        startRow,
        endRow,
        startColumn: run.column,
        endColumn: run.column,
      })),
    )
  }

  /** A long calculation has let go of the window: cells may still have the results of before. */
  get isAtWork(): boolean {
    return this.ready && this.underWay !== null
  }

  /** Nothing to calculate is left. */
  get idle(): boolean {
    return (
      this.underWay === null &&
      this.timer === null &&
      (this.closed ||
        isManualCalculation(this.runtime) ||
        (this.changed.length === 0 && this.dirty.length === 0))
    )
  }

  close(): void {
    this.closed = true
    if (this.timer !== null) clearTimeout(this.timer)
    this.timer = null
    for (const event of this.tableEvents) event.unsubscribe()
  }

  // -------------------------------------------------- what the formulas read

  private *all(): Generator<PlacedRun> {
    for (const [sheetId, runs] of this.runs) for (const run of runs.runs()) yield { sheetId, run }
  }

  private dirtyWhere(applies: (reading: Reading) => boolean): void {
    const view = this.workbookView()
    for (const placed of this.all()) if (applies(this.reading(placed, view))) this.markDirty(placed)
  }

  /** Formulas or cells sit elsewhere now. */
  private moved(): void {
    this.version += 1
    this.readers = null
    this.extents = new Map()
  }

  private get workbook() {
    return this.runtime.univerAPI.getActiveWorkbook()?.getWorkbook()
  }

  private nameOf(sheetId: string): string {
    return this.workbook?.getSheetBySheetId(sheetId)?.getName() ?? ''
  }

  private cellsOf(sheetId: string): CellRows | undefined {
    const sheet = this.workbook?.getSheetBySheetId(sheetId)
    return sheet?.getCellMatrix().getMatrix() as CellRows | undefined
  }

  private sheetView(sheetId: string): SheetView | undefined {
    const sheet = this.workbook?.getSheetBySheetId(sheetId)
    if (!sheet) return undefined
    const matrix = sheet.getCellMatrix()
    let extent = this.extents.get(sheetId)
    if (!extent) {
      extent = { lastRow: matrix.getLength() - 1, lastColumn: sheet.getColumnCount() - 1 }
      this.extents.set(sheetId, extent)
    }
    return { id: sheetId, rows: matrix.getMatrix() as CellRows, ...extent }
  }

  private workbookView(): WorkbookView {
    const sheets = this.workbook?.getSheets() ?? []
    this.names = new Map(sheets.map((sheet) => [sheet.getSheetId(), sheet.getName()]))
    const ids = new Map([...this.names].map(([sheetId, name]) => [name.toLowerCase(), sheetId]))
    const tables = tablePlaces(this.runtime, this.state)
    const seen = JSON.stringify([...tables.values()])
    if (seen !== this.tablesSeen) {
      this.tablesSeen = seen
      this.readings = new WeakMap()
      this.readers = null
    }
    const names = new Map<string, FormulaNode>()
    if (!this.state.editJournal.definedNames.dirty) {
      for (const [name, body] of recalculableNameBodies()) {
        const node = parseFormula(body, tableReader(tables, null))
        if (node) names.set(name, node)
      }
    }
    return {
      tables,
      sheet: (name) => {
        const id = ids.get(name.toLowerCase())
        return id === undefined ? undefined : this.sheetView(id)
      },
      names,
      date1904: this.state.file.date1904 === true,
      now: () => {
        const now = new Date()
        return (now.getTime() - now.getTimezoneOffset() * 60_000) / 86_400_000 + 25_569
      },
      hidden: (sheetId) => {
        const sheet = this.workbook?.getSheetBySheetId(sheetId)
        if (!sheet) return () => 0
        const filter = this.runtime.univer
          .__getInjector()
          .get(SheetsFilterService)
          .getFilterModel(sheet.getUnitId(), sheetId)
        // In a list with a filter on, Excel takes a row hidden by hand for a filtered one.
        const list = filter && filter.filteredOutRows.size > 0 ? filter.getRange() : null
        return (row) => {
          if (sheet.isRowFiltered(row)) return 1
          if (sheet.getRowRawVisible(row)) return 0
          return list && row >= list.startRow && row <= list.endRow ? 1 : 2
        }
      },
      isSubtotal: (sheetId) => {
        const cells = this.cellsOf(sheetId)
        const runs = this.runs.get(sheetId)
        return (row, column) => {
          const run = runs?.runAt(row, column)
          if (run) return this.reading({ sheetId, run }).filtered
          const text = cells?.[row]?.[column]?.f
          return Boolean(text) && /\b(?:SUBTOTAL|AGGREGATE)\(/i.test(text!)
        }
      },
    }
  }

  private hostOf({ sheetId, run }: PlacedRun, sheet = this.sheetView(sheetId)): Host | null {
    if (!sheet) return null
    return { sheet, firstRow: run.row, lastRow: run.row + run.count - 1, column: run.column }
  }

  private reading(placed: PlacedRun, view?: WorkbookView): Reading {
    const known = this.readings.get(placed.run)
    if (known) return known
    const { run, sheetId } = placed
    const workbook = view ?? this.workbookView()
    const tables = new Set<string>()
    const node = parseFormula(run.text, tableReader(workbook.tables, run, tables))
    const functions = new Set(extractFunctionNames(run.text))
    const found = node
      ? readsOf(node, sheetId, workbook)
      : { reads: readsInText(run.text, sheetId, workbook), unknown: true }
    // The names that LET and LAMBDA give are no more than what they stand for.
    const hasOwnNames = !node || functions.has('LET') || functions.has('LAMBDA')
    const unknown =
      found.unknown &&
      (!hasOwnNames || hasUntrackedReference(run.text) || usedDefinedNames(run.text).length > 0)
    const host = this.hostOf(placed)
    const first = cellScalar(host?.sheet.rows[run.row]?.[run.column])
    const usable = hasUsableCachedValue(isError(first) ? first.code : first) && !run.stale
    noteWorkbookNumerals(run.text, first)
    const isLost = !node && namesNoTable(run.text, workbook.tables)
    const by =
      run.spilled || isLost || formulaKeepsCache(run.text, usable)
        ? 'kept'
        : node && host && !unknown && compileFormula(node, host, workbook, new Findings(false))
          ? 'app'
          : 'engine'
    const reading: Reading = {
      node,
      reads: found.reads,
      by,
      volatile: [...VOLATILE].some((name) => functions.has(name)),
      positional: [...POSITIONAL].some((name) => functions.has(name)),
      filtered: [...FILTERED].some((name) => functions.has(name)),
      unknown: unknown || functions.has('OFFSET') || functions.has('INDIRECT'),
      tables,
    }
    this.readings.set(run, reading)
    return reading
  }

  private formulaReaders(view: WorkbookView): FormulaReaders {
    if (!this.readers) {
      const all = this.all()
      const readings = function* (this: LiveFormulas) {
        for (const placed of all) yield { ...placed, reads: this.reading(placed, view).reads }
      }
      this.readers = new FormulaReaders(readings.call(this))
    }
    return this.readers
  }

  /** The formulas that are in these cells now. */
  private *dirtyFormulas(dirty: readonly ChangedCells[]) {
    for (const { sheetId, ...span } of dirty) {
      for (const [run, first, last] of this.runs.get(sheetId)?.overlapping(span) ?? []) {
        yield [{ sheetId, run }, first, last] as const
      }
    }
  }

  /**
   * The formulas whose results the save writes: those the changed cells reach
   * and those written into them. Nothing is calculated here.
   */
  toSave(changed: readonly ChangedCells[]): { placed: PlacedRun; by: Reading['by'] }[] {
    const view = this.workbookView()
    const always = [...this.all()].filter((placed) => {
      const { by, volatile, unknown } = this.reading(placed, view)
      return placed.run.stale || volatile || (unknown && by !== 'kept')
    })
    const dirty = this.dirtyFormulas([
      ...changed,
      ...always.map(({ sheetId, run }) => ({ sheetId, ...spanOf(run) })),
    ])
    const reached = reachedFormulas(this.formulaReaders(view), changed, dirty, () => true)
    return [...reached.values()].flatMap(({ sheetId, run, rows }) =>
      rows.spans.map(([first, last]) => ({
        placed: { sheetId, run: partOfRun(run, first, last) },
        by: this.reading({ sheetId, run }, view).by,
      })),
    )
  }

  // ------------------------------------------------------------ calculating

  private schedule(anyway = false): void {
    if (this.closed || this.timer !== null || this.underWay) return
    if (!anyway && isManualCalculation(this.runtime)) return
    // After the command that wrote: it may write more.
    this.timer = setTimeout(() => {
      this.timer = null
      void this.calculate()
    }, 0)
  }

  private async calculate(): Promise<void> {
    this.began = performance.now()
    this.told = false
    try {
      while (this.changed.length > 0 || this.dirty.length > 0) {
        this.until = performance.now() + FIRST_SLICE_MS
        try {
          await this.pass()
        } catch (error) {
          // `touch` has put what was under way back on the list.
          if (error !== MOVED) throw error
        }
      }
    } catch (error) {
      if (error !== CLOSED) throw error
    } finally {
      this.underWay = null
      if (this.told) this.events.onProgress(null)
    }
  }

  /** Lets input and painting go first. `left`: formulas still to calculate. */
  private async rest(left?: number): Promise<void> {
    const { version } = this
    if (left !== undefined && performance.now() - this.began > QUIET_MS) {
      this.told = true
      this.events.onProgress(left)
    }
    await breathe()
    this.checkStill(version)
    this.until = performance.now() + SLICE_MS
  }

  private checkStill(version: number): void {
    if (this.closed) throw CLOSED
    if (this.version !== version) throw MOVED
  }

  /** One calculation of what changed since the last. */
  private async pass(): Promise<void> {
    const view = this.workbookView()
    const { changed, dirty } = this
    this.changed = []
    this.dirty = []
    // What reads cells its text does not name may read any that changed.
    const unknown = [...this.all()]
      .filter((placed) => {
        const reading = this.reading(placed, view)
        return reading.unknown && reading.by !== 'kept'
      })
      .map(({ sheetId, run }) => ({ sheetId, ...spanOf(run) }))
    const reached = reachedFormulas(
      this.formulaReaders(view),
      changed,
      this.dirtyFormulas([...dirty, ...unknown]),
      (placed) => this.reading(placed, view).by !== 'kept',
    )
    this.underWay = [...changed, ...dirty, ...unknown]
    let left = 0
    let kept = 0
    for (const { sheetId, run, rows } of reached.values()) {
      const { by } = this.reading({ sheetId, run }, view)
      for (const [startRow, endRow] of rows.spans) {
        if (by === 'kept') kept += endRow - startRow + 1
        else left += endRow - startRow + 1
        this.underWay.push({ sheetId, ...spanOf(partOfRun(run, startRow, endRow)) })
      }
    }
    const findings = new Findings(false)
    for (const { formulas: members, entangled } of inOrder(reached)) {
      const formulas = members.filter((entry) => this.reading(entry, view).by !== 'kept')
      if (formulas.length === 0) continue
      const results: CellResult[] = []
      try {
        if (entangled) await this.entangled(formulas, view, results, left)
        else kept += await this.oneByOne(formulas[0]!, view, findings, results, left)
      } finally {
        this.publish(results)
      }
      for (const { rows } of formulas) {
        for (const [first, last] of rows.spans) left -= last - first + 1
      }
    }
    if (kept > 0) this.events.onKept(kept)
  }

  /** Gives how many cells keep what they had, as nobody can calculate them. */
  private async oneByOne(
    entry: Reached,
    view: WorkbookView,
    findings: Findings,
    results: CellResult[],
    left: number,
  ): Promise<number> {
    const { sheetId, run, rows } = entry
    const evaluate = this.compiled(entry, view, findings)
    const cells = this.cellsOf(sheetId)
    if (!cells) return 0
    const forEngine: number[] = []
    let done = 0
    // How many cells go between two looks at the clock: fewer once one takes long.
    let stride = 256
    let next = stride
    for (const [first, last] of rows.spans) {
      const written = resultsIn(sheetId, run.column, results)
      for (let row = first; row <= last; row += 1) {
        const value = evaluate ? valueOrUnsure(evaluate, row) : undefined
        if (value === undefined) forEngine.push(row)
        else {
          done += 1
          if (write(cells, row, run.column, value)) written(row)
        }
        if (done + forEngine.length < next) continue
        const past = performance.now() - this.until
        if (past > SLICE_MS && stride > 1) stride >>= 1
        next += stride
        if (past > 0) await this.rest(left - done)
      }
    }
    if (forEngine.length === 0) return 0
    if (this.isBeyondEngine(entry)) return forEngine.length
    const written = resultsIn(sheetId, run.column, results)
    let kept = 0
    let size = this.cellsRead(this.reading(entry, view).reads) < MANY_CELLS ? 16 : 1
    for (let at = 0; at < forEngine.length;) {
      const batch = forEngine.slice(at, at + size)
      const start = performance.now()
      const values = await this.fromEngine(entry, view, batch)
      for (const [index, row] of batch.entries()) {
        const value = values[index]
        if (value === undefined) kept += 1
        else if (write(cells, row, run.column, value)) written(row)
      }
      at += batch.length
      // As many next time as fit into one slice.
      const spent = Math.max(0.1, performance.now() - start)
      size = Math.max(1, Math.min(size * 4, Math.floor((batch.length * SLICE_MS) / spent)))
      if (performance.now() > this.until) await this.rest(left - done - at)
    }
    return kept
  }

  private compiled(entry: Reached, view: WorkbookView, findings: Findings): Evaluate | null {
    const { node, by } = this.reading(entry, view)
    const host = this.hostOf(entry)
    return node && host && by === 'app' ? compileFormula(node, host, view, findings) : null
  }

  /** What Univer's engine makes of the formula in these rows; undefined: the cell keeps its result. */
  private async fromEngine(
    entry: Reached,
    view: WorkbookView,
    rows: readonly number[],
  ): Promise<(Scalar | undefined)[]> {
    const { sheetId, run } = entry
    const { column } = run
    const unitId = this.workbook?.getUnitId()
    if (unitId === undefined) return []
    const { version } = this
    // The engine does one thing at a time.
    while (!formulaEngineIdle(this.runtime)) {
      await new Promise((resolve) => setTimeout(resolve, ENGINE_POLL_MS))
      this.checkStill(version)
    }
    const injector = this.runtime.univer.__getInjector()
    const formulas = Object.fromEntries(
      rows.map((row) => [row, { [column]: [runTextAt(run, row)] }]),
    )
    const answer = await injector
      .get(ICalculateFormulaService)
      .executeFormulas(
        { [unitId]: { [sheetId]: formulas } },
        injector.get(FormulaDataModel).getHiddenRowsFiltered(),
      )
    const cells = this.cellsOf(sheetId)
    return rows.map((row) => {
      const found: unknown = answer[unitId]?.[sheetId]?.[row]?.[column]?.[0]?.value
      // It gives up on some formulas without a word of it.
      if (found === null || found === undefined) return undefined
      const value = engineScalar(Array.isArray(found) ? found[0]?.[0] : found)
      // A function it does not have: the result the file came with is better.
      const before = cellScalar(cells?.[row]?.[column])
      return value === FormulaError.NAME && before !== null && !isError(before) ? undefined : value
    })
  }

  /** Formulas that read one another (running totals): every cell after those it reads. */
  private async entangled(
    formulas: readonly Reached[],
    view: WorkbookView,
    results: CellResult[],
    left: number,
  ): Promise<void> {
    const members = formulas.map((entry): Member => {
      const { run, rows, sheetId } = entry
      const marks = new Uint8Array(run.count)
      for (const [first, last] of rows.spans) marks.fill(TO_DO, first - run.row, last - run.row + 1)
      return {
        entry,
        marks,
        first: marks.indexOf(TO_DO),
        evaluate: this.compiled(entry, view, new Findings(true)),
        cells: this.cellsOf(sheetId)!,
        written: resultsIn(sheetId, run.column, results),
        reads: [],
      }
    })
    for (const member of members) {
      for (const { sheetId, range } of this.reading(member.entry, view).reads) {
        for (const from of members) {
          const { column } = from.entry.run
          const read = column >= (range.startColumn ?? 0) && column <= (range.endColumn ?? Infinity)
          if (from.entry.sheetId === sheetId && read) member.reads.push({ from, range })
        }
      }
    }
    const topRow = lowestOf(members.map(({ entry }) => entry.run.row))
    const bottom = highestOf(members.map(({ entry }) => entry.run.row + entry.run.count - 1))
    let done = 0
    for (let row = topRow; row <= bottom; row += 1) {
      for (const start of members) {
        if (start.marks[row - start.entry.run.row] !== TO_DO) continue
        const path: (readonly [Member, number])[] = [[start, row]]
        while (path.length > 0) {
          const [member, line] = path.at(-1)!
          const { entry, marks } = member
          const at = line - entry.run.row
          marks[at] = WAITS
          const needed = unfinishedFor(member, line)
          if (needed) {
            const [other, otherLine] = needed
            // Formulas in a circle have no result: the cells stay as they are.
            if (other.marks[otherLine - other.entry.run.row] === WAITS) return
            path.push(needed)
            continue
          }
          const value =
            (member.evaluate ? valueOrUnsure(member.evaluate, line) : undefined) ??
            (await this.fromEngine(entry, view, [line]))[0]
          if (value !== undefined && write(member.cells, line, entry.run.column, value)) {
            member.written(line)
          }
          marks[at] = DONE
          done += 1
          while (marks[member.first] === DONE || marks[member.first] === NOT_REACHED) {
            member.first += 1
          }
          path.pop()
        }
      }
      if ((row & 63) === 0 && performance.now() > this.until) await this.rest(left - done)
    }
  }

  private publish(results: readonly CellResult[]): void {
    const changed = results.filter(({ range }) => range.startRow <= range.endRow)
    if (changed.length === 0) return
    const unitId = this.workbook?.getUnitId()
    this.runtime.univerAPI.syncExecuteCommand(RESULTS_MUTATION, { unitId, results: changed })
    for (const { sheetId, range } of changed) this.events.onResults(sheetId, range)
    forceRepaintActiveSheet(this.runtime)
  }
}

/// Marks of a cell among formulas that read one another.
const NOT_REACHED = 0
const TO_DO = 1
const WAITS = 2
const DONE = 3

interface Member {
  readonly entry: Reached
  /** By row of the stretch. */
  readonly marks: Uint8Array
  /** No row above this one is left to do. */
  first: number
  readonly evaluate: Evaluate | null
  readonly cells: CellRows
  readonly written: (row: number) => void
  readonly reads: { readonly from: Member; readonly range: RangeNode }[]
}

/** A cell the formula in the row reads that is not calculated yet. */
function unfinishedFor({ entry, reads }: Member, row: number): readonly [Member, number] | null {
  const down = row - entry.run.row
  for (const { from, range } of reads) {
    const start = (range.startRow ?? 0) + (range.startMoves ? down : 0)
    const end = range.endRow === null ? Infinity : range.endRow + (range.endMoves ? down : 0)
    const top = from.entry.run.row
    const last = Math.min(Math.max(start, end) - top, from.marks.length - 1)
    for (let at = Math.max(Math.min(start, end) - top, from.first); at <= last; at += 1) {
      if (from.marks[at] === TO_DO || from.marks[at] === WAITS) return [from, at + top]
    }
  }
  return null
}

interface CellResult {
  readonly sheetId: string
  readonly range: IRange
}

/** Collects the rows of a column that get another result, as the range they span. */
function resultsIn(sheetId: string, column: number, results: CellResult[]): (row: number) => void {
  const range = { startRow: Infinity, endRow: -1, startColumn: column, endColumn: column }
  results.push({ sheetId, range })
  return (row) => {
    if (row < range.startRow) range.startRow = row
    if (row > range.endRow) range.endRow = row
  }
}

/** undefined: only the engine may know. */
function valueOrUnsure(evaluate: Evaluate, row: number): Scalar | undefined {
  try {
    return evaluate(row)
  } catch (error) {
    if (error !== UNSURE) throw error
    return undefined
  }
}

/** A result of Univer's engine, which leaves digits past the 15th behind. */
function engineScalar(value: unknown): Scalar {
  if (typeof value === 'number') return digits15(value)
  if (typeof value === 'boolean') return value
  return typeof value === 'string' ? (formulaError(value) ?? value) : 0
}

/** Puts a result into its cell; whether it is another than before. */
function write(cells: CellRows, row: number, column: number, value: Scalar): boolean {
  const cell = ((cells[row] ??= {})[column] ??= {})
  if (cellScalar(cell) === value && cell.v !== undefined) return false
  delete cell.p
  if (typeof value === 'number') {
    cell.v = value
    cell.t = CellValueType.NUMBER
  } else if (typeof value === 'boolean') {
    cell.v = value ? 1 : 0
    cell.t = CellValueType.BOOLEAN
  } else {
    cell.v = isError(value) ? value.code : value
    cell.t = CellValueType.STRING
  }
  return true
}

/** The parts of Univer that go with it, once per window. */
export function installLiveFormulas(runtime: UniverRuntime): { dispose(): void } {
  const injector = runtime.univer.__getInjector()
  const results = injector.get(ICommandService).registerCommand({
    id: RESULTS_MUTATION,
    type: CommandType.MUTATION,
    handler: () => true,
  })
  injector.get(IActiveDirtyManagerService).register(RESULTS_MUTATION, {
    commandId: RESULTS_MUTATION,
    getDirtyData: (command) => {
      const { unitId, results: written } = command.params as {
        unitId: string
        results: { sheetId: string; range: IRange }[]
      }
      return { dirtyRanges: written.map(({ sheetId, range }) => ({ unitId, sheetId, range })) }
    },
  })
  return {
    dispose() {
      results.dispose()
    },
  }
}
