/**
 * Formats, clears, sorts, moves and new content over a great many cells.
 *
 * Univer makes an object for every cell of the selection and another for the
 * undo, the journal did so too, and the save wrote each cell for itself: making
 * a column of half a million rows bold took half a minute and a gigabyte. In a
 * workbook too large for that, such a command is one change here. It goes over
 * the cells once, is one entry in the journal (`recordRangeStyle`,
 * `recordBulkConstantFill`, `reorder-rows`), and its undo keeps what stood in
 * the cells as stretches of rows.
 */
import {
  CellValueType,
  CommandType,
  ICommandService,
  IUndoRedoService,
  IUniverInstanceService,
  RANGE_TYPE,
  sequenceExecute,
  Tools,
  type ICellData,
  type ICommand,
  type IMutationInfo,
  type IRange,
  type IStyleData,
  type Nullable,
  type Styles,
  type Workbook,
  type Worksheet,
} from '@univerjs/core'
import { SetFormulaCalculationStartMutation } from '@univerjs/engine-formula'
import { SetNumfmtCommand } from '@univerjs/sheets-numfmt'
import { DataValidationCacheService } from '@univerjs/sheets-data-validation'
import { SortRangeCommand } from '@univerjs/sheets-sort'
import {
  ClearSelectionAllCommand,
  ClearSelectionContentCommand,
  ClearSelectionFormatCommand,
  getSheetCommandTarget,
  ReorderRangeCommand,
  SetRangeValuesCommand,
  SetRangeValuesMutation,
  SetStyleCommand,
  SheetInterceptorService,
  SheetsSelectionsService,
} from '@univerjs/sheets'
import {
  ConditionalFormattingRuleModel,
  ConditionalFormattingViewModel,
} from '@univerjs/preset-sheets-conditional-formatting'
import { offsetFormulaRefs } from '@genoffice/xlsx-gateway/domain/formula-shift'

import {
  journalEntriesInRange,
  plainCellValue,
  recordBulkConstantFill,
  recordRangeStyle,
  recordSetRangeValues,
  recordStructuralOp,
  removeStructuralOp,
  restoreJournalCells,
  toNeutralStyle,
  undoBulkConstantFills,
  undoRangeStyles,
  valueIn,
  type BulkConstantFillRecord,
  type JournalEntry,
  type RangeContent,
  type RangeStyleRecord,
  type StructuralJournalOp,
  type ValueGrid,
} from './edit-journal'
import { UNDO_WIDE_EDIT_MUTATION, WIDE_EDIT_MUTATION } from './app-constants'
import {
  NO_CELL,
  restyle,
  Stretches,
  type RestyledCells,
  type Rows,
  type Stretch,
  type StyleRef,
} from './cell-restyle'
import { runTextAt, spanOf, type CellSpan, type FormulaRun } from './formula-runs'
import { linksIn, moveLinks, putLinks, type CellLink } from './moved-links'
import { movingCells, shifted, type CellMove } from './moved-cells'
import { sortedRows } from './sort-order'
import { relayTables, tableBandsIn } from './table-bands'
import { journalSuppression, type LazyWorkbookState, type UniverRuntime } from './univer-state'
import { forceRepaintActiveSheet } from './univer-sync'

/// Up to here Univer's own commands are quick, and nothing changes for them.
export const WIDE_CELLS = 20_000

interface StyleChange {
  readonly kind: 'style'
  readonly spans: readonly CellSpan[]
  /** null: back to the default format. */
  readonly style: IStyleData | null
  /** The spans are whole columns: their blank cells show the column's format. */
  readonly columns: boolean
}
interface ClearChange {
  readonly kind: 'clear'
  readonly spans: readonly CellSpan[]
}
interface SortChange {
  readonly kind: 'sort'
  readonly span: CellSpan
  /** For each row of the span, the row its cells came from. */
  readonly from: readonly number[]
}
/** Content for ranges, or formats in place of the ones their cells have, or both. */
export interface WriteChange {
  readonly kind: 'write'
  /** The cells it is about; no two share one. */
  readonly areas: readonly CellSpan[]
  /** Ranges in the areas that share no cell. Only live formulas keep a formula. */
  readonly contents: readonly Content[]
  /** null: the default format. */
  readonly formats: readonly (CellSpan & { readonly style: IStyleData | null })[]
  /** Cells whose text has formats of its own, on top of `contents`. */
  readonly rich: readonly (readonly [row: number, column: number, cell: ICellData])[]
}
type Content = Omit<RangeContent, 'sheetId'>
/** Cells that go elsewhere with all they have (moved-cells.ts). */
export interface MoveChange {
  readonly kind: 'move'
  readonly move: CellMove
  readonly toSheetId: string
  /** The moving cells, as far as they hold anything. */
  readonly cells: CellSpan | null
  /** The cells that change on the sheet they leave and on the other one; no two share one. */
  readonly areas: readonly CellSpan[]
  readonly toAreas: readonly CellSpan[]
  /** Formats of the cells that were inserted. */
  readonly formats: readonly (CellSpan & { readonly style: IStyleData })[]
}
type WideChange = StyleChange | ClearChange | SortChange | WriteChange | MoveChange

interface StyleBefore extends RestyledCells {
  readonly kind: 'style'
  readonly recorded: readonly RangeStyleRecord[]
  readonly columnOps: readonly StructuralJournalOp[]
}
interface ClearBefore {
  readonly kind: 'clear'
  readonly cells: readonly TakenColumn[]
  readonly recorded: readonly BulkConstantFillRecord[]
}
interface WriteBefore {
  readonly kind: 'write'
  readonly taken: TakenCells
  /** The cells that got content. */
  readonly written: readonly CellSpan[]
  readonly recorded: readonly BulkConstantFillRecord[]
  readonly formats: readonly RangeStyleRecord[]
  /** The styles the cells name, once the workbook was saved and has others. */
  readonly styles?: Readonly<Record<string, unknown>>
}
interface SortBefore {
  readonly kind: 'sort'
}
interface MoveBefore {
  readonly kind: 'move'
  readonly sheets: readonly MovedSheet[]
  readonly rewritten: readonly BulkConstantFillRecord[]
  readonly styles?: Readonly<Record<string, unknown>>
}
type Before = StyleBefore | ClearBefore | WriteBefore | SortBefore | MoveBefore

/** What a move changed on one sheet. */
interface MovedSheet {
  readonly sheetId: string
  readonly areas: readonly CellSpan[]
  readonly taken: TakenCells
  readonly entries: readonly JournalEntry[]
  readonly links: readonly CellLink[]
  readonly recorded: JournaledCells
}
interface JournaledCells {
  readonly contents: readonly BulkConstantFillRecord[]
  readonly formats: readonly RangeStyleRecord[]
}

