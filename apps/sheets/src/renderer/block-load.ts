/**
 * Brings a whole large workbook into the grid's memory, sheet by sheet, while
 * the user works. With every cell there, the features that read the grid (undo,
 * Ctrl+A, a typed formula, a pivot table) see the sheet and not the window
 * around the viewport.
 *
 * `preloadEntireWorkbook` installs blocks through Univer's set-range-values
 * command, which takes ten times the memory of the cells and most of its time
 * for what a load does not want: undo data, auto heights, a skeleton rebuild
 * per block. Here the cells of a block (sheet-block.ts) go straight into the
 * cell matrix. What a cell of some style holds is not decided here: the first
 * cell of each kind goes through the range installer and Univer's own mutation
 * (`sampleOf`), and the others are copies of it with their own value. Cells a
 * copy cannot stand for (rich text, line breaks, shrink-to-fit, pivot bands)
 * take that way one by one.
 */
import {
  ObjectMatrix,
  type ICellData,
  type IRange,
  type IStyleData,
  type Nullable,
} from '@univerjs/core'
import {
  ConditionalFormattingRuleModel,
  ConditionalFormattingViewModel,
} from '@univerjs/preset-sheets-conditional-formatting'
import { SetRangeValuesMutation } from '@univerjs/sheets'

import { parseRange } from '@genoffice/xlsx-gateway/domain/cell-address'
import type { StructuralOp } from '@genoffice/xlsx-gateway/gateway/xlsx-structure'

import type { WorkbookFile, WorkbookRangeResult } from '../shared/desktop-api'
import { breathe } from './breathe'
import { journalEntriesInRange } from './edit-journal'
import { FormulaRuns, type FormulaRun } from './formula-runs'
import { requestFullRecalcAfterStream } from './formula-stream-hold'
import { t } from './i18n/locale'
import { contentAreas } from './save-formula-values'
import {
  blockCellCount,
  blockRecords,
  forEachStretch,
  KIND_BOOLEAN,
  KIND_EMPTY,
  KIND_NUMBER,
  KIND_TEXT,
  parseSheetBlock,
  TextPool,
  valueAt,
  type SheetBlock,
  type SheetCellRecord,
} from './sheet-block'
import { bandOf } from './table-bands'
import {
  applyConditionalRules,
  applyDataValidations,
  applyJournalOverlay,
  applyPinnedOverlay,
  applySheetFilter,
  captureSheetFileState,
  defaultRowHeightPx,
  forceRepaintActiveSheet,
  inheritedWrapLookup,
  measureWrapRowsFromCells,
  patchWorksheetRangeInner,
  protectionCustom,
  recordHyperlinks,
  recordRowStyleKeys,
  resolveDefaultRowHeightPt,
  sheetOutline,
  sheetRowColStyleKeys,
  toUniverStyle,
  withSessionRecovery,
  wrapAutoFitRows,
  type StripeParity,
} from './univer-sync'
import {
  journalSuppression,
  lazyFileSheetId,
  lazySheetMeta,
  loadAutoHeightSuppression,
  type ActiveWorkbook,
  type LazyWorkbookState,
  type UniverRuntime,
  type UniverWorksheet,
} from './univer-state'
import { filterModelFor } from './large-filter'
import { largeFilterOwnsSpan } from './large-filter-state'
import { fileRangeToScreenRanges, fileToScreen, netAxisDelta } from './view-transform'

type Sheet = WorkbookFile['sheets'][number]
type CellRow = Record<number, ICellData>

/// Work done between two breaks for input and painting. A frame is 16 ms; a
/// block a little under that keeps scrolling smooth while the load runs.
const SLICE_MS = 14
const FIRST_BLOCK_CELLS = 20_000
/// read_block's own bound on the box of one answer (block.rs)
const MAX_BLOCK_CELLS = 400_000
/// Blocks asked for ahead: the engine reads each on its own thread.
const READ_AHEAD = 3
const INDEX_POLL_MS = 120
/// Univer's MAXIMUM_ROW_HEIGHT.
const MAX_ROW_HEIGHT_PX = 2000

const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

/// The size of the range an array formula fills.
function sizeOf(arrayRef: string): NonNullable<FormulaRun['spilled']> {
  try {
    const { startRow, endRow, startColumn, endColumn } = parseRange(arrayRef)
    return { rows: endRow - startRow + 1, columns: endColumn - startColumn + 1 }
  } catch {
    return { rows: 1, columns: 1 }
  }
}

interface CellSample {
  readonly s: string | undefined
  readonly t: ICellData['t']
  readonly custom: ICellData['custom']
  /// a number in a cell formatted as text is held as text
  readonly asText: boolean
  readonly blank: boolean
}

const SAMPLE_VALUES: Record<number, SheetCellRecord['value']> = {
  [KIND_NUMBER]: 1,
  [KIND_TEXT]: 'x',
  [KIND_BOOLEAN]: true,
  [KIND_EMPTY]: null,
}

