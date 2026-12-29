/**
 * Where the data of a sheet ends when the grid holds only the part around the
 * viewport. Ctrl+Arrow and Ctrl+A go by the cells they find; past the loaded
 * rows they would find none and stop there, and what is done to that selection
 * next (a total below it, a copy) would be done to a part of the data.
 */
import { Direction, type IRange } from '@univerjs/core'

import { journalCellContentAt } from './edit-journal'
import { readSheetRangeMapped } from './univer-sync'
import { lazySheetMeta, lazySheetScreenExtent, type LazyWorkbookState } from './univer-state'

const CHUNK_LINES = 20_000
const INDEX_POLL_MS = 200

const isVertical = (direction: Direction): boolean =>
  direction === Direction.UP || direction === Direction.DOWN

/** Whether the grid may lack cells of the file on the way from one line to another. */
export function leavesLoadedCells(
  state: LazyWorkbookState | null,
  sheetId: string,
  from: Cell,
  to: Cell,
  direction: Direction,
): boolean {
  if (!state || state.flags.preloadComplete || !lazySheetMeta(state, sheetId)) return false
  const extent = lazySheetScreenExtent(state, sheetId)
  const loaded = state.loadedRanges.get(sheetId)
  if (!extent) return false
  if (!loaded) return true
  const [start, end, first, last, length] = isVertical(direction)
    ? [from.row, to.row, loaded.startRow, loaded.endRow, extent.rows]
    : [from.column, to.column, loaded.startColumn, loaded.endColumn, extent.columns]
  const [low, high] = start < end ? [start, end] : [end, start]
  // At the last loaded line the next one is not known.
  return low <= first && first > 0 ? true : high >= last && last < length - 1
}

interface Cell {
  readonly row: number
  readonly column: number
}

/** The cells of one row or column, read from the file a stretch at a time. */
class FileLine {
  private filled = new Set<number>()
  private from = 0
  private to = -1
  /** Lines of the file along it. */
  readonly length: number

  constructor(
    private readonly state: LazyWorkbookState,
    private readonly sheetId: string,
    private readonly cell: Cell,
    private readonly direction: Direction,
    private readonly isCurrent: () => boolean,
  ) {
    const extent = lazySheetScreenExtent(state, sheetId)
    this.length = (isVertical(direction) ? extent?.rows : extent?.columns) ?? 0
  }

  /** Whether the cell at `at` holds something. Throws GONE when the workbook is no longer the open one. */
  async isFilled(at: number): Promise<boolean> {
    if (at < 0) return false
    const [row, column] = isVertical(this.direction) ? [at, this.cell.column] : [this.cell.row, at]
    const written = journalCellContentAt(this.state.editJournal, this.sheetId, row, column)
    if (written.found) return Boolean(written.formula) || (written.value ?? null) !== null
    if (at >= this.length) return false
    if (at < this.from || at > this.to) await this.read(at)
    return this.filled.has(at)
  }

  private async read(at: number): Promise<void> {
    const sheet = lazySheetMeta(this.state, this.sheetId)
    if (!sheet) throw GONE
    const onwards = this.direction === Direction.DOWN || this.direction === Direction.RIGHT
    this.from = onwards ? at : Math.max(0, at - CHUNK_LINES + 1)
    this.to = onwards ? Math.min(this.length, at + CHUNK_LINES) - 1 : at
    const { row, column } = this.cell
    const vertical = isVertical(this.direction)
    const range: IRange = vertical
      ? { startRow: this.from, endRow: this.to, startColumn: column, endColumn: column }
      : { startRow: row, endRow: row, startColumn: this.from, endColumn: this.to }
    for (;;) {
      const mapped = await readSheetRangeMapped(this.state, this.sheetId, range, sheet)
      if (!this.isCurrent()) throw GONE
      const { raw, fileEndRow, screen } = mapped ?? {}
      if (raw && !raw.indexingComplete && (raw.indexedThroughRow ?? -1) < fileEndRow!) {
        await new Promise((resolve) => setTimeout(resolve, INDEX_POLL_MS))
        continue
      }
      const cells = (screen?.cells ?? []).filter((cell) => cell.value !== null || cell.formula)
      this.filled = new Set(cells.map((cell) => (vertical ? cell.row : cell.column)))
      return
    }
  }
}

const GONE = new Error('The workbook is no longer open')

const unlessGone = (error: unknown): null => {
  if (error !== GONE) throw error
  return null
}

/**
 * The line Ctrl+Arrow goes to from a cell: the last of a run of filled cells,
 * else the next filled one, else the end of the grid. null: the workbook was
 * closed meanwhile.
 */
export async function fileEdge(
  state: LazyWorkbookState,
  sheetId: string,
  from: Cell,
  direction: Direction,
  gridEnd: number,
  isCurrent: () => boolean,
): Promise<number | null> {
  const line = new FileLine(state, sheetId, from, direction, isCurrent)
  const step = direction === Direction.DOWN || direction === Direction.RIGHT ? 1 : -1
  const start = isVertical(direction) ? from.row : from.column
  const limit = step > 0 ? gridEnd : 0
  // What was written this session past the file's last line is in the grid,
  // and at most this far away.
  const last = step > 0 ? Math.min(limit, line.length + CHUNK_LINES) : 0
  const walk = async (): Promise<number> => {
    const inRun = (await line.isFilled(start)) && (await line.isFilled(start + step))
    for (let at = start + step; (last - at) * step >= 0; at += step) {
      if ((await line.isFilled(at)) !== inRun) return inRun ? at - step : at
    }
    return limit
  }
  return walk().catch(unlessGone)
}

/** The first row from `row` on whose cell in `column` is empty; null: the workbook was closed. */
export async function firstEmptyRow(
  state: LazyWorkbookState,
  sheetId: string,
  { row, column }: Cell,
  isCurrent: () => boolean,
): Promise<number | null> {
  const line = new FileLine(state, sheetId, { row, column }, Direction.DOWN, isCurrent)
  const walk = async (): Promise<number> => {
    let at = row
    while (await line.isFilled(at)) at += 1
    return at
  }
  return walk().catch(unlessGone)
}

/** The whole data of a sheet that is not all in the grid; null: the grid knows better. */
export function fileDataRange(state: LazyWorkbookState | null, sheetId: string): IRange | null {
  if (!state || state.flags.preloadComplete || !lazySheetMeta(state, sheetId)) return null
  const extent = lazySheetScreenExtent(state, sheetId)
  if (!extent || extent.rows === 0 || extent.columns === 0) return null
  return { startRow: 0, endRow: extent.rows - 1, startColumn: 0, endColumn: extent.columns - 1 }
}
