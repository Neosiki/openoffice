/**
 * The stored values of a workbook's cells, those that a formula worked out too: what a
 * shared value is linked to is most often a total.
 */
import { readStoredCells } from './files/sheet'
import type { StoredCell } from './files/sheet-cells'
import { cellAddress, parseCell } from './files/sheet-refs'
import type { CellReading } from './types'

/** One number that fills a column says no more with its other thousand cells */
const CELLS_PER_AMOUNT = 100

/** What formulas leave behind the point of a whole number */
const ROUNDING = 1e-6

function amountIn({ number }: StoredCell): number | null {
  if (!number || number.date) return null
  const whole = Math.round(number.serial)
  const isWhole = Math.abs(number.serial - whole) < ROUNDING
  return isWhole && whole > 0 && Number.isSafeInteger(whole) ? whole : null
}

export interface AmountCell {
  value: number
  sheet: string
  cell: string
  label: string
}

/** The cells that hold one of the amounts, in order */
export function amountCellsIn(bytes: Uint8Array, amounts: readonly number[]): AmountCell[] {
  const left = new Map(amounts.map((amount) => [amount, CELLS_PER_AMOUNT]))
  const out: AmountCell[] = []
  const isRead = readStoredCells(bytes, (stored) => {
    const value = amountIn(stored)
    const more = value === null ? 0 : (left.get(value) ?? 0)
    if (value === null || more === 0) return
    left.set(value, more - 1)
    const { sheet, rowLabel } = stored
    out.push({ value, sheet, cell: cellAddress(stored), label: rowLabel ?? '' })
  })
  return isRead ? out : []
}

function readingOf(stored: StoredCell | undefined, cell: string, label: string): CellReading {
  if (!stored || stored.text.trim() === '') return { status: 'empty' }
  const date = stored.number?.date
  if (date) {
    const [first = '', time] = date.text.split(' ')
    return date.kind === 'time'
      ? { status: 'ok', cell, label, kind: 'time', value: (time ?? first).slice(0, 5) }
      : {
          status: 'ok',
          cell,
          label,
          kind: 'date',
          value: first,
          ...(time !== undefined && { time: time.slice(0, 5) }),
        }
  }
  const value = amountIn(stored)
  return value === null
    ? { status: 'not-a-number' }
    : { status: 'ok', cell, label, kind: 'amount', value }
}

export interface LinkedCell {
  sheet: string
  cell: string
  /** The first text of its row, left of it */
  label: string
}

/** What a sheet has in the columns that links point into */
interface SheetRows {
  /** The first text of each row, and its column */
  labels: Map<number, { label: string; column: number }>
  cells: Map<string, StoredCell>
}

/**
 * One answer per link. A row that is not named as it was has moved: the cell is then the one
 * in the same column of the only row with that name. Null when the workbook cannot be read.
 */
export function readLinkedCells(
  bytes: Uint8Array,
  links: readonly LinkedCell[],
): CellReading[] | null {
  const at = links.map(({ cell }) => parseCell(cell))
  const columns = new Set(at.map((position) => position?.column))
  const sheets = new Map(
    links.map(({ sheet }): [string, SheetRows] => [sheet, { labels: new Map(), cells: new Map() }]),
  )
  const isRead = readStoredCells(bytes, (stored) => {
    const { sheet, row, column, rowLabel } = stored
    const rows = sheets.get(sheet)
    if (!rows) return
    if (rowLabel !== undefined && !rows.labels.has(row)) {
      rows.labels.set(row, { label: rowLabel, column })
    }
    if (columns.has(column)) rows.cells.set(cellAddress(stored), stored)
  })
  if (!isRead) return null

  return links.map(({ sheet, label }, n) => {
    const position = at[n]
    const rows = sheets.get(sheet)!
    if (!position || (rows.cells.size === 0 && rows.labels.size === 0)) return { status: 'lost' }
    const { column } = position
    const nameOf = (row: number) => {
      const named = rows.labels.get(row)
      return named && named.column < column ? named.label : ''
    }
    let { row } = position
    if (nameOf(row) !== label) {
      const moved = label ? [...rows.labels.keys()].filter((other) => nameOf(other) === label) : []
      if (moved.length !== 1) return { status: 'lost' }
      row = moved[0]!
    }
    const cell = cellAddress({ row, column })
    return readingOf(rows.cells.get(cell), cell, label)
  })
}