/// Rows whose size or visibility was changed on screen since the open: the
/// file's own must not come back over them.
function changedRows(
  ops: readonly StructuralOp[],
  kind: 'set-row-size' | 'set-rows-hidden',
): (row: number) => boolean {
  const spans: { startRow: number; endRow: number }[] = []
  ops.forEach((op, at) => {
    if (op.kind !== kind) return
    const whole = { startRow: op.start, endRow: op.end, startColumn: 0, endColumn: 0 }
    spans.push(...fileRangeToScreenRanges(ops.slice(at + 1), whole))
  })
  if (spans.length === 0) return () => false
  return (row) => spans.some((span) => row >= span.startRow && row <= span.endRow)
}

/// Puts the blocks of one sheet into the grid's model.
export class SheetInstaller {
  readonly formulas: FormulaRuns
  cells = 0
  private readonly texts = new TextPool()
  private readonly samples = new Map<string, CellSample>()
  private readonly model
  private readonly styles: readonly WorkbookFile['styles'][number][]
  private readonly rowStyles = new Map<
    number,
    { s: IStyleData; custom: Record<string, boolean> | undefined }
  >()
  private readonly pivotRanges: IRange[]
  private parities: StripeParity = []
  /// Visible data rows counted so far, per filtered table with stripes.
  private readonly ordinals: number[]

  constructor(
    private readonly runtime: UniverRuntime,
    private readonly state: LazyWorkbookState,
    private readonly worksheet: UniverWorksheet,
    private readonly sheet: Sheet,
  ) {
    this.model = worksheet.getSheet()
    this.formulas = state.live?.runsOf(worksheet.getSheetId()) ?? new FormulaRuns()
    this.styles = state.file.styles
    this.ordinals = sheet.tables.map(() => 0)
    this.pivotRanges = sheet.pivotTables.flatMap((pivot) => {
      try {
        return [parseRange(pivot.outputRef)]
      } catch {
        return []
      }
    })
  }

  private get sheetId(): string {
    return this.worksheet.getSheetId()
  }

  private get matrix(): Record<number, CellRow | undefined> {
    return this.model.getCellMatrix().getMatrix() as Record<number, CellRow | undefined>
  }

  private get ops(): readonly StructuralOp[] {
    return this.state.editJournal.structuralOps.get(this.sheetId) ?? []
  }

  /** Installs the rows `[startRow, endRow]` (of the file) the block answers for. */
  install(block: SheetBlock, startRow: number, endRow: number): void {
    this.band = { startRow, endRow }
    const ops = this.ops
    const shifted = ops.some((op) => 'index' in op)
    const rowAt = shifted
      ? (row: number): number => fileToScreen(ops, 'row', row) ?? -1
      : (row: number): number => row
    const columnAt = shifted
      ? (column: number): number => fileToScreen(ops, 'column', column) ?? -1
      : (column: number): number => column
    recordRowStyleKeys(this.state, this.sheetId, [...block.rows])
    this.noteHiddenRows(block, startRow, endRow, rowAt)
    const kept = this.sessionCells(startRow, endRow, rowAt)
    this.installCells(block, rowAt, columnAt)
    this.restoreSessionCells(kept)
    this.installRows(block, rowAt)
    recordHyperlinks(
      this.state,
      this.sheetId,
      block.hyperlinks.flatMap((link) => {
        const row = rowAt(link.row)
        const column = columnAt(link.column)
        return row < 0 || column < 0 ? [] : [{ ...link, row, column }]
      }),
    )
    this.cells += blockCellCount(block)
  }

  /// What the installer decides, before Univer's mutation: `records` laid over
  /// `range` as patchWorksheetRange would write them.
  private composed(
    range: IRange,
    records: readonly SheetCellRecord[],
    inheritedWrap: (row: number, column: number) => boolean,
  ): ICellData[][] {
    let written: ICellData[][] = []
    const capture = Object.create(this.worksheet, {
      getRange: { value: () => ({ setValues: (values: ICellData[][]) => (written = values) }) },
    }) as UniverWorksheet
    patchWorksheetRangeInner(
      capture,
      undefined,
      range,
      [...records],
      this.styles,
      this.sheet.tables,
      this.sheet.pivotTables,
      this.sheet.freeze,
      false,
      undefined,
      sheetRowColStyleKeys(this.state, this.sheetId),
      inheritedWrap,
      undefined,
      undefined,
      this.parities,
    )
    return written
  }

  /// Runs Univer's set-range-values on a matrix of our own, so that a cell
  /// ends up exactly as the command would have left it.
  private write(
    target: ObjectMatrix<Nullable<ICellData>>,
    row: number,
    column: number,
    cell: ICellData,
  ): void {
    const workbook = this.runtime.univerAPI.getActiveWorkbook()!.getWorkbook()
    const accessor = {
      get: () => ({
        getUnit: () => ({
          getSheetBySheetId: () => ({ getCellMatrix: () => target }),
          getStyles: () => workbook.getStyles(),
        }),
      }),
    }
    SetRangeValuesMutation.handler(accessor as never, {
      unitId: this.model.getUnitId(),
      subUnitId: this.sheetId,
      cellValue: { [row]: { [column]: cell } },
    })
  }

