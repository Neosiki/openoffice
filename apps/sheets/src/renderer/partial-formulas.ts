/**
 * The results of the formulas a person writes into a workbook too large to be
 * in the grid as a whole. Univer's engine calculates from the cells it has, the
 * rows around the view: a sum over a column came out as that of the screen.
 * Here they are calculated from the file, with the session's edits over it, and
 * the grid shows that result in place of the engine's. The formulas themselves
 * stay in their cells.
 */
import { CellValueType, type ICellData } from '@univerjs/core'
import { INTERCEPTOR_POINT, SheetInterceptorService } from '@univerjs/sheets'

import { columnLabel } from '@genoffice/xlsx-gateway/domain/cell-address'
import { CellsStillComing, type ChartGridValue } from './chart-sync-pending'
import { Findings, type CellRows, type SheetView, type WorkbookView } from './formula-areas'
import { compileFormula } from './formula-compile'
import { extractFunctionNames } from './formula-functions'
import { parseFormula, type FormulaNode } from './formula-parse'
import { readsOf, type ReadRange } from './formula-reach'
import type { CellSpan } from './formula-runs'
import { isError, UNSURE, type Scalar } from './formula-scalars'
import type { CachedFormulaValue } from './formula-values'
import { SHOWN_RESULT_KEY } from './numfmt-fix'
import { lazySheetScreenExtent, type LazyWorkbookState, type UniverRuntime } from './univer-state'
import { recalculableNameBodies } from './univer-sync'

/// A person who types goes on typing; the cells are read once they stop.
const PAUSE_MS = 250
/// Until the file is indexed as far as the cells that are asked for.
const INDEX_PAUSE_MS = 1_000
/// Shown until the result is there, and where there will be none.
const NO_RESULT: ICellData = { v: '…', t: CellValueType.STRING }
/// They go by which rows a filter hides, which is known for the view only.
const BY_VISIBILITY = new Set(['SUBTOTAL', 'AGGREGATE'])

/// An edit came in: what was read is not what the cells hold now.
const OUTDATED = new Error('Cells were edited')

interface Written {
  readonly sheetId: string
  readonly row: number
  readonly column: number
  readonly node: FormulaNode
  readonly reads: readonly ReadRange[]
  /** It may read more than its text names, or go by more than the cells hold. */
  readonly unknown: boolean
  status: 'to do' | 'done' | 'not here'
  value: Scalar
}

export interface PartialFormulasContext {
  /** The values of a range, wherever they are, with the session's edits. */
  readonly read: (sheetId: string, range: string) => Promise<ChartGridValue[][]>
  readonly sheets: () => readonly { readonly id: string; readonly name: string }[]
  /** Cells read for one formula at most. */
  readonly cellLimit: number
  /** Cells show other results. */
  readonly onResults: () => void
  /** There is a formula that cannot be calculated here. */
  readonly onUnknown: () => void
}

const sizeOf = (span: CellSpan): number =>
  (span.endRow - span.startRow + 1) * (span.endColumn - span.startColumn + 1)

const holds = (span: CellSpan, { row, column }: Pick<Written, 'row' | 'column'>): boolean =>
  row >= span.startRow &&
  row <= span.endRow &&
  column >= span.startColumn &&
  column <= span.endColumn

function cellOf(value: Scalar | undefined): ICellData {
  if (value === null || value === undefined) return {}
  if (typeof value === 'boolean') return { v: value ? 1 : 0, t: CellValueType.BOOLEAN }
  if (typeof value === 'number') return { v: value, t: CellValueType.NUMBER }
  return { v: isError(value) ? value.code : value, t: CellValueType.STRING }
}

export class PartialFormulas {
  private readonly written = new Map<string, Written>()
  private timer: ReturnType<typeof setTimeout> | null = null
  private running: Promise<void> | null = null
  /** Counts the edits; a calculation under way starts over after one. */
  private version = 0
  private closed = false

  constructor(
    private readonly state: LazyWorkbookState,
    private readonly ctx: PartialFormulasContext,
  ) {}

