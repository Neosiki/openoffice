/**
 * References as the app's own calculation reads them: a formula filled down a
 * column reads the same ranges over and over, so what one row worked out about
 * a range (its total, where a value sits in it) is kept for the next.
 */
import type { ICellData, Nullable } from '@univerjs/core'

import { MAX_GRID_ROWS } from '@genoffice/xlsx-gateway/shared/grid-bounds'

import type { FormulaNode, RangeNode } from './formula-parse'
import {
  cellScalar,
  compareScalars,
  FormulaError,
  isError,
  matchKey,
  UNSURE,
  type Criterion,
  type MatchKey,
  type Scalar,
} from './formula-scalars'
import type { TablePlaces } from './structured-references'
import { digits15, doubt } from './text-numbers'
import { comparableInAnyWidth } from './text-order'

export type CellRows = Record<number, Record<number, Nullable<ICellData>> | undefined>

export interface SheetView {
  readonly id: string
  readonly rows: CellRows
  /** The last row and column that hold a cell. */
  readonly lastRow: number
  readonly lastColumn: number
}

export interface WorkbookView {
  sheet(name: string): SheetView | undefined
  /** Defined names, lowercased. */
  readonly names: ReadonlyMap<string, FormulaNode>
  readonly tables?: TablePlaces
  readonly date1904: boolean
  /** Today's day number and the time of day as its fraction. */
  now(): number
  /** For a row of the sheet, 1: a filter hides it, 2: it is hidden otherwise. */
  hidden(sheetId: string): (row: number) => 0 | 1 | 2
  /** For a cell of the sheet, whether it holds a subtotal, which other subtotals pass over. */
  isSubtotal(sheetId: string): (row: number, column: number) => boolean
}

/** The cells a formula was filled into. */
export interface Host {
  readonly sheet: SheetView
  readonly firstRow: number
  readonly lastRow: number
  readonly column: number
}

export class Totals {
  sum = 0
  numbers = 0
  /** Cells that are not empty, and those of them that hold a text of no length. */
  filled = 0
  blankTexts = 0
  min = Infinity
  max = -Infinity
  /** The number added last. */
  lastNumber = 0
  error: FormulaError | null = null

  add(value: Scalar): void {
    if (value === null) return
    this.filled += 1
    if (typeof value === 'number') {
      this.sum += value
      this.lastNumber = value
      this.numbers += 1
      if (value < this.min) this.min = value
      if (value > this.max) this.max = value
    } else if (value === '') this.blankTexts += 1
    else if (isError(value)) this.error ??= value
  }
}

/** The rows of a column by what COUNTIF and its kin find their cells as. */
interface KeyIndex {
  readonly rows: Map<MatchKey, number[]>
  readonly hasNumbers: boolean
  /** Texts that may stand for a number, by those they may stand for; null: not looked at yet. */
  doubts: { readonly byNumber: Map<number, string[]>; readonly count: number } | null
}

/** What was worked out during one calculation. Only finished cells are read, so nothing goes stale. */
export class Findings {
  readonly totals = new Map<string, Totals>()
  readonly firstRows = new Map<string, Map<MatchKey, number>>()
  readonly emptyRows = new Map<string, number>()
  readonly rowsByKey = new Map<string, KeyIndex>()
  readonly numbers = new Map<string, Float64Array>()
  /** The rows of a column that hold a number, or a text. */
  readonly rowsOfKind = new Map<string, readonly number[]>()

  /** `ahead`: cells further down may still change, so nothing may be read before its turn. */
  constructor(readonly ahead: boolean) {}
}

const known = <T>(map: Map<string, T>, key: string, make: () => T): T => {
  let value = map.get(key)
  if (value === undefined) map.set(key, (value = make()))
  return value
}

export class Area {
  readonly left: number
  readonly right: number
  /** The same cells for every row of the host. */
  readonly fixed: boolean
  /** The rows it covers for the host row it was last set to. */
  first = 0
  last = 0
  private end = 0
  private running: { first: number; last: number; totals: Totals } | null = null

  constructor(
    readonly sheet: SheetView,
    private readonly node: RangeNode,
    private readonly host: Host,
    private readonly findings: Findings,
  ) {
    this.left = node.startColumn ?? 0
    this.right = node.endColumn ?? sheet.lastColumn
    this.fixed = (!node.startMoves && !node.endMoves) || host.firstRow === host.lastRow
    this.at(host.firstRow)
  }

  /** Rows as written: a whole column is as long as any other whole column. */
  get height(): number {
    const { startRow, endRow, startMoves, endMoves } = this.node
    if (startRow === null || endRow === null) return Infinity
    return startMoves === endMoves || this.fixed ? endRow - startRow + 1 : NaN
  }