  private sampleOf(
    kind: number,
    styleIndex: number,
    wraps: boolean,
    band: string,
    row: number,
    column: number,
  ): CellSample {
    const key = `${kind}:${styleIndex}:${wraps ? 1 : 0}:${band}`
    const known = this.samples.get(key)
    if (known) return known
    const range = { startRow: row, endRow: row, startColumn: column, endColumn: column }
    const record: SheetCellRecord = {
      row,
      column,
      value: SAMPLE_VALUES[kind]!,
      ...(styleIndex < 0 ? {} : { styleIndex }),
    }
    const scratch = new ObjectMatrix<Nullable<ICellData>>()
    this.write(scratch, 0, 0, this.composed(range, [record], () => wraps)[0]![0]!)
    const cell = scratch.getValue(0, 0)
    const sample: CellSample = {
      s: cell?.s as string | undefined,
      t: cell?.t,
      custom: cell?.custom,
      asText: kind === KIND_NUMBER && typeof cell?.v === 'string',
      blank: kind === KIND_EMPTY && !cell?.s && !cell?.custom,
    }
    this.samples.set(key, sample)
    return sample
  }

  /// A filtered table's stripes alternate over its visible rows. The blocks
  /// come in order, so the count goes on where the last block left it.
  private stripesOf(block: SheetBlock): StripeParity {
    const hidden = new Set<number>()
    for (const run of block.rows) {
      for (let step = 0; run.hidden && step < run.count; step += 1) hidden.add(run.row + step)
    }
    return this.sheet.tables.map((table, at) => {
      if (!table.filterActive || !table.showRowStripes) return undefined
      const { startRow, endRow } = this.answered({
        startRow: table.range.startRow + table.headerRowCount,
        endRow: table.range.endRow - (table.totalsRowCount ?? 0),
      })
      const parity = new Map<number, number>()
      for (let row = startRow; row <= endRow; row += 1) {
        if (!hidden.has(row)) parity.set(row, this.ordinals[at]!++ % 2)
      }
      return parity
    })
  }

  private installCells(
    block: SheetBlock,
    rowAt: (row: number) => number,
    columnAt: (column: number) => number,
  ): void {
    const { matrix, styles, state, sheet } = this
    const styledRows = block.rows.flatMap((run) =>
      run.styleIndex === undefined
        ? []
        : Array.from({ length: run.count }, (_unused, step) => ({ ...run, row: run.row + step })),
    )
    const inheritedWrap = inheritedWrapLookup(styles, styledRows, sheet.columnWidths)
    const pinned = state.closure.pinned.get(this.sheetId)
    // Banding reads the file's rows and columns, as the range installer does.
    this.parities = this.stripesOf(block)
    const texts = block.strings.map((text) => this.texts.share(text))
    const multiline = texts.map((text) => text.includes('\n'))
    const single: SheetCellRecord[] = [...block.cells]
    const centered = new Set<number>()

    for (const column of block.columns) {
      const at = column.column
      const target = columnAt(at)
      for (const [row, count, text] of column.formulas ?? []) {
        this.formulas.append({ column: at, row, count, text })
      }
      if (target < 0) continue
      const { kinds, values } = column
      const inTable = sheet.tables.some(
        ({ range }) => at >= range.startColumn && at <= range.endColumn,
      )
      const columnWrap = inheritedWrap(-1, at)
      forEachStretch(column, (firstRow, start, count, styleIndex) => {
        const style = styleIndex < 0 ? undefined : styles[styleIndex]
        const shrinks = style?.shrinkToFit === true && !style.wrapText
        const centers = style?.horizontalAlignment === 'centerContinuous'
        // Without bands a stretch needs one sample per kind of value.
        const plain: (CellSample | undefined)[] = []
        for (let step = 0; step < count; step += 1) {
          const fileRow = firstRow + step
          const row = rowAt(fileRow)
          if (row < 0) continue
          if (centers) centered.add(fileRow)
          const kind = kinds.charCodeAt(start + step)
          const value = values[start + step]!
          if (kind !== KIND_EMPTY && (shrinks || (kind === KIND_TEXT && multiline[value]))) {
            single.push({
              row: fileRow,
              column: at,
              value: valueAt(block, column, start + step),
              ...(styleIndex < 0 ? {} : { styleIndex }),
            })
            continue
          }
          if (pinned?.has(`${row}:${target}`)) continue
          const wraps =
            styleIndex < 0 && (styledRows.length === 0 ? columnWrap : inheritedWrap(fileRow, at))
          let sample: CellSample
          if (inTable || styledRows.length > 0) {
            const band = inTable ? bandOf(sheet.tables, fileRow, at, this.parities) : ''
            sample = this.sampleOf(kind, styleIndex, wraps, band, fileRow, at)
          } else {
            sample = plain[kind] ??= this.sampleOf(kind, styleIndex, wraps, '', fileRow, at)
          }
          if (sample.blank) continue
          const cells = (matrix[row] ??= {})
          const { s, t: type } = sample
          let cell: ICellData
          if (kind === KIND_EMPTY) {
            cell = s === undefined ? {} : { s }
          } else {
            const v =
              kind === KIND_TEXT ? texts[value]! : sample.asText ? String(value) : (value as number)
            cell = s === undefined ? { v, t: type } : { v, t: type, s }
          }
          if (sample.custom) cell.custom = { ...sample.custom }
          cells[target] = cell
        }
      })
    }
    for (const { row, column, formula, arrayRef } of block.cells) {
      if (!formula) continue
      const run = { column, row, count: 1, text: formula }
      this.formulas.put(column, [arrayRef ? { ...run, spilled: sizeOf(arrayRef) } : run])
    }
    this.fillBandedBlanks(rowAt, columnAt)
    for (const record of single) {
      const row = rowAt(record.row)
      const column = columnAt(record.column)
      if (row < 0 || column < 0 || pinned?.has(`${row}:${column}`)) continue
      const range = {
        startRow: record.row,
        endRow: record.row,
        startColumn: record.column,
        endColumn: record.column,
      }
      this.replace(row, column, this.composed(range, [record], inheritedWrap)[0]![0]!)
    }
    // Center-across runs and pivot bands depend on the neighbouring cells.
    for (const row of centered) {
      this.installBox(block, { startRow: row, endRow: row }, inheritedWrap, rowAt, columnAt)
    }
    for (const range of this.pivotRanges) {
      this.installBox(block, range, inheritedWrap, rowAt, columnAt)
    }
  }