  /** Cells of the sheet got other content. */
  contentWritten(sheetId: string, cells: readonly { row: number; column: number }[]): void {
    const entries = this.state.editJournal.cells.get(sheetId)
    for (const { row, column } of cells) {
      this.take(sheetId, row, column, entries?.get(`${row}:${column}`)?.formula)
    }
    this.markReaders((span) => cells.some((cell) => holds(span, cell)), sheetId)
    this.schedule()
  }

  /** The cells of a range got other content, none of them a formula. */
  rangeWritten(sheetId: string, range: CellSpan): void {
    const isRead = (span: CellSpan): boolean =>
      span.startRow <= range.endRow &&
      span.endRow >= range.startRow &&
      span.startColumn <= range.endColumn &&
      span.endColumn >= range.startColumn
    for (const [key, one] of this.written) {
      if (one.sheetId === sheetId && holds(range, one)) this.written.delete(key)
    }
    this.markReaders(isRead, sheetId)
    this.schedule()
  }

  /** Rows, columns, sheets or names are others: the journal has the formulas as they are now. */
  linesChanged(): void {
    this.written.clear()
    for (const [sheetId, entries] of this.state.editJournal.cells) {
      for (const { row, column, formula } of entries.values()) {
        this.take(sheetId, row, column, formula)
      }
    }
    this.schedule()
  }

  /** What the cell shows in place of the engine's result; undefined: that one is right. */
  shownAt(sheetId: string, row: number, column: number): ICellData | undefined {
    const one = this.written.get(`${sheetId}!${row}:${column}`)
    if (!one) return undefined
    return one.status === 'done' ? cellOf(one.value) : NO_RESULT
  }