/** Cells as they stood, by row. */
interface TakenColumn {
  readonly column: number
  readonly rows: number[]
  readonly cells: ICellData[]
}
interface TakenCells {
  readonly cells: readonly TakenColumn[]
  readonly blank: readonly Stretch<typeof NO_CELL>[]
}

/** One change, shared by the undo and the redo of its step. */
export interface WideEdit {
  readonly change: WideChange
  /** What it did away with; anew each time it is made. */
  before?: Before
  /** It was saved since: undoing it is an edit of its own. */
  saved?: boolean
  /** The grid held every cell of the range. */
  complete: boolean
}

export interface WideEditParams {
  readonly unitId: string
  readonly subUnitId: string
  readonly edit: WideEdit
}

export interface WideEditContext {
  readonly runtime: UniverRuntime
  readonly lazyWorkbookRef: { readonly current: LazyWorkbookState | null }
  /** The journal changed; `stale`: a sheet whose window in the grid may show what was undone. */
  readonly onEdited: (stale: string | null) => void
  /** Cells got other content. */
  readonly onContent: (sheetId: string, range: CellSpan) => void
  /** Cells to sort belong to an array formula. */
  readonly onArrayFormula: () => void
  /** Cells went elsewhere. */
  readonly onMoved: (fromId: string, from: CellSpan, toId: string, to: CellSpan) => void
}

interface Target {
  readonly state: LazyWorkbookState
  readonly workbook: Workbook
  readonly sheet: Worksheet
  readonly unitId: string
  readonly sheetId: string
  readonly styles: Styles
  readonly rows: Rows
}

export const cellsIn = (span: CellSpan): number =>
  (span.endRow - span.startRow + 1) * (span.endColumn - span.startColumn + 1)

const NOTHING = { v: null, p: null, f: null, si: null, custom: null } as unknown as ICellData

/** The cells of a range that it has something for. */
function writtenSpans(content: Content): CellSpan[] {
  const { startRow, endRow, startColumn, endColumn, values } = content
  if (!values?.cells.includes(undefined)) return [{ startRow, endRow, startColumn, endColumn }]
  const spans: CellSpan[] = []
  for (let column = startColumn; column <= endColumn; column += 1) {
    let first = -1
    for (let row = startRow; row <= endRow + 1; row += 1) {
      const written = row <= endRow && valueIn(content, row, column) !== undefined
      if (written && first < 0) first = row
      if (written || first < 0) continue
      spans.push({ startRow: first, endRow: row - 1, startColumn: column, endColumn: column })
      first = -1
    }
  }
  return spans
}

/** The formulas of a range, column by column. */
function runsOf({ startRow, endRow, startColumn, endColumn, formula }: Content): FormulaRun[] {
  if (formula === undefined) return []
  const count = endRow - startRow + 1
  return Array.from({ length: endColumn - startColumn + 1 }, (_column, right) => ({
    column: startColumn + right,
    row: startRow,
    count,
    text: offsetFormulaRefs(formula, 0, right),
  }))
}

const formulaCells = (runs: readonly FormulaRun[]): Rows => {
  const cells: Rows = {}
  for (const run of runs) {
    for (let row = run.row; row < run.row + run.count; row += 1) {
      ;(cells[row] ??= {})[run.column] = { f: runTextAt(run, row) }
    }
  }
  return cells
}

/** Gives a cell another value, and leaves its format. */
function putValue(cell: ICellData, value: RangeContent['value']): ICellData {
  delete cell.p
  delete cell.custom
  delete cell.v
  delete cell.t
  if (value === null) return cell
  cell.v = typeof value === 'boolean' ? Number(value) : value
  cell.t =
    typeof value === 'boolean'
      ? CellValueType.BOOLEAN
      : typeof value === 'number'
        ? CellValueType.NUMBER
        : CellValueType.STRING
  return cell
}

/** The change of a format back to what a cell had, as far as `given` touched it. */
function formatBack(
  had: Nullable<IStyleData>,
  given: IStyleData | null,
): {
  style?: NonNullable<ReturnType<typeof toNeutralStyle>>
  styleReset?: true
} {
  const old = (had ?? {}) as Record<string, unknown>
  const back: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(given ?? {})) {
    if (key !== 'bd' || !value) back[key] = old[key] ?? null
    else {
      const edges = (old.bd ?? {}) as Record<string, unknown>
      back.bd = Object.fromEntries(Object.keys(value).map((edge) => [edge, edges[edge] ?? null]))
    }
  }
  // The file has no way to say "no font of its own" but the default format.
  const unnamed = ['ff', 'fs', 'ht', 'vt', 'tb'].some((key) => back[key] === null)
  const reset = given === null || unnamed
  const style = toNeutralStyle(reset ? old : back)
  return {
    ...(style === undefined ? {} : { style }),
    ...(reset || style === undefined ? { styleReset: true } : {}),
  }
}

/** Mutations that go with a change, in the order they are made and taken back. */
export interface StepMutations {
  readonly redos: readonly IMutationInfo[]
  readonly undos: readonly IMutationInfo[]
}

export interface WideEdits {
  /**
   * Gives cells other content or formats as one step to undo. `first` is made
   * before it and `then` after it.
   */
  write(
    at: { readonly unitId: string; readonly sheetId: string },
    change: Omit<WriteChange, 'kind'>,
    also?: { readonly first?: StepMutations; readonly then?: StepMutations },
  ): boolean
  /**
   * Puts the rows of a span into another order (`from`: for each of them, the
   * row its cells came from) and empties the last `blank` of them, as one step.
   */
  rearrange(
    at: { readonly unitId: string; readonly sheetId: string },
    span: CellSpan,
    from: readonly number[],
    blank: number,
  ): boolean
  /** Tells what goes by the content of cells, as conditional formats do, that some have another. */
  contentChanged(sheetId: string, span: CellSpan): void
  /** Moves cells as one step, with what Univer's plugins do about it. */
  move(
    at: { readonly unitId: string; readonly sheetId: string },
    change: Omit<MoveChange, 'kind'>,
    also: { readonly first: StepMutations; readonly then: StepMutations },
  ): boolean
  dispose(): void
}