  /// A table's stripes run over its empty cells too.
  private fillBandedBlanks(
    rowAt: (row: number) => number,
    columnAt: (column: number) => number,
  ): void {
    const { matrix } = this
    for (const { range } of this.sheet.tables) {
      const { startRow, endRow } = this.answered(range)
      for (let fileRow = startRow; fileRow <= endRow; fileRow += 1) {
        const row = rowAt(fileRow)
        if (row < 0) continue
        for (let at = range.startColumn; at <= range.endColumn; at += 1) {
          const column = columnAt(at)
          if (column < 0 || matrix[row]?.[column] !== undefined) continue
          const band = bandOf(this.sheet.tables, fileRow, at, this.parities)
          const sample = this.sampleOf(KIND_EMPTY, -1, false, band, fileRow, at)
          if (sample.s === undefined) continue
          ;(matrix[row] ??= {})[column] = { s: sample.s }
        }
      }
    }
  }

  /// The rows of the file the block under way answers for.
  private band = { startRow: 0, endRow: -1 }

  private answered({ startRow, endRow }: { startRow: number; endRow: number }) {
    return {
      startRow: Math.max(startRow, this.band.startRow),
      endRow: Math.min(endRow, this.band.endRow),
    }
  }

  private installBox(
    block: SheetBlock,
    box: { startRow: number; endRow: number; startColumn?: number; endColumn?: number },
    inheritedWrap: (row: number, column: number) => boolean,
    rowAt: (row: number) => number,
    columnAt: (column: number) => number,
  ): void {
    const { startRow, endRow } = this.answered(box)
    if (startRow > endRow) return
    const range = {
      startRow,
      endRow,
      startColumn: box.startColumn ?? 0,
      endColumn: Math.min(box.endColumn ?? Infinity, this.sheet.columnCount - 1),
    }
    const records = blockRecords(
      block,
      (row, column) =>
        row >= startRow &&
        row <= endRow &&
        column >= range.startColumn &&
        column <= range.endColumn,
    )
    const rows = this.composed(range, records, inheritedWrap)
    rows.forEach((cells, rowStep) => {
      const row = rowAt(startRow + rowStep)
      if (row < 0) return
      cells.forEach((cell, columnStep) => {
        const column = columnAt(range.startColumn + columnStep)
        if (column >= 0 && Object.keys(cell).length > 0) this.replace(row, column, cell)
      })
    })
  }

  private replace(row: number, column: number, cell: ICellData): void {
    const cells = this.matrix[row]
    if (cells?.[column] !== undefined) delete cells[column]
    this.write(this.model.getCellMatrix(), row, column, cell)
  }