  get width(): number {
    return this.right - this.left + 1
  }

  /** Whether both have as many rows as each other in every row of the host. */
  growsLike(other: Area): boolean {
    if (!Number.isNaN(this.height)) return this.height === other.height
    const [mine, theirs] = [this.node, other.node]
    return (
      Number.isNaN(other.height) &&
      mine.startMoves === theirs.startMoves &&
      mine.endRow! - mine.startRow! === theirs.endRow! - theirs.startRow!
    )
  }

  /** How many rows it covers for the host row it is set to, empty ones past the last cell too. */
  get rowCount(): number {
    return this.end - this.first + 1
  }

  get isCell(): boolean {
    return this.height === 1 && this.width === 1
  }

  at(row: number): this {
    const moved = row - this.host.firstRow
    const { startRow, endRow, startMoves, endMoves } = this.node
    const start = (startRow ?? 0) + (startMoves ? moved : 0)
    const end = endRow === null ? MAX_GRID_ROWS - 1 : endRow + (endMoves ? moved : 0)
    this.first = Math.min(start, end)
    this.end = Math.max(start, end)
    this.last = Math.min(this.end, this.sheet.lastRow)
    return this
  }

  read(row: number, column: number): Scalar {
    return cellScalar(this.sheet.rows[row]?.[column])
  }

  private key(column: number | '*', first = this.first, last = this.last): string {
    const columns = column === '*' ? `${this.left}-${this.right}` : column
    return `${this.sheet.id}:${columns}:${first}:${last}`
  }

  /** The totals of the rows it is set to. */
  totals(): Totals {
    const { running, first, last } = this
    // A range that only grows (a running total) goes on from the row before.
    if (running && running.first === first && running.last <= last) {
      this.include(running.totals, running.last + 1, last)
      running.last = last
      return running.totals
    }
    const count = (): Totals => this.include(new Totals(), first, last)
    if (this.fixed) return known(this.findings.totals, this.key('*'), count)
    const totals = count()
    this.running = { first, last, totals }
    return totals
  }

  private include(totals: Totals, first: number, last: number): Totals {
    const { rows } = this.sheet
    for (let row = first; row <= last; row += 1) {
      const cells = rows[row]
      if (!cells) continue
      for (let column = this.left; column <= this.right; column += 1) {
        totals.add(cellScalar(cells[column]))
      }
    }
    return totals
  }

  /** Its numbers in ascending order, or the first error among its cells. */
  sortedNumbers(): Float64Array | FormulaError {
    const { error } = this.totals()
    if (error) return error
    const collect = (): Float64Array => {
      const numbers: number[] = []
      for (let row = this.first; row <= this.last; row += 1) {
        for (let column = this.left; column <= this.right; column += 1) {
          const value = this.read(row, column)
          if (typeof value === 'number') numbers.push(value)
        }
      }
      return Float64Array.from(numbers).sort()
    }
    return this.fixed ? known(this.findings.numbers, this.key('*'), collect) : collect()
  }

  /**
   * The first row whose cell in `column` is this very value; -1: none. Texts are
   * the same letter case aside, or `loosely` as XLOOKUP has it.
   */
  firstRowOf(column: number, value: number | string | boolean, loosely = false): number {
    const keyOf = <T>(cell: T): T | string =>
      typeof cell !== 'string' ? cell : loosely ? comparableInAnyWidth(cell) : cell.toLowerCase()
    const wanted = keyOf(value)
    if (!this.fixed || this.last - this.first < 16) {
      for (let row = this.first; row <= this.last; row += 1) {
        if (keyOf(this.read(row, column)) === wanted) return row
      }
      return -1
    }
    const index = known(this.findings.firstRows, `${this.key(column)}:${loosely}`, () => {
      const rows = new Map<MatchKey, number>()
      for (let row = this.first; row <= this.last; row += 1) {
        const cell = this.read(row, column)
        if (cell === null || isError(cell)) continue
        const key = keyOf(cell)
        if (!rows.has(key)) rows.set(key, row)
      }
      return rows
    })
    return index.get(wanted) ?? -1
  }

  /** The first row whose cell in `column` is empty, past the last cell if need be; -1: none. */
  firstEmptyRow(column: number): number {
    const look = (): number => {
      let row = this.first
      while (row <= this.last && this.read(row, column) !== null) row += 1
      return row <= this.end ? row : -1
    }
    return this.fixed ? known(this.findings.emptyRows, this.key(column), look) : look()
  }