export function installWideEdits(ctx: WideEditContext): WideEdits {
  const { runtime } = ctx
  const injector = runtime.univer.__getInjector()
  const commands = injector.get(ICommandService)
  const interceptors = injector.get(SheetInterceptorService)
  const instances = injector.get(IUniverInstanceService)

  const targetOf = (unitId: string, sheetId: string): Target | null => {
    const state = ctx.lazyWorkbookRef.current
    if (!state || unitId !== `file-${state.file.sha256}`) return null
    const workbook = instances.getUnit<Workbook>(unitId)
    const sheet = workbook?.getSheetBySheetId(sheetId)
    if (!workbook || !sheet) return null
    const rows = sheet.getCellMatrix().getMatrix() as Rows
    return { state, workbook, sheet, unitId, sheetId, styles: workbook.getStyles(), rows }
  }

  // ------------------------------------------------------------- the format

  const makeStyle = (target: Target, change: StyleChange): StyleBefore => {
    const { state, sheetId } = target
    const before = restyle(target.styles, target.sheet, change)
    const { style: given, columns, spans } = change
    const style = given === null ? undefined : toNeutralStyle(given as Record<string, unknown>)
    const recorded: RangeStyleRecord[] = []
    const columnOps: StructuralJournalOp[] = []
    if (given === null || style) {
      for (const span of spans) {
        recorded.push(
          recordRangeStyle(state.editJournal, {
            sheetId,
            ...span,
            ...(given === null ? { styleReset: true } : { style: style! }),
            ...(columns ? { wholeColumns: true } : {}),
          }),
        )
        if (!columns || !style) continue
        const op: StructuralJournalOp = {
          kind: 'set-col-style',
          start: span.startColumn,
          end: span.endColumn,
          style,
        }
        recordStructuralOp(state.editJournal, sheetId, op)
        columnOps.push(op)
      }
    }
    for (const span of spans) relayTables(runtime, state, sheetId, span)
    return { kind: 'style', ...before, recorded, columnOps }
  }

  const undoStyle = (target: Target, edit: WideEdit, before: StyleBefore): void => {
    const { state, sheet, sheetId, rows, styles } = target
    const change = edit.change as StyleChange
    const matrix = sheet.getCellMatrix()
    // A style of the old session is an object, which the new one has to name.
    const named = new Map<StyleRef, string | undefined>()
    const nameOf = (style: StyleRef): string | undefined => {
      if (typeof style !== 'object') return style
      if (!named.has(style)) named.set(style, styles.setValue(style) ?? undefined)
      return named.get(style)
    }
    for (const { row, column, count, what } of before.styles) {
      const style = what === NO_CELL ? undefined : nameOf(what)
      for (let at = row; at < row + count; at += 1) {
        const cell = rows[at]?.[column]
        if (what === NO_CELL) matrix.realDeleteValue(at, column)
        else if (style === undefined) delete cell?.s
        else if (cell) cell.s = style
        // Its row was deleted and came back, without the cells that had nothing.
        else matrix.setValue(at, column, { s: style })
      }
    }
    for (const [row, column, cell] of before.rich) {
      matrix.setValue(row, column, Tools.deepClone(cell))
    }
    const manager = sheet.getColumnManager()
    for (const [column, style] of before.columns) manager.getColumnOrCreate(column).s = style
    if (!edit.saved) {
      undoRangeStyles(state.editJournal, before.recorded)
      for (const op of before.columnOps) removeStructuralOp(state.editJournal, sheetId, op)
      return
    }
    const styleOf = (what: StyleRef | typeof NO_CELL): Nullable<IStyleData> =>
      typeof what === 'string' ? styles.get(what) : what
    // A blank cell the file got since then has the format as its own there.
    for (const [column, had] of before.columns) {
      for (const span of change.spans) {
        if (column < span.startColumn || column > span.endColumn) continue
        recordRangeStyle(state.editJournal, {
          sheetId,
          ...{ ...span, startColumn: column, endColumn: column },
          ...formatBack(styleOf(had), change.style),
          wholeColumns: true,
        })
      }
    }
    for (const { row, column, count, what } of before.styles) {
      recordRangeStyle(state.editJournal, {
        sheetId,
        startRow: row,
        endRow: row + count - 1,
        startColumn: column,
        endColumn: column,
        ...formatBack(styleOf(what), change.style),
      })
    }
    for (const [row, column, cell] of before.rich) {
      recordSetRangeValues(state.editJournal, sheetId, { [row]: { [column]: cell } })
    }
    for (const [column, had] of before.columns) {
      const { style } = formatBack(styleOf(had), change.style)
      if (!style) continue
      const op = { kind: 'set-col-style' as const, start: column, end: column, style }
      recordStructuralOp(state.editJournal, sheetId, op)
    }
  }

  // ------------------------------------------------------------ the content

  /// Univer's engine and its plugins have to be told of formulas of its own.
  const writeQuietly = (target: Target, cellValue: Rows): void => {
    if (Object.keys(cellValue).length === 0) return
    const suppressed = journalSuppression.active
    journalSuppression.active = true
    try {
      commands.syncExecuteCommand(SetRangeValuesMutation.id, {
        unitId: target.unitId,
        subUnitId: target.sheetId,
        cellValue,
      })
    } finally {
      journalSuppression.active = suppressed
    }
  }

  const makeClear = (target: Target, { spans }: ClearChange): ClearBefore => {
    const { state, sheet, sheetId, rows } = target
    const matrix = sheet.getCellMatrix()
    const kept = new Map<number, TakenColumn>()
    const formulas: Rows = {}
    for (const { startRow, endRow, startColumn, endColumn } of spans) {
      for (let row = startRow; row <= endRow; row += 1) {
        const cells = rows[row]
        if (!cells) continue
        for (let column = startColumn; column <= endColumn; column += 1) {
          const cell = cells[column]
          if (!cell) continue
          const { v, p, f, si, custom } = cell
          if ((v ?? p ?? f ?? si ?? custom ?? null) === null) continue
          let list = kept.get(column)
          if (!list) kept.set(column, (list = { column, rows: [], cells: [] }))
          list.rows.push(row)
          if (f || si) {
            list.cells.push({ ...cell })
            const nothing = { v: null, p: null, f: null, si: null, custom: null }
            ;(formulas[row] ??= {})[column] = nothing as unknown as ICellData
            continue
          }
          list.cells.push(cell)
          if (cell.s) cells[column] = { s: cell.s }
          else matrix.realDeleteValue(row, column)
        }
      }
    }
    writeQuietly(target, formulas)
    const recorded = spans.map((span) =>
      recordBulkConstantFill(state.editJournal, { sheetId, ...span, value: null }),
    )
    return { kind: 'clear', cells: [...kept.values()], recorded }
  }

  const undoClear = (target: Target, edit: WideEdit, before: ClearBefore): void => {
    const { state, sheet, sheetId, rows } = target
    const matrix = sheet.getCellMatrix()
    const formulas: Rows = {}
    for (const { column, rows: at, cells } of before.cells) {
      const written: Rows = {}
      cells.forEach((cell, index) => {
        const row = at[index]!
        const { s: _style, ...content } = cell
        if (cell.f || cell.si) (formulas[row] ??= {})[column] = content
        else {
          // The cell got its format from somewhere else if it was saved since.
          const s = rows[row]?.[column]?.s
          matrix.setValue(row, column, edit.saved ? { ...content, ...(s ? { s } : {}) } : cell)
        }
        if (edit.saved) written[row] = { [column]: content }
      })
      if (edit.saved) recordSetRangeValues(state.editJournal, sheetId, written)
    }
    writeQuietly(target, formulas)
    if (edit.saved) return
    undoBulkConstantFills(state.editJournal, before.recorded)
  }

  // ------------------------------------------------------------- new content

  /// Keeps the cells of some ranges as they are; the grid goes on with copies.
  const takeCells = ({ rows }: Target, areas: readonly CellSpan[]): TakenCells => {
    const cells: TakenColumn[] = []
    const blank = new Stretches<typeof NO_CELL>()
    for (const { startRow, endRow, startColumn, endColumn } of areas) {
      for (let column = startColumn; column <= endColumn; column += 1) {
        const taken: TakenColumn = { column, rows: [], cells: [] }
        cells.push(taken)
        for (let row = startRow; row <= endRow; row += 1) {
          const cell = rows[row]?.[column]
          if (!cell) blank.add(row, column, NO_CELL)
          else {
            taken.rows.push(row)
            // Univer changes the ones its engine calculates itself, in place.
            if (cell.f || cell.si) taken.cells.push({ ...cell })
            else {
              taken.cells.push(cell)
              rows[row]![column] = { ...cell }
            }
          }
        }
      }
    }
    return { cells, blank: blank.all }
  }

  /// Puts taken cells back; `styles`: what their formats were called when they were taken.
  const putBack = (
    target: Target,
    { cells: columns, blank }: TakenCells,
    names: Readonly<Record<string, unknown>> | undefined,
  ): void => {
    const { sheet, styles } = target
    const matrix = sheet.getCellMatrix()
    const named = new Map<string, string | undefined>()
    const nameOf = (style: string): string | undefined => {
      if (!names) return style
      if (!named.has(style)) {
        named.set(style, styles.setValue(names[style] as IStyleData) ?? undefined)
      }
      return named.get(style)
    }
    const formulas: Rows = {}
    for (const { column, rows: at, cells } of columns) {
      cells.forEach((cell, index) => {
        const row = at[index]!
        const s = typeof cell.s === 'string' ? nameOf(cell.s) : cell.s
        const { s: _style, ...content } = cell
        if (cell.f || cell.si) {
          ;(formulas[row] ??= {})[column] = content
          matrix.setValue(row, column, s ? { s } : {})
        } else if (s === cell.s) matrix.setValue(row, column, cell)
        else matrix.setValue(row, column, s ? { ...content, s } : content)
      })
    }
    for (const { row, column, count } of blank) {
      for (let at = row; at < row + count; at += 1) matrix.realDeleteValue(at, column)
    }
    writeQuietly(target, formulas)
  }

  const makeWrite = (target: Target, change: WriteChange): WriteBefore => {
    const { state, sheet, sheetId, rows, styles } = target
    const { areas, contents, formats, rich } = change
    const matrix = sheet.getCellMatrix()
    const taken = takeCells(target, areas)
    const written = contents.flatMap(writtenSpans)
    const formulas: Rows = {}
    for (const { startRow, endRow, startColumn, endColumn } of written) {
      for (let row = startRow; row <= endRow; row += 1) {
        for (let column = startColumn; column <= endColumn; column += 1) {
          const cell = rows[row]?.[column]
          if (cell?.f || cell?.si) (formulas[row] ??= {})[column] = NOTHING
        }
      }
    }
    writeQuietly(target, formulas)
    for (const content of contents) {
      const { startRow, endRow, startColumn, endColumn, formula } = content
      for (let row = startRow; row <= endRow; row += 1) {
        for (let column = startColumn; column <= endColumn; column += 1) {
          const value = formula === undefined ? valueIn(content, row, column) : null
          if (value === undefined) continue
          const now = rows[row]?.[column]
          if (now) putValue(now, value)
          else if (value !== null || formula !== undefined) {
            matrix.setValue(row, column, putValue({}, value))
          }
        }
      }
    }
    for (const [row, column, { p, v }] of rich) {
      const s = rows[row]?.[column]?.s
      matrix.setValue(row, column, { p: Tools.deepClone(p), v, ...(s ? { s } : {}) })
    }
    const names = formats.map(({ style }) => (style === null ? undefined : styles.setValue(style)))
    formats.forEach(({ startRow, endRow, startColumn, endColumn }, at) => {
      const s = names[at]
      for (let row = startRow; row <= endRow; row += 1) {
        for (let column = startColumn; column <= endColumn; column += 1) {
          const cell = rows[row]?.[column]
          if (!cell) {
            if (s) matrix.setValue(row, column, { s })
          } else if (s) cell.s = s
          else delete cell.s
        }
      }
    })
    const { editJournal } = state
    const recorded = contents.map((content) =>
      recordBulkConstantFill(editJournal, { sheetId, ...content }),
    )
    const restyled = formats
      .flatMap((format) => ownFormats(target, format))
      .map((format) => {
        const { style, ...span } = format
        const given = style ? toNeutralStyle(style as Record<string, unknown>) : undefined
        const range = { sheetId, ...span, styleReset: true as const }
        return recordRangeStyle(editJournal, given ? { ...range, style: given } : range)
      })
    for (const [row, column, { p, v }] of rich) {
      recordSetRangeValues(editJournal, sheetId, { [row]: { [column]: { p, v } } })
    }
    for (const area of areas) relayTables(runtime, state, sheetId, area)
    const texts = contents.flatMap(runsOf)
    state.live?.rangeWritten(sheetId, written, texts)
    // Done again after a save that left the workbook small: Univer's engine has them.
    if (state.formulaMode) writeQuietly(target, formulaCells(texts))
    return { kind: 'write', taken, written, recorded, formats: restyled }
  }

  /// A format as it is journaled: what a table gives its cells is no part of it.
  const ownFormats = (
    { state, sheetId, styles }: Target,
    format: WriteChange['formats'][number],
  ): WriteChange['formats'][number][] => {
    const { style, ...span } = format
    const bands = style ? tableBandsIn(state, sheetId, styles, span) : null
    if (!bands) return [format]
    const { inside, outside } = bands.partsOf(span)
    const parts = inside.map((part) => {
      const own = bands.ownStyle(
        styles.setValue(style!) ?? undefined,
        part.startRow,
        part.startColumn,
      )
      return { ...part, style: own === undefined ? null : (styles.get(own) ?? null) }
    })
    return [...parts, ...outside.map((part) => ({ ...part, style }))]
  }

  const undoWrite = (target: Target, edit: WideEdit, before: WriteBefore): void => {
    const { state, sheetId } = target
    const { editJournal } = state
    const change = edit.change as WriteChange
    putBack(target, before.taken, before.styles)
    state.live?.rangeWritten(sheetId, before.written)
    if (!edit.saved) {
      const entries = editJournal.cells.get(sheetId)
      for (const [row, column] of change.rich) entries?.delete(`${row}:${column}`)
      undoRangeStyles(editJournal, before.formats)
      undoBulkConstantFills(editJournal, before.recorded)
      return
    }
    // The file has the new content by now, so what stood there is an edit.
    for (const span of before.written) recordContent(target, span)
    for (const { style: _style, ...span } of change.formats) recordFormats(target, span)
  }

  /// Journals what the grid has in a range as new content of it.
  const recordContent = (
    { state, sheetId, rows }: Target,
    span: CellSpan,
  ): BulkConstantFillRecord[] => {
    const cells: ValueGrid['cells'][number][] = []
    const single: Rows = {}
    for (let row = span.startRow; row <= span.endRow; row += 1) {
      for (let column = span.startColumn; column <= span.endColumn; column += 1) {
        const cell = rows[row]?.[column]
        const { s: _style, ...content } = cell ?? {}
        const alone = cell?.p || cell?.f || cell?.si
        if (alone) (single[row] ??= {})[column] = content
        const value = plainCellValue(cell?.v, cell?.t) as ValueGrid['cells'][number]
        cells.push(alone ? undefined : (value ?? null))
      }
    }
    const width = span.endColumn - span.startColumn + 1
    const values = { cells, width, row: 0, column: 0 }
    const { editJournal, live } = state
    const recorded = [
      recordBulkConstantFill(editJournal, { sheetId, ...span, value: null, values }),
    ]
    recordSetRangeValues(editJournal, sheetId, single)
    for (const formulas of live?.formulasIn(sheetId, span) ?? []) {
      recorded.push(recordBulkConstantFill(editJournal, formulas))
    }
    return recorded
  }

  /// Journals the formats the grid has in a range as given in place of others.
  const recordFormats = (
    { state, sheet, sheetId, rows, styles }: Target,
    span: CellSpan,
  ): RangeStyleRecord[] => {
    const bands = tableBandsIn(state, sheetId, styles, span)
    const stretches = new Stretches<StyleRef>()
    for (let column = span.startColumn; column <= span.endColumn; column += 1) {
      // What a blank cell shows. In the file it has to have it as its own.
      const look = sheet.getColumnStyle(column) ?? undefined
      for (let row = span.startRow; row <= span.endRow; row += 1) {
        const style = rows[row]?.[column]?.s ?? look
        stretches.add(row, column, bands ? bands.ownStyle(style, row, column) : style)
      }
    }
    return stretches.all.map(({ row, column, count, what }) => {
      const given = typeof what === 'string' ? styles.get(what) : what
      const style = given ? toNeutralStyle(given as Record<string, unknown>) : undefined
      return recordRangeStyle(state.editJournal, {
        sheetId,
        startRow: row,
        endRow: row + count - 1,
        startColumn: column,
        endColumn: column,
        styleReset: true,
        ...(style ? { style } : {}),
      })
    })
  }

  /// Journals ranges as the grid has them, in place of all there was.
  const recordCells = (target: Target, areas: readonly CellSpan[]): JournaledCells => ({
    contents: areas.flatMap((area) => recordContent(target, area)),
    formats: areas.flatMap((area) => recordFormats(target, area)),
  })

  const takeBack = ({ editJournal }: LazyWorkbookState, recorded: JournaledCells): void => {
    undoRangeStyles(editJournal, recorded.formats)
    undoBulkConstantFills(editJournal, recorded.contents)
  }

  // --------------------------------------------------------------- the place

  const makeMove = (target: Target, change: MoveChange): MoveBefore | null => {
    const { state, unitId, sheetId, styles } = target
    const { move, toSheetId, cells, areas, toAreas, formats } = change
    const there = toSheetId === sheetId ? target : targetOf(unitId, toSheetId)
    if (!there) return null
    // Done again: an undo gave them back.
    state.live?.takeOverAll()
    const { editJournal } = state
    const sheets = [
      { at: target, areas },
      ...(there === target ? [] : [{ at: there, areas: toAreas }]),
    ].map((one) => ({
      ...one,
      entries: one.areas.flatMap((area) =>
        journalEntriesInRange(editJournal, one.at.sheetId, area),
      ),
      links: linksIn(state, one.at.sheetId, one.areas),
      taken: takeCells(one.at, one.areas),
    }))
    const moving: (readonly [row: number, column: number, cell: ICellData])[] = []
    for (let row = cells?.startRow ?? 0; row <= (cells?.endRow ?? -1); row += 1) {
      for (let column = cells!.startColumn; column <= cells!.endColumn; column += 1) {
        const cell = target.rows[row]?.[column]
        if (cell) moving.push([row + move.down, column + move.right, cell])
      }
    }
    for (const { at, areas: spans } of sheets) {
      const matrix = at.sheet.getCellMatrix()
      for (const { startRow, endRow, startColumn, endColumn } of spans) {
        for (let row = startRow; row <= endRow; row += 1) {
          if (!at.rows[row]) continue
          for (let column = startColumn; column <= endColumn; column += 1) {
            matrix.realDeleteValue(row, column)
          }
        }
      }
    }
    const matrix = there.sheet.getCellMatrix()
    for (const [row, column, cell] of moving) matrix.setValue(row, column, cell)
    for (const { style, startRow, endRow, startColumn, endColumn } of formats) {
      const s = styles.setValue(style)
      if (!s) continue
      for (let row = startRow; row <= endRow; row += 1) {
        for (let column = startColumn; column <= endColumn; column += 1) {
          matrix.setValue(row, column, { s })
        }
      }
    }
    for (const { at, areas: spans } of sheets) {
      for (const span of spans) relayTables(runtime, state, at.sheetId, span)
    }
    moveLinks(state, move, sheetId, toSheetId)
    const rewritten = state.live?.cellsMoved(move, sheetId, toSheetId) ?? []
    return {
      kind: 'move',
      sheets: sheets.map(({ at, ...rest }) => ({
        sheetId: at.sheetId,
        ...rest,
        recorded: recordCells(at, rest.areas),
      })),
      rewritten: rewritten.map(({ sheetId: id, run }) =>
        recordBulkConstantFill(editJournal, {
          sheetId: id,
          ...spanOf(run),
          value: null,
          formula: run.text,
        }),
      ),
    }
  }

  /// The formulas are put back by the step that follows (undo-journal.ts).
  const undoMove = (target: Target, edit: WideEdit, before: MoveBefore): void => {
    const { state } = target
    const { editJournal } = state
    if (!edit.saved) takeBack(state, { contents: before.rewritten, formats: [] })
    for (const { sheetId, areas, taken, entries, links, recorded } of before.sheets) {
      const at = sheetId === target.sheetId ? target : targetOf(target.unitId, sheetId)
      if (!at) continue
      putBack(at, taken, before.styles)
      putLinks(state, sheetId, areas, links)
      state.live?.rangeWritten(sheetId, areas)
      if (edit.saved) {
        recordCells(at, areas)
        continue
      }
      takeBack(state, recorded)
      const journaled = editJournal.cells.get(sheetId)
      for (const area of areas) {
        for (const { row, column } of journalEntriesInRange(editJournal, sheetId, area)) {
          journaled?.delete(`${row}:${column}`)
        }
      }
      restoreJournalCells(editJournal, sheetId, entries)
    }
  }

  // --------------------------------------------------------------- the order

  const makeSort = (target: Target, { span, from }: Omit<SortChange, 'kind'>): SortBefore => {
    const { state, sheet, sheetId, rows } = target
    const matrix = sheet.getCellMatrix()
    state.live?.takeOverRange(sheetId, span)
    const { startRow, startColumn, endColumn } = span
    for (let column = startColumn; column <= endColumn; column += 1) {
      const cells = from.map((_row, at) => rows[startRow + at]?.[column])
      from.forEach((source, at) => {
        const row = startRow + at
        const cell = cells[source - startRow]
        if (cell === cells[at]) return
        if (cell) matrix.setValue(row, column, cell)
        else matrix.realDeleteValue(row, column)
      })
    }
    relayTables(runtime, state, sheetId, span, { sourceOf: (row) => from[row - startRow]! })
    const now = new Map(from.map((source, at) => [source, startRow + at]))
    const links = state.hyperlinkTargets.get(sheetId)
    if (links) {
      // A link that covers a range stays, as the save leaves it (xlsx-reorder.ts).
      const ranged = state.hyperlinkAreas.get(sheetId)
      const moved = [...links].map(([key, link]) => {
        const [row = 0, column = 0] = key.split(':').map(Number)
        const inside = column >= startColumn && column <= endColumn && !ranged?.has(key)
        return [`${inside ? (now.get(row) ?? row) : row}:${column}`, link] as const
      })
      links.clear()
      for (const [key, link] of moved) links.set(key, link)
    }
    recordStructuralOp(state.editJournal, sheetId, {
      kind: 'reorder-rows',
      area: { ...span },
      from,
    })
    state.live?.sorted(sheetId, span, from)
    return { kind: 'sort' }
  }

  const inverse = ({ span, from }: SortChange): Omit<SortChange, 'kind'> => {
    const back = new Array<number>(from.length)
    from.forEach((source, at) => (back[source - span.startRow] = span.startRow + at))
    return { span, from: back }
  }

  // --------------------------------------------------------- both directions

  /// What Univer's plugins find out from its own mutations.
  const contentChanged = ({ unitId, sheetId }: Target, span: CellSpan): void => {
    const crosses = (range: IRange): boolean =>
      range.startRow <= span.endRow &&
      range.endRow >= span.startRow &&
      range.startColumn <= span.endColumn &&
      range.endColumn >= span.startColumn
    const rules = injector.get(ConditionalFormattingRuleModel).getSubunitRules(unitId, sheetId)
    for (const rule of rules ?? []) {
      if (!rule.ranges.some(crosses)) continue
      injector.get(ConditionalFormattingViewModel).markRuleDirty(unitId, sheetId, rule.cfId)
    }
    injector.get(DataValidationCacheService).markRangeDirty(unitId, sheetId, [{ ...span }])
    ctx.onContent(sheetId, span)
  }
  const contentWritten = (target: Target, span: CellSpan): void => {
    const { state, unitId, sheetId } = target
    if (state.live) state.live.tellEngine(sheetId, span)
    else {
      const dirtyRanges = [{ unitId, sheetId, range: { ...span } }]
      commands.syncExecuteCommand(SetFormulaCalculationStartMutation.id, {
        commands: [],
        dirtyRanges,
      })
    }
    contentChanged(target, span)
  }

  const finish = (target: Target, edit: WideEdit, undone: boolean): void => {
    const { change } = edit
    if (change.kind === 'clear') target.state.live?.rangeWritten(target.sheetId, change.spans)
    if (change.kind === 'move') {
      const { move, toSheetId, areas, toAreas } = change
      for (const span of areas) contentWritten(target, span)
      const there = targetOf(target.unitId, toSheetId)
      if (there && toSheetId !== target.sheetId) {
        for (const span of toAreas) contentWritten(there, span)
      }
      const from = movingCells(move)
      const to = shifted(from, move.down, move.right)
      if (undone) ctx.onMoved(toSheetId, to, target.sheetId, from)
      else ctx.onMoved(target.sheetId, from, toSheetId, to)
    }
    const spans =
      change.kind === 'sort'
        ? [change.span]
        : change.kind === 'clear'
          ? change.spans
          : change.kind === 'write' && change.contents.length > 0
            ? change.areas
            : []
    for (const span of spans) contentWritten(target, span)
    forceRepaintActiveSheet(runtime)
    ctx.onEdited(undone && !edit.complete ? target.sheetId : null)
  }

  const make = commands.registerCommand({
    id: WIDE_EDIT_MUTATION,
    type: CommandType.MUTATION,
    handler: (_accessor, params?: WideEditParams) => {
      const target = params && targetOf(params.unitId, params.subUnitId)
      if (!target) return false
      const { edit } = params
      const { change } = edit
      if (change.kind === 'style') edit.before = makeStyle(target, change)
      else if (change.kind === 'clear') edit.before = makeClear(target, change)
      else if (change.kind === 'write') edit.before = makeWrite(target, change)
      else if (change.kind === 'move') {
        const before = makeMove(target, change)
        if (!before) return false
        edit.before = before
      } else edit.before = makeSort(target, change)
      edit.saved = false
      // While the rest is loading, only what is there already is edited.
      edit.complete = target.state.flags.preloadComplete || target.state.live !== undefined
      finish(target, edit, false)
      return true
    },
  })
  const unmake = commands.registerCommand({
    id: UNDO_WIDE_EDIT_MUTATION,
    type: CommandType.MUTATION,
    handler: (_accessor, params?: WideEditParams) => {
      const target = params && targetOf(params.unitId, params.subUnitId)
      const before = params?.edit.before
      if (!target || !before) return false
      const { edit } = params
      if (before.kind === 'style') undoStyle(target, edit, before)
      else if (before.kind === 'clear') undoClear(target, edit, before)
      else if (before.kind === 'write') undoWrite(target, edit, before)
      else if (before.kind === 'move') undoMove(target, edit, before)
      else makeSort(target, inverse(edit.change as SortChange))
      finish(target, edit, true)
      return true
    },
  })

  // ------------------------------------------------------------ the commands

  /** The rows of a range that no filter hides, as spans. */
  const shownSpans = (sheet: Worksheet, range: IRange): CellSpan[] => {
    const { startColumn, endColumn } = range
    const spans: CellSpan[] = []
    let first = -1
    for (let row = range.startRow; row <= range.endRow + 1; row += 1) {
      const shown = row <= range.endRow && !sheet.getRowFiltered(row)
      if (shown && first < 0) first = row
      if (shown || first < 0) continue
      spans.push({ startRow: first, endRow: row - 1, startColumn, endColumn })
      first = -1
    }
    return spans
  }

  interface Command {
    readonly unitId: string
    readonly sheetId: string
    /** The cells no filter hides. */
    readonly spans: readonly CellSpan[]
    readonly columns: boolean
  }

  /**
   * The cells a command is for, if they are more than Univer's own way is made
   * for; with `shortColumns` those of whole columns, however few.
   */
  const wideCommand = (
    params: { unitId?: string; subUnitId?: string } | undefined,
    given: readonly IRange[] | undefined,
    shortColumns = false,
  ): Command | null => {
    const state = ctx.lazyWorkbookRef.current
    if (!state || state.formulaMode || journalSuppression.active) return null
    const target = getSheetCommandTarget(instances, params)
    if (!target || target.unitId !== `file-${state.file.sha256}`) return null
    const { worksheet: sheet, unitId, subUnitId: sheetId } = target
    const selected =
      given ??
      injector
        .get(SheetsSelectionsService)
        .getCurrentSelections()
        .map(({ range }) => range)
    const [lastRow, lastColumn] = [sheet.getRowCount() - 1, sheet.getColumnCount() - 1]
    // A range of whole rows or columns may have no number where it has no end.
    const ranges = selected.map((range) => ({
      startRow: range.rangeType === RANGE_TYPE.COLUMN ? 0 : range.startRow || 0,
      endRow:
        range.rangeType === RANGE_TYPE.COLUMN || Number.isNaN(range.endRow)
          ? lastRow
          : Math.min(range.endRow, lastRow),
      startColumn: range.startColumn || 0,
      endColumn: Number.isNaN(range.endColumn) ? lastColumn : Math.min(range.endColumn, lastColumn),
    }))
    const isColumns =
      selected.length > 0 && selected.every(({ rangeType }) => WHOLE_COLUMNS.has(rangeType))
    const cells = ranges.reduce((sum, range) => sum + cellsIn(range), 0)
    if (cells < WIDE_CELLS && !(shortColumns && isColumns)) return null
    const spans = ranges.flatMap((range) => shownSpans(sheet, range))
    const columns =
      isColumns && spans.every((span) => span.startRow === 0 && span.endRow === lastRow)
    return { unitId, sheetId, spans, columns }
  }

  /** Makes the changes, with what Univer's plugins add to the command, as one step to undo. */
  const execute = (
    { unitId, sheetId, spans }: Command,
    changes: readonly WideChange[],
    command: { id: string; params?: object },
    fitsRows: boolean,
  ): boolean => {
    const { preRedos = [], preUndos = [], redos, undos } = interceptors.onCommandExecute(command)
    return step({ unitId, sheetId }, spans, changes, fitsRows, {
      first: { redos: preRedos, undos: [] },
      then: { redos, undos: [...preUndos, ...undos] },
    })
  }

  const step = (...given: Parameters<typeof makeStep>): boolean => {
    const live = ctx.lazyWorkbookRef.current?.live
    return live ? live.asOneStep(() => makeStep(...given)) : makeStep(...given)
  }

  const makeStep = (
    { unitId, sheetId }: { readonly unitId: string; readonly sheetId: string },
    spans: readonly CellSpan[],
    changes: readonly WideChange[],
    fitsRows: boolean,
    { first, then }: { readonly first?: StepMutations; readonly then?: StepMutations },
  ): boolean => {
    const undoRedo = injector.get(IUndoRedoService)
    const edits = changes.map((change) => {
      const edit: WideEdit = { change, complete: true }
      return { unitId, subUnitId: sheetId, edit }
    })
    const redos: IMutationInfo[] = [
      ...(first?.redos ?? []),
      ...edits.map((params) => ({ id: WIDE_EDIT_MUTATION, params })),
      ...(then?.redos ?? []),
    ]
    const undos: IMutationInfo[] = [
      ...(then?.undos ?? []),
      ...edits.map((params) => ({ id: UNDO_WIDE_EDIT_MUTATION, params })).reverse(),
      ...(first?.undos ?? []),
    ]
    if (!sequenceExecute(redos, commands).result) return false
    if (fitsRows) {
      const { inView, rest } = splitAtView(runtime, spans)
      const heights = interceptors.generateMutationsOfAutoHeight({
        unitId,
        subUnitId: sheetId,
        ranges: inView,
        autoHeightRanges: inView,
        lazyAutoHeightRanges: rest,
      })
      sequenceExecute(heights.redos, commands)
      redos.push(...heights.redos)
      undos.push(...heights.undos)
    }
    undoRedo.pushUndoRedo({ unitID: unitId, undoMutations: undos, redoMutations: redos })
    return true
  }

  const format = (
    command: { id: string; params?: object },
    params: { unitId?: string; subUnitId?: string } | undefined,
    ranges: readonly IRange[] | undefined,
    style: IStyleData | null,
  ): boolean | undefined => {
    // As one change the format that columns have by default can be taken back
    // after a save too, which the ribbon's own note of it cannot.
    const wide = wideCommand(params, ranges, true)
    if (!wide) return undefined
    const { spans, columns } = wide
    const fitsRows = style === null || LAYOUT_STYLES.some((key) => key in style)
    return execute(wide, [{ kind: 'style', spans, style, columns }], command, fitsRows)
  }

  const restore: (() => void)[] = []
  const replace = <P extends object>(
    command: ICommand<P>,
    instead: (params: P | undefined) => boolean | undefined,
  ): void => {
    restore.push(replaceCommand(command, instead))
  }

  replace(SetStyleCommand as ICommand<StyleCommandParams>, (params) => {
    if (!params || Array.isArray(params.style.value)) return undefined
    const { type, value } = params.style
    const { range } = params
    const style = { [type]: value } as IStyleData
    return format({ id: SetStyleCommand.id, params }, params, range && [range], style)
  })
  replace(SetRangeValuesCommand as ICommand<ValuesCommandParams>, (params) => {
    const { value, range } = params ?? {}
    // `setValue({ s })` gives every cell of the range the same format.
    const onlyStyle =
      typeof value === 'object' && value !== null && Object.keys(value).join() === 's'
    const style = onlyStyle ? (value as { s: unknown }).s : undefined
    if (typeof style !== 'object' || style === null) return undefined
    return format({ id: SetRangeValuesCommand.id }, params, range && [range], style as IStyleData)
  })
  replace(SetNumfmtCommand as ICommand<NumberFormatParams>, (params) => {
    const values = params?.values ?? []
    if (values.length < WIDE_CELLS) return undefined
    const [first, last] = [values[0]!, values.at(-1)!]
    const range = {
      startRow: first.row,
      endRow: last.row,
      startColumn: first.col,
      endColumn: last.col,
    }
    const pattern = first.pattern
    if (cellsIn(range) !== values.length || values.some((one) => one.pattern !== pattern)) {
      return undefined
    }
    const style = { n: pattern ? { pattern } : null } as IStyleData
    return format({ id: SetNumfmtCommand.id }, params, [range], style)
  })
  replace(ClearSelectionFormatCommand as ICommand<RangesParams>, (params) =>
    format(
      { id: ClearSelectionFormatCommand.id, params: params ?? {} },
      params,
      params?.ranges,
      null,
    ),
  )
  replace(ClearSelectionContentCommand as ICommand<RangesParams>, (params) => {
    const wide = wideCommand(params, params?.ranges)
    if (!wide) return undefined
    const change: ClearChange = { kind: 'clear', spans: wide.spans }
    const command = { id: ClearSelectionContentCommand.id, params: params ?? {} }
    return execute(wide, [change], command, true)
  })
  replace(ClearSelectionAllCommand as ICommand<RangesParams>, (params) => {
    const wide = wideCommand(params, params?.ranges)
    if (!wide) return undefined
    const { spans, columns } = wide
    const changes: WideChange[] = [
      { kind: 'clear', spans },
      { kind: 'style', spans, style: null, columns },
    ]
    return execute(wide, changes, { id: ClearSelectionAllCommand.id, params: params ?? {} }, true)
  })

  replace(SortRangeCommand as ICommand<SortParams>, (params) => {
    const target = params && getSheetCommandTarget(instances, params)
    if (!target) return undefined
    const { range, orderRules, hasTitle } = params
    const { worksheet: sheet, unitId, subUnitId: sheetId } = target
    if (ctx.lazyWorkbookRef.current?.live?.hasArrayFormula(sheetId, range)) {
      ctx.onArrayFormula()
      return false
    }
    const merged = sheet
      .getMergeData()
      .some((merge) => merge.startRow <= range.endRow && merge.endRow >= range.startRow)
    if (merged) return undefined
    const rows: number[] = []
    for (let row = range.startRow + (hasTitle ? 1 : 0); row <= range.endRow; row += 1) {
      if (!sheet.getRowFiltered(row) && sheet.getRowRawVisible(row) !== false) rows.push(row)
    }
    const rules = orderRules.map(({ type, colIndex }) => ({
      column: colIndex,
      descending: type === 'desc',
    }))
    const sorted = sortedRows(rows, rules, (row, column) => sheet.getCellRaw(row, column))
    const wide = wideCommand(params, [range])
    if (!wide) {
      const order = Object.fromEntries(rows.map((row, at) => [row, sorted[at]!]))
      const reorder = { unitId, subUnitId: sheetId, range, order }
      return commands.syncExecuteCommand(ReorderRangeCommand.id, reorder)
    }
    const { startRow, endRow, startColumn, endColumn } = range
    const from = Array.from({ length: endRow - startRow + 1 }, (_row, at) => startRow + at)
    rows.forEach((row, at) => (from[row - startRow] = sorted[at]!))
    const span = { startRow, endRow, startColumn, endColumn }
    const change: SortChange = { kind: 'sort', span, from }
    return execute({ ...wide, spans: [span] }, [change], { id: WIDE_EDIT_MUTATION }, true)
  })

  return {
    write(at, change, also = {}) {
      return step(at, change.areas, [{ kind: 'write', ...change }], true, also)
    },
    rearrange(at, span, from, blank) {
      if (ctx.lazyWorkbookRef.current?.live?.hasArrayFormula(at.sheetId, span)) {
        ctx.onArrayFormula()
        return false
      }
      const spans = [{ ...span, startRow: span.endRow - blank + 1 }]
      const changes: WideChange[] = [
        { kind: 'sort', span, from },
        { kind: 'clear', spans },
        { kind: 'style', spans, style: null, columns: false },
      ]
      return step(at, [span], changes, true, {})
    },
    contentChanged(sheetId, span) {
      const state = ctx.lazyWorkbookRef.current
      const target = state && targetOf(`file-${state.file.sha256}`, sheetId)
      if (target) contentChanged(target, span)
    },
    move(at, change, also) {
      const { toSheetId, areas } = change
      return step(
        at,
        toSheetId === at.sheetId ? areas : [],
        [{ kind: 'move', ...change }],
        true,
        also,
      )
    },
    dispose() {
      for (const undo of restore) undo()
      make.dispose()
      unmake.dispose()
    },
  }
}