  /// Cells this session wrote (typed, formatted, calculated) where the block
  /// goes: the live ones as they stand, the others to be written again.
  private sessionCells(startRow: number, endRow: number, rowAt: (row: number) => number) {
    const { matrix, state, sheetId } = this
    const rows = { first: Infinity, last: -1 }
    if (this.ops.length === 0) {
      rows.first = startRow
      rows.last = endRow
    } else {
      for (let row = startRow; row <= endRow; row += 1) {
        const at = rowAt(row)
        if (at < 0) continue
        rows.first = Math.min(rows.first, at)
        rows.last = Math.max(rows.last, at)
      }
    }
    const range = {
      startRow: rows.first,
      endRow: rows.last,
      startColumn: 0,
      endColumn: Number.MAX_SAFE_INTEGER,
    }
    const live: Array<[number, number, ICellData]> = []
    const lost: ReturnType<typeof journalEntriesInRange> = []
    const calculated = new Map<string, { v?: string | number | boolean | null; f?: string }>()
    if (range.startRow <= range.endRow) {
      const present = (row: number, column: number): boolean => {
        const cell = matrix[row]?.[column]
        if (cell === undefined || Object.keys(cell).length === 0) return false
        live.push([row, column, cell])
        return true
      }
      for (const entry of journalEntriesInRange(state.editJournal, sheetId, range)) {
        if (!present(entry.row, entry.column)) lost.push(entry)
      }
      for (const [key, value] of state.recalc.overlay.get(sheetId) ?? []) {
        const [row, column] = key.split(':').map(Number) as [number, number]
        if (row < range.startRow || row > range.endRow) continue
        if (!present(row, column)) calculated.set(key, value)
      }
    }
    return { range, live, lost, calculated }
  }

  private restoreSessionCells(kept: ReturnType<SheetInstaller['sessionCells']>): void {
    const { matrix, state, sheetId, worksheet } = this
    if (kept.calculated.size > 0) {
      applyPinnedOverlay(worksheet, kept.calculated, undefined, kept.range)
    }
    const { bulkConstantFills, rangeStyles } = state.editJournal
    const ranges =
      (bulkConstantFills.get(sheetId)?.length ?? 0) + (rangeStyles.get(sheetId)?.length ?? 0)
    if (kept.lost.length > 0 || ranges > 0) {
      const entries = new Map(kept.lost.map((entry) => [`${entry.row}:${entry.column}`, entry]))
      const range = { ...kept.range, endColumn: this.model.getColumnCount() - 1 }
      applyJournalOverlay(
        worksheet,
        { ...state.editJournal, cells: new Map([[sheetId, entries]]) },
        range,
      )
    }
    for (const [row, column, cell] of kept.live) (matrix[row] ??= {})[column] = cell
  }

  private noteHiddenRows(
    block: SheetBlock,
    startRow: number,
    endRow: number,
    rowAt: (row: number) => number,
  ): void {
    const { state, sheetId } = this
    let hidden = state.hiddenFileRows.get(sheetId)
    for (const run of block.rows) {
      if (!run.hidden) continue
      if (!hidden) state.hiddenFileRows.set(sheetId, (hidden = new Set()))
      for (let step = 0; step < run.count; step += 1) {
        const row = rowAt(run.row + step)
        if (row >= 0) hidden.add(row)
      }
    }
    const covered = state.hiddenRowsCoveredThrough.get(sheetId) ?? -1
    const last = rowAt(endRow)
    if (startRow <= covered + 1 && last > covered) {
      state.hiddenRowsCoveredThrough.set(sheetId, last)
    }
  }

  /// Row heights, visibility and default styles, as applyRowProperties leaves
  /// them, written to the row model without a command per run of rows.
  private installRows(block: SheetBlock, rowAt: (row: number) => number): void {
    if (block.rows.length === 0) return
    const { state, sheetId, model } = this
    const manager = model.getRowManager()
    const resized = changedRows(this.ops, 'set-row-size')
    const toggled = changedRows(this.ops, 'set-rows-hidden')
    const ownDefault = model.getConfig().defaultRowHeight
    const lineHeight = defaultRowHeightPx(state, sheetId)
    const span = state.restoredFilterSpans.get(sheetId)
    const filtered: number[] = []
    for (const run of block.rows) {
      const px =
        run.height === undefined
          ? undefined
          : Math.min(Math.round((run.height * 96) / 72), MAX_ROW_HEIGHT_PX)
      // Without customHeight the row is still in Excel's auto mode, except the
      // deliberate spacer rows below one text line (see applyRowProperties).
      const auto = !run.customHeight && px !== undefined && px >= lineHeight
      const style = run.styleIndex === undefined ? undefined : this.rowStyle(run.styleIndex)
      for (let step = 0; step < run.count; step += 1) {
        const at = rowAt(run.row + step)
        if (at < 0) continue
        if (run.outlineLevel !== undefined || run.collapsed) this.noteOutline(run, at)
        const row = manager.getRowOrCreate(at)
        if (style) {
          row.s = style.s
          if (style.custom) row.custom = style.custom
        }
        if (px !== undefined && !resized(at)) {
          if (px === ownDefault) delete row.h
          else row.h = px
          row.ia = auto ? 1 : 0
        }
        if (run.hidden && !toggled(at)) {
          if (!span || at < span.startRow || at > span.endRow) row.hd = 1
          else if (!largeFilterOwnsSpan(state, sheetId)) filtered.push(at)
        }
      }
    }
    if (filtered.length > 0) this.filterRows(filtered)
  }

