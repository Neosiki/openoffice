/**
 * A band of rows as the engine's `read_block` sends it (block.rs): the plain
 * cells of each column side by side, and whole records for the few cells a
 * column cannot hold. Reading it here costs one JSON parse and no copy of the
 * cells, so a sheet of millions of cells can be brought in while the grid
 * stays usable (block-load.ts).
 */
import type { WorkbookRangeResult } from '../shared/desktop-api'

export type SheetCellRecord = WorkbookRangeResult['cells'][number]

export interface BlockColumn {
  readonly column: number
  /** First row and length of each unbroken stretch of cells. */
  readonly runs: readonly number[]
  /** One letter per cell: n number, s text, b boolean, e no value. */
  readonly kinds: string
  /** The number, the text's index in `strings`, 1 or 0 for a boolean. */
  readonly values: readonly number[]
  /** Length of each stretch with one style, and its style index plus one. */
  readonly styles: readonly number[]
  /** First row, length and first text of each stretch of filled-down formulas. */
  readonly formulas?: ReadonlyArray<readonly [number, number, string]>
}

export type BlockRowRun = WorkbookRangeResult['rows'][number] & { readonly count: number }

export interface SheetBlock {
  readonly strings: readonly string[]
  readonly columns: readonly BlockColumn[]
  /** Rich text and array formulas. */
  readonly cells: readonly SheetCellRecord[]
  readonly rows: readonly BlockRowRun[]
  readonly merges: WorkbookRangeResult['merges']
  readonly hyperlinks: WorkbookRangeResult['hyperlinks']
  readonly indexedThroughRow: number | null
  readonly indexingComplete: boolean
}

const sumOf = (pairs: readonly number[], first: 0 | 1): number => {
  let sum = 0
  for (let at = first; at < pairs.length; at += 2) sum += pairs[at]!
  return sum
}

export function parseSheetBlock(text: string): SheetBlock {
  const block = JSON.parse(text) as SheetBlock
  const lists = [block.strings, block.columns, block.cells, block.rows, block.merges]
  if (![...lists, block.hyperlinks].every(Array.isArray)) throw new Error('Invalid workbook block.')
  for (const { runs, kinds, values, styles } of block.columns) {
    const count = values.length
    if (kinds.length !== count || sumOf(runs, 1) !== count || sumOf(styles, 0) !== count) {
      throw new Error('Invalid workbook block.')
    }
  }
  return block
}

/** Walks a column in stretches of neighbouring rows with one style (-1: none). */
export function forEachStretch(
  column: BlockColumn,
  visit: (firstRow: number, at: number, count: number, styleIndex: number) => void,
): void {
  const { runs, styles } = column
  let at = 0
  let styleAt = 0
  let styleLeft = styles[0] ?? 0
  for (let run = 0; run < runs.length; run += 2) {
    let row = runs[run]!
    let left = runs[run + 1]!
    while (left > 0) {
      while (styleLeft === 0) {
        styleAt += 2
        styleLeft = styles[styleAt]!
      }
      const count = Math.min(left, styleLeft)
      visit(row, at, count, styles[styleAt + 1]! - 1)
      row += count
      at += count
      left -= count
      styleLeft -= count
    }
  }
}

export function valueAt(
  block: SheetBlock,
  column: BlockColumn,
  at: number,
): SheetCellRecord['value'] {
  const value = column.values[at]!
  switch (column.kinds.charCodeAt(at)) {
    case KIND_TEXT:
      return block.strings[value]!
    case KIND_NUMBER:
      return value
    case KIND_BOOLEAN:
      return value === 1
    default:
      return null
  }
}

export const KIND_NUMBER = 110
export const KIND_TEXT = 115
export const KIND_BOOLEAN = 98
export const KIND_EMPTY = 101

/** The cells `wanted` accepts, as the records `read_range` would send. */
export function blockRecords(
  block: SheetBlock,
  wanted: (row: number, column: number) => boolean,
): SheetCellRecord[] {
  const records = block.cells.filter((cell) => wanted(cell.row, cell.column))
  for (const column of block.columns) {
    forEachStretch(column, (firstRow, at, count, styleIndex) => {
      for (let step = 0; step < count; step += 1) {
        if (!wanted(firstRow + step, column.column)) continue
        records.push({
          row: firstRow + step,
          column: column.column,
          value: valueAt(block, column, at + step),
          ...(styleIndex < 0 ? {} : { styleIndex }),
        })
      }
    })
  }
  return records
}

/** How many cells the block holds. */
export function blockCellCount(block: SheetBlock): number {
  return block.columns.reduce((sum, column) => sum + column.values.length, block.cells.length)
}

/**
 * Texts that repeat across blocks, kept once. A sheet's repeated texts
 * (countries, codes, descriptions) come early and often, so a bounded table
 * finds nearly all of them; texts past the bound are simply not shared.
 */
export class TextPool {
  private readonly texts = new Map<string, string>()

  constructor(private readonly limit = 65_536) {}

  share(text: string): string {
    const known = this.texts.get(text)
    if (known !== undefined) return known
    if (this.texts.size < this.limit) this.texts.set(text, text)
    return text
  }
}