/**
 * Has `instead` make a command, or leave it to the original with undefined.
 * Gives what puts the original back.
 */
export function replaceCommand<P extends object>(
  command: ICommand<P>,
  instead: (params: P | undefined) => boolean | undefined,
): () => void {
  const original = command.handler
  const handler: typeof original = (accessor, params, options) =>
    instead(params) ?? original(accessor, params, options)
  Object.assign(command, { handler })
  return () => void Object.assign(command, { handler: original })
}

const WHOLE_COLUMNS = new Set<RANGE_TYPE | undefined>([RANGE_TYPE.COLUMN, RANGE_TYPE.ALL])

/// Formats that change how high a row has to be.
const LAYOUT_STYLES = ['ff', 'fs', 'tr', 'tb']

interface StyleCommandParams {
  readonly unitId?: string
  readonly subUnitId?: string
  readonly range?: IRange
  readonly style: { readonly type: string; readonly value: unknown }
}
interface ValuesCommandParams {
  readonly unitId?: string
  readonly subUnitId?: string
  readonly range?: IRange
  readonly value?: unknown
}
interface NumberFormatParams {
  readonly unitId?: string
  readonly subUnitId?: string
  readonly values: readonly { row: number; col: number; pattern?: string }[]
}
interface RangesParams {
  readonly unitId?: string
  readonly subUnitId?: string
  readonly ranges?: IRange[]
}
interface SortParams {
  readonly unitId: string
  readonly subUnitId: string
  readonly range: IRange
  readonly orderRules: readonly { type: string; colIndex: number }[]
  readonly hasTitle?: boolean
}

/** Rows about the ones on screen are fitted at once, the others when there is time. */
function splitAtView(
  runtime: UniverRuntime,
  spans: readonly CellSpan[],
): { inView: IRange[]; rest: IRange[] } {
  let first = 0
  let last = 200
  try {
    const visible = runtime.univerAPI.getActiveWorkbook()?.getActiveSheet()?.getVisibleRange()
    if (visible) [first, last] = [visible.startRow - 50, visible.endRow + 50]
  } catch {
    // Not drawn yet.
  }
  const inView: IRange[] = []
  const rest: IRange[] = []
  for (const span of spans) {
    const [top, bottom] = [Math.max(span.startRow, first), Math.min(span.endRow, last)]
    if (top > bottom) {
      rest.push({ ...span })
      continue
    }
    inView.push({ ...span, startRow: top, endRow: bottom })
    if (span.startRow < top) rest.push({ ...span, endRow: top - 1 })
    if (bottom < span.endRow) rest.push({ ...span, startRow: bottom + 1 })
  }
  return { inView, rest }
}