  /// Rows a restored filter hides belong to the filter model.
  private filterRows(rows: readonly number[]): void {
    const model = filterModelFor(this.runtime, this.worksheet)
    if (model) {
      model.filteredOutRows = new Set([...model.filteredOutRows, ...rows])
      return
    }
    const manager = this.model.getRowManager()
    for (const row of rows) manager.getRowOrCreate(row).hd = 1
  }

  private rowStyle(styleIndex: number) {
    let known = this.rowStyles.get(styleIndex)
    const style = this.styles[styleIndex]
    if (!known && style) {
      known = { s: toUniverStyle(style), custom: protectionCustom(style).custom }
      this.rowStyles.set(styleIndex, known)
    }
    return known
  }

  private noteOutline(run: SheetBlock['rows'][number], row: number): void {
    const outline = sheetOutline(this.state, this.sheetId)
    if (outline.seededRows.has(row)) return
    outline.seededRows.add(row)
    if (outline.rows.has(row)) return
    outline.rows.set(row, {
      level: run.outlineLevel ?? 0,
      collapsed: run.collapsed ?? false,
      fileHidden: run.hidden,
    })
    outline.version += 1
  }

  /** The merges the grid does not have yet, in one step. */
  installMerges(merges: WorkbookRangeResult['merges']): void {
    if (merges.length === 0) return
    const { state, sheetId, ops } = this
    let applied = state.appliedMerges.get(sheetId)
    if (!applied) state.appliedMerges.set(sheetId, (applied = new Set()))
    const ranges: IRange[] = []
    for (const merge of merges) {
      if (merge.endRow <= merge.startRow && merge.endColumn <= merge.startColumn) continue
      const [range] = ops.length === 0 ? [merge] : fileRangeToScreenRanges(ops, merge)
      if (!range) continue
      const key = `${range.startRow}:${range.startColumn}:${range.endRow}:${range.endColumn}`
      if (applied.has(key)) continue
      applied.add(key)
      ranges.push({ ...range })
    }
    const separate = withoutOverlaps(ranges, this.model.getConfig().mergeData)
    if (separate.length === 0) return
    this.runtime.univerAPI.syncExecuteCommand('sheet.mutation.add-worksheet-merge', {
      unitId: this.model.getUnitId(),
      subUnitId: sheetId,
      ranges: separate,
    })
  }
}

/// Ranges that touch neither one another nor `taken`. A damaged file can
/// declare merges that overlap; Univer has no meaning for those.
export function withoutOverlaps(ranges: readonly IRange[], taken: readonly IRange[]): IRange[] {
  const inOrder = [...ranges].sort((a, b) => a.startRow - b.startRow)
  const waiting = [...taken].sort((a, b) => a.startRow - b.startRow)
  const kept: IRange[] = []
  /** Those met so far that may still reach down to the next range. */
  let open: IRange[] = []
  let next = 0
  for (const range of inOrder) {
    while (next < waiting.length && waiting[next]!.startRow <= range.endRow) {
      open.push(waiting[next]!)
      next += 1
    }
    open = open.filter((other) => other.endRow >= range.startRow)
    const overlaps = open.some(
      (other) =>
        other.startRow <= range.endRow &&
        other.startColumn <= range.endColumn &&
        other.endColumn >= range.startColumn,
    )
    if (overlaps) continue
    open.push(range)
    kept.push(range)
  }
  return kept
}

async function readBlock(
  state: LazyWorkbookState,
  sheetId: string,
  startRow: number,
  endRow: number,
  current: () => boolean,
  marksOnly = false,
): Promise<SheetBlock | null> {
  while (current()) {
    const text = await withSessionRecovery(state, () =>
      window.desktopApi.readWorkbookBlock!({
        sessionId: state.file.sessionId,
        sheetId: lazyFileSheetId(state, sheetId),
        startRow,
        endRow,
        ...(marksOnly ? { marksOnly } : {}),
      }),
    )
    if (!current()) return null
    const block = parseSheetBlock(text)
    const there = marksOnly ? false : (block.indexedThroughRow ?? -1) >= endRow
    if (block.indexingComplete || there) return block
    await pause(INDEX_POLL_MS)
  }
  return null
}