  /**
   * The rows whose cell in `column` meets a criterion that asks for one value,
   * ascending; null when it is not worth, or not safe, to look at all of them
   * at once.
   */
  rowsOf(column: number, criterion: Criterion): readonly number[] | null {
    const { key } = criterion
    if (key === undefined) return null
    let { first, last } = this
    if (!this.fixed) {
      if (this.findings.ahead) return null
      const { first: atFirst, last: atLast } = this
      const start = this.at(this.host.firstRow)
      const [low, high] = [start.first, start.last]
      this.at(this.host.lastRow)
      ;[first, last] = [Math.min(low, this.first), Math.max(high, this.last)]
      ;[this.first, this.last] = [atFirst, atLast]
    }
    if (last - first < 16) return null
    const index = known(this.findings.rowsByKey, this.key(column, first, last), () =>
      this.keyIndex(column, first, last),
    )
    if (mayMeetMore(index, criterion)) throw UNSURE
    return index.rows.get(key) ?? []
  }

  private keyIndex(column: number, first: number, last: number): KeyIndex {
    const rows = new Map<MatchKey, number[]>()
    // The same texts come again and again, and reading one takes a while.
    const keys = new Map<string, MatchKey | null>()
    let hasNumbers = false
    for (let row = first; row <= last; row += 1) {
      const value = this.read(row, column)
      const isText = typeof value === 'string'
      let found = isText ? keys.get(value) : undefined
      if (found === undefined) {
        found = matchKey(value)
        if (isText) keys.set(value, found)
      }
      if (found === null) continue
      if (typeof found === 'number') hasNumbers = true
      const list = rows.get(found)
      if (list) list.push(row)
      else rows.set(found, [row])
    }
    return { rows, hasNumbers, doubts: null }
  }

  /**
   * The row a lookup takes for the nearest value that is not past `value`; -1:
   * none. Excel halves the range, goes down past cells of another kind, and
   * stops at an equal one, or the last of those that follow it. In cells out of
   * order that alone tells which one it finds.
   */
  nearestRow(column: number, value: number | string): number {
    const kind = typeof value
    const rows = this.fixed
      ? known(this.findings.rowsOfKind, `${this.key(column)}:${kind}`, () => {
          const found: number[] = []
          for (let row = this.first; row <= this.last; row += 1) {
            if (typeof this.read(row, column) === kind) found.push(row)
          }
          return found
        })
      : null
    const nextOfKind = (from: number): number => {
      if (rows) return rows[lowerBound(rows, from)] ?? Infinity
      let row = from
      while (row <= this.last && typeof this.read(row, column) !== kind) row += 1
      return row <= this.last ? row : Infinity
    }
    const order = (row: number): number =>
      compareScalars(this.read(row, column) as number | string, value)
    let low = this.first
    let high = this.end
    let best = -1
    while (low <= high) {
      const middle = low + ((high - low) >> 1)
      const at = nextOfKind(middle)
      if (at > high) {
        high = middle - 1
        continue
      }
      const compared = order(at)
      if (compared > 0) high = at - 1
      else {
        best = at
        low = at + 1
      }
      if (compared !== 0) continue
      while (
        best < this.last &&
        typeof this.read(best + 1, column) === kind &&
        order(best + 1) === 0
      ) {
        best += 1
      }
      break
    }
    return best
  }
}

/**
 * Whether the criterion may be met by more cells than those found under its
 * key: by a number the text it asks for may stand for, or the other way round.
 */
function mayMeetMore(index: KeyIndex, { key, doubt: numbers }: Criterion): boolean {
  if (numbers === undefined && typeof key !== 'number') return false
  if (!index.doubts) {
    const byNumber = new Map<number, string[]>()
    let count = 0
    for (const text of index.rows.keys()) {
      const mayBe = typeof text === 'string' ? doubt(text) : undefined
      if (mayBe === undefined) continue
      count += 1
      for (const number of mayBe ?? []) {
        const texts = byNumber.get(number)
        if (texts) texts.push(text as string)
        else byNumber.set(number, [text as string])
      }
    }
    index.doubts = { byNumber, count }
  }
  const { byNumber, count } = index.doubts
  if (numbers === undefined) return byNumber.has(key as number)
  if (numbers === null) return index.hasNumbers || count > (index.rows.has(key!) ? 1 : 0)
  return numbers.some((number) => {
    const others = byNumber.get(digits15(number)) ?? []
    return index.rows.has(digits15(number)) || others.some((text) => text !== key)
  })
}

/** The position of the first row in an ascending list that is not above `row`. */
export function lowerBound(rows: readonly number[], row: number): number {
  let low = 0
  let high = rows.length
  while (low < high) {
    const middle = (low + high) >> 1
    if (rows[middle]! < row) low = middle + 1
    else high = middle
  }
  return low
}