  /** The results for a save, once the last edit is calculated or the time is over. */
  async results(deadline: number): Promise<CachedFormulaValue[]> {
    while (!this.idle && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 25))
    }
    if (!this.idle) return []
    return [...this.written.values()].flatMap(({ sheetId, row, column, status, value }) => {
      if (status !== 'done' || value === null) return []
      return [{ sheetId, row, column, value: isError(value) ? { error: value.code } : value }]
    })
  }

  get idle(): boolean {
    return this.closed || (this.timer === null && this.running === null)
  }

  close(): void {
    this.closed = true
    if (this.timer !== null) clearTimeout(this.timer)
    this.timer = null
  }

  private take(sheetId: string, row: number, column: number, formula: string | undefined): void {
    const key = `${sheetId}!${row}:${column}`
    this.written.delete(key)
    const node = formula === undefined ? null : parseFormula(formula)
    if (!node) return
    const { reads, unknown } = readsOf(node, sheetId, this.book(new Map()))
    // One that reads no cell has its result from the engine.
    if (reads.length === 0 && !unknown) return
    const names = extractFunctionNames(formula!)
    const byVisibility = names.some((name) => BY_VISIBILITY.has(name))
    this.written.set(key, {
      ...{ sheetId, row, column, node, reads },
      unknown: unknown || byVisibility,
      status: 'to do',
      value: null,
    })
  }

  /** Formulas that read changed cells, and those that read them in turn. */
  private markReaders(isRead: (span: CellSpan) => boolean, sheetId: string): void {
    const marked = new Set<Written>()
    const mark = (reads: (span: CellSpan) => boolean, of: string): void => {
      for (const one of this.written.values()) {
        if (marked.has(one)) continue
        const hit = one.reads.some((read) => {
          const span = read.sheetId === of ? this.spanOf(read) : null
          return span !== null && reads(span)
        })
        if (!hit) continue
        marked.add(one)
        one.status = 'to do'
        mark((span) => holds(span, one), one.sheetId)
      }
    }
    mark(isRead, sheetId)
  }

  private schedule(pause = PAUSE_MS): void {
    this.version += 1
    if (this.closed) return
    if (this.timer !== null) clearTimeout(this.timer)
    this.timer = null
    if (![...this.written.values()].some(({ status }) => status === 'to do')) return
    this.timer = setTimeout(() => {
      this.timer = null
      const before = this.running
      const run = (async (): Promise<void> => {
        await before
        await this.calculate()
      })()
      this.running = run
      void run.finally(() => {
        if (this.running === run) this.running = null
      })
    }, pause)
  }

  private async calculate(): Promise<void> {
    const cells = new Map<string, CellRows>()
    const store: Store = { cells, spans: [], book: this.book(cells), version: this.version }
    const todo = [...this.written.values()].filter(({ status }) => status === 'to do')
    try {
      for (const one of todo) if (one.status === 'to do') await this.settle(one, store, new Set())
    } catch (error) {
      if (error === OUTDATED) return
      if (error instanceof CellsStillComing) {
        this.schedule(INDEX_PAUSE_MS)
        return
      }
      for (const one of todo) if (one.status === 'to do') one.status = 'not here'
      console.warn('[sheets] formula not calculated', error)
    }
    this.ctx.onResults()
    if (todo.some(({ status }) => status === 'not here')) this.ctx.onUnknown()
  }

  private async settle(one: Written, store: Store, path: ReadonlySet<Written>): Promise<void> {
    const value = await this.valueOf(one, store, path)
    one.status = value === undefined ? 'not here' : 'done'
    one.value = value ?? null
  }

  /** undefined: it cannot be calculated here. */
  private async valueOf(
    one: Written,
    store: Store,
    path: ReadonlySet<Written>,
  ): Promise<Scalar | undefined> {
    const spans = one.reads.flatMap((read) => {
      const span = this.spanOf(read)
      return span ? [{ sheetId: read.sheetId, ...span }] : []
    })
    const size = spans.reduce((sum, span) => sum + sizeOf(span), 0)
    if (one.unknown || size > this.ctx.cellLimit) return undefined
    const others = [...this.written.values()].filter((other) =>
      spans.some((span) => span.sheetId === other.sheetId && holds(span, other)),
    )
    for (const other of others) {
      // Formulas in a circle have no result.
      if (other === one || path.has(other)) return undefined
      if (other.status === 'to do') await this.settle(other, store, new Set([...path, one]))
      if (other.status !== 'done') return undefined
    }
    await this.load(spans, store)
    for (const other of others) {
      ;(rowsOf(store.cells, other.sheetId)[other.row] ??= {})[other.column] = cellOf(other.value)
    }
    const sheet = this.sheetView(one.sheetId, store.cells)
    const host = { sheet, firstRow: one.row, lastRow: one.row, column: one.column }
    const evaluate = compileFormula(one.node, host, store.book, new Findings(false))
    try {
      return evaluate?.(one.row)
    } catch (error) {
      if (error !== UNSURE) throw error
      return undefined
    }
  }

  private async load(
    spans: readonly (CellSpan & { sheetId: string })[],
    store: Store,
  ): Promise<void> {
    const known = (span: CellSpan & { sheetId: string }): boolean =>
      store.spans.some(
        (other) =>
          other.sheetId === span.sheetId &&
          other.startRow <= span.startRow &&
          other.endRow >= span.endRow &&
          other.startColumn <= span.startColumn &&
          other.endColumn >= span.endColumn,
      )
    const missing = spans.filter((span) => !known(span))
    const size = (list: readonly CellSpan[]): number =>
      list.reduce((sum, span) => sum + sizeOf(span), 0)
    if (size(store.spans) + size(missing) > this.ctx.cellLimit) {
      store.cells.clear()
      store.spans = []
      missing.splice(0, missing.length, ...spans)
    }
    for (const span of missing) {
      if (known(span)) continue
      const { sheetId, startRow, endRow, startColumn, endColumn } = span
      const range = `${columnLabel(startColumn)}${startRow + 1}:${columnLabel(endColumn)}${endRow + 1}`
      const values = await this.ctx.read(sheetId, range)
      if (this.closed || this.version !== store.version) throw OUTDATED
      const rows = rowsOf(store.cells, sheetId)
      values.forEach((line, down) =>
        line.forEach((value, right) => {
          if (value === null || value === undefined || value === '') return
          ;(rows[startRow + down] ??= {})[startColumn + right] = cellOf(value)
        }),
      )
      store.spans.push(span)
    }
  }

  /** The cells a range names, as far as the sheet has any; null: none. */
  private spanOf({ sheetId, range }: ReadRange): CellSpan | null {
    const { lastRow, lastColumn } = this.extentOf(sheetId)
    const span = {
      startRow: range.startRow ?? 0,
      endRow: Math.min(range.endRow ?? lastRow, lastRow),
      startColumn: range.startColumn ?? 0,
      endColumn: Math.min(range.endColumn ?? lastColumn, lastColumn),
    }
    return span.startRow > span.endRow || span.startColumn > span.endColumn ? null : span
  }

  private extentOf(sheetId: string): { lastRow: number; lastColumn: number } {
    const file = lazySheetScreenExtent(this.state, sheetId)
    let lastRow = (file?.rows ?? 0) - 1
    let lastColumn = (file?.columns ?? 0) - 1
    const { cells, bulkConstantFills } = this.state.editJournal
    for (const { row, column } of cells.get(sheetId)?.values() ?? []) {
      lastRow = Math.max(lastRow, row)
      lastColumn = Math.max(lastColumn, column)
    }
    for (const { endRow, endColumn } of bulkConstantFills.get(sheetId) ?? []) {
      lastRow = Math.max(lastRow, endRow)
      lastColumn = Math.max(lastColumn, endColumn)
    }
    return { lastRow, lastColumn }
  }

  private sheetView(sheetId: string, cells: Map<string, CellRows>): SheetView {
    return { id: sheetId, rows: rowsOf(cells, sheetId), ...this.extentOf(sheetId) }
  }

  private book(cells: Map<string, CellRows>): WorkbookView {
    const ids = new Map(this.ctx.sheets().map(({ id, name }) => [name.toLowerCase(), id]))
    const names = new Map<string, FormulaNode>()
    if (!this.state.editJournal.definedNames.dirty) {
      for (const [name, body] of recalculableNameBodies()) {
        const node = parseFormula(body)
        if (node) names.set(name, node)
      }
    }
    return {
      sheet: (name) => {
        const id = ids.get(name.toLowerCase())
        return id === undefined ? undefined : this.sheetView(id, cells)
      },
      names,
      date1904: this.state.file.date1904 === true,
      now: () => {
        const now = new Date()
        return (now.getTime() - now.getTimezoneOffset() * 60_000) / 86_400_000 + 25_569
      },
      hidden: () => () => 0,
      isSubtotal: () => () => false,
    }
  }
}