/// The sheet's rules, filter and print settings, known once it is indexed.
async function applySheetState(
  runtime: UniverRuntime,
  state: LazyWorkbookState,
  worksheet: UniverWorksheet,
  current: () => boolean,
): Promise<boolean> {
  const sheetId = worksheet.getSheetId()
  for (;;) {
    const result = await withSessionRecovery(state, () =>
      window.desktopApi.readWorkbookRange({
        sessionId: state.file.sessionId,
        sheetId: lazyFileSheetId(state, sheetId),
        range: { startRow: 0, endRow: 0, startColumn: 0, endColumn: 0 },
      }),
    )
    if (!current()) return false
    if (!result.indexingComplete) {
      await pause(INDEX_POLL_MS)
      continue
    }
    // The installed rules carry the file's rows and columns; after a shift
    // they would land beside their cells (see loadRange).
    if ((state.editJournal.structuralOps.get(sheetId)?.length ?? 0) === 0) {
      await applyConditionalRules(worksheet, state, sheetId, result.conditionalRules)
      if (!current()) return false
      applySheetFilter(
        runtime,
        worksheet,
        state,
        sheetId,
        result.autoFilter,
        result.autoFilterColumns,
      )
      applyDataValidations(runtime, state, sheetId, result.dataValidations)
    }
    state.decorationsPendingSheets.delete(sheetId)
    captureSheetFileState(state, sheetId, result)
    return true
  }
}

/// Fits the rows of wrapped text, as the open does for the rows on screen.
/// Merged cells do not count, so this waits until the merges are known.
function fitWrappedRows(
  state: LazyWorkbookState,
  worksheet: UniverWorksheet,
  sheet: Sheet,
  block: SheetBlock,
  range: IRange,
): void {
  const ops = state.editJournal.structuralOps.get(worksheet.getSheetId()) ?? []
  if (ops.length > 0) return
  const rows = block.rows.flatMap((run) =>
    Array.from({ length: run.count }, (_unused, step) => ({ ...run, row: run.row + step })),
  )
  const { styles } = state.file
  const inheritedWrap = inheritedWrapLookup(styles, rows, sheet.columnWidths)
  const wraps = (record: SheetCellRecord): boolean =>
    record.styleIndex === undefined
      ? inheritedWrap(record.row, record.column)
      : styles[record.styleIndex]?.wrapText === true
  const candidates = new Set(
    blockRecords(block, () => true)
      .filter((record) => typeof record.value === 'string' && wraps(record))
      .map((record) => record.row),
  )
  if (candidates.size === 0) return
  const cells = blockRecords(block, (row) => candidates.has(row))
  const qualifying = wrapAutoFitRows(
    cells,
    styles,
    rows,
    sheet.columnWidths,
    sheet.defaultRowHeightFixed,
    resolveDefaultRowHeightPt(state.file, sheet),
    range,
    block.merges,
  )
  measureWrapRowsFromCells(worksheet, qualifying, {
    cells,
    styles,
    merges: block.merges,
    inheritedWrap,
    defaultRowHeightPx: defaultRowHeightPx(state, worksheet.getSheetId()),
  })
}

/// Whether some text of the block wraps, so that its rows need fitting.
function hasWrappedText(state: LazyWorkbookState, sheet: Sheet, block: SheetBlock): boolean {
  if (sheet.defaultRowHeightFixed) return false
  const { styles } = state.file
  const wrapping = (index: number | undefined): boolean =>
    index !== undefined && styles[index]?.wrapText === true
  if (block.rows.some((run) => wrapping(run.styleIndex))) return true
  return block.columns.some((column) => {
    if (!column.kinds.includes('s')) return false
    const inherited = sheet.columnWidths.some(
      (span) =>
        wrapping(span.styleIndex) &&
        column.column >= span.startColumn &&
        column.column <= span.endColumn,
    )
    let found = inherited
    for (let at = 1; at < column.styles.length && !found; at += 2) {
      found = wrapping(column.styles[at]! - 1)
    }
    return found
  })
}