/** The cells read so far. */
interface Store {
  readonly cells: Map<string, CellRows>
  spans: (CellSpan & { sheetId: string })[]
  readonly book: WorkbookView
  /** The edits they include. */
  readonly version: number
}

function rowsOf(cells: Map<string, CellRows>, sheetId: string): CellRows {
  let rows = cells.get(sheetId)
  if (!rows) cells.set(sheetId, (rows = {}))
  return rows
}

/** Has the grid show these results; once per window. */
export function installPartialFormulaResults(
  runtime: UniverRuntime,
  lazyWorkbookRef: { readonly current: LazyWorkbookState | null },
): { dispose(): void } {
  return runtime.univer
    .__getInjector()
    .get(SheetInterceptorService)
    .intercept(INTERCEPTOR_POINT.CELL_CONTENT, {
      // Before the number format, which is then that of the result.
      priority: 9_000,
      handler: (cell, location, next) => {
        const { rawData, subUnitId, row, col } = location
        const partial = rawData?.f || rawData?.si ? lazyWorkbookRef.current?.partial : undefined
        const shown = partial?.shownAt(subUnitId, row, col)
        if (!shown) return next(cell)
        const custom = { ...cell?.custom, [SHOWN_RESULT_KEY]: shown.v }
        return next({ ...cell, ...shown, p: null, custom })
      },
    })
}