async function loadSheet(
  runtime: UniverRuntime,
  state: LazyWorkbookState,
  worksheet: UniverWorksheet,
  sheet: Sheet,
  current: () => boolean,
  progress: (row: number) => void,
): Promise<boolean> {
  const sheetId = worksheet.getSheetId()
  const installer = new SheetInstaller(runtime, state, worksheet, sheet)
  const lastRow = sheet.rowCount - 1
  const maxRows = Math.max(1, Math.floor(MAX_BLOCK_CELLS / Math.max(1, sheet.columnCount)))
  let rows = Math.min(maxRows, Math.max(1, Math.floor(FIRST_BLOCK_CELLS / sheet.columnCount)))
  const ahead: Array<{ startRow: number; endRow: number; block: Promise<SheetBlock | null> }> = []
  const wrapped: Array<{ startRow: number; endRow: number }> = []
  let marksComplete = true
  let next = 0
  while (next <= lastRow || ahead.length > 0) {
    while (next <= lastRow && ahead.length < READ_AHEAD) {
      const startRow = next
      const endRow = Math.min(lastRow, startRow + rows - 1)
      const block = readBlock(state, sheetId, startRow, endRow, current)
      // Awaited in order below; until then a failure is not unhandled.
      block.catch(() => undefined)
      ahead.push({ startRow, endRow, block })
      next = endRow + 1
    }
    const { startRow, endRow, block: reading } = ahead.shift()!
    const block = await reading
    if (!block || !current()) return false
    const began = performance.now()
    journalSuppression.active = true
    loadAutoHeightSuppression.active = true
    try {
      if (block.indexingComplete) installer.installMerges(block.merges)
      else marksComplete = false
      installer.install(block, startRow, endRow)
    } finally {
      journalSuppression.active = false
      loadAutoHeightSuppression.active = false
    }
    if (hasWrappedText(state, sheet, block)) wrapped.push({ startRow, endRow })
    const spent = Math.max(0.5, performance.now() - began)
    const fitting = Math.floor(((endRow - startRow + 1) * SLICE_MS) / spent)
    rows = Math.max(1, Math.min(maxRows, rows * 2, Math.max(fitting, Math.ceil(rows / 4))))
    progress(endRow + 1)
    await breathe()
  }
  if (!marksComplete) {
    const marks = await readBlock(state, sheetId, 0, lastRow, current, true)
    if (!marks || !current()) return false
    journalSuppression.active = true
    try {
      installer.installMerges(marks.merges)
      recordHyperlinks(state, sheetId, marks.hyperlinks)
    } finally {
      journalSuppression.active = false
    }
  }
  if (!(await applySheetState(runtime, state, worksheet, current))) return false
  const ops = state.editJournal.structuralOps.get(sheetId) ?? []
  state.loadedRanges.set(sheetId, {
    startRow: 0,
    endRow: Math.max(0, lastRow + netAxisDelta(ops, 'row')),
    startColumn: 0,
    endColumn: Math.max(0, sheet.columnCount - 1 + netAxisDelta(ops, 'column')),
  })
  for (const { startRow, endRow } of wrapped) {
    const block = await readBlock(state, sheetId, startRow, endRow, current)
    if (!block || !current()) return false
    const range = { startRow, endRow, startColumn: 0, endColumn: sheet.columnCount - 1 }
    fitWrappedRows(state, worksheet, sheet, block, range)
    await breathe()
  }
  return true
}

/// Rules judged against the cells of a window are judged again.
function refreshConditionalFormatting(runtime: UniverRuntime, unitId: string): void {
  const injector = runtime.univer.__getInjector()
  const rules = injector.get(ConditionalFormattingRuleModel).getUnitRules(unitId)
  const view = injector.get(ConditionalFormattingViewModel)
  for (const [sheetId, sheetRules] of rules ?? []) {
    for (const rule of sheetRules) view.markRuleDirty(unitId, sheetId, rule.cfId)
  }
}

/// The open sheet first, then the others in tab order; a sheet copied while
/// the load runs joins the end.
function nextSheet(
  state: LazyWorkbookState,
  workbook: ActiveWorkbook,
  done: ReadonlySet<string>,
): { worksheet: UniverWorksheet; sheet: Sheet } | null {
  const active = workbook.getActiveSheet()
  for (const worksheet of [...(active ? [active] : []), ...workbook.getSheets()]) {
    const sheetId = worksheet.getSheetId()
    const sheet = lazySheetMeta(state, sheetId)
    if (sheet && !done.has(sheetId)) return { worksheet, sheet }
  }
  return null
}

/** Whether this window can load by blocks (the phone app reads by ranges). */
export function loadsByBlocks(state: LazyWorkbookState): boolean {
  return !state.formulaMode && typeof window.desktopApi.readWorkbookBlock === 'function'
}

export async function loadWorkbookByBlocks(
  runtime: UniverRuntime,
  lazyWorkbookRef: { current: LazyWorkbookState | null },
  setMessage: (message: string) => void,
): Promise<void> {
  const state = lazyWorkbookRef.current
  const workbook = runtime.univerAPI.getActiveWorkbook()
  if (!state || !workbook) return
  const current = (): boolean => lazyWorkbookRef.current === state
  state.flags.preloadRunning = true
  try {
    const done = new Set<string>()
    for (;;) {
      const next = nextSheet(state, workbook, done)
      if (!next) break
      const { worksheet, sheet } = next
      const progress = (row: number): void =>
        setMessage(
          t('appStreamingRows', {
            name: sheet.name,
            rows: `${row.toLocaleString()} / ${sheet.rowCount.toLocaleString()}`,
          }),
        )
      if (!(await loadSheet(runtime, state, worksheet, sheet, current, progress))) return
      done.add(worksheet.getSheetId())
    }
    state.flags.preloadComplete = true
    state.live?.start(contentAreas(state))
    requestFullRecalcAfterStream()
    refreshConditionalFormatting(runtime, workbook.getId())
    forceRepaintActiveSheet(runtime)
    setMessage(t('appFullyLoaded'))
  } finally {
    state.flags.preloadRunning = false
  }
}
