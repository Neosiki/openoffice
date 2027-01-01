/**
 * The order a sort puts rows in, as Excel has it: numbers, texts, FALSE and
 * TRUE, errors, and blank cells last whichever way it goes.
 *
 * Univer's own compares two cells at a time and prepares both texts for it each
 * time, which takes a minute for half a million rows. Here every value gets its
 * place first, and the rows are compared by number.
 */
import { CellValueType, type ICellData, type Nullable } from '@univerjs/core'

import { formulaError } from './formula-scalars'
import { compareTextKeys, textKey } from './text-order'

export interface SortRule {
  readonly column: number
  readonly descending: boolean
}

const NUMBER = 0
const TEXT = 1
const BOOLEAN = 2
const ERROR = 3
const BLANK = 4

function valueOf(cell: Nullable<ICellData>): string | number | boolean | null {
  const text = cell?.p?.body?.dataStream
  if (text !== undefined) return text.replace(/\r\n$/, '')
  const v = cell?.v
  if (cell === null || cell === undefined || v === null || v === undefined) return null
  if (cell.t === CellValueType.BOOLEAN) return v === true || v === 1 || v === '1'
  if (cell.t === CellValueType.NUMBER) return Number.parseFloat(`${v}`)
  if (cell.t === CellValueType.FORCE_STRING) return `${v}`
  return v
}

/** What the rows have in one column, as numbers to compare. */
function placesOf(
  rows: readonly number[],
  read: (row: number) => Nullable<ICellData>,
): {
  kinds: Uint8Array
  places: Float64Array
} {
  const kinds = new Uint8Array(rows.length)
  const places = new Float64Array(rows.length)
  const texts = new Map<string, number>()
  const values = rows.map((row, at) => {
    const cell = read(row)
    const value = valueOf(cell)
    if (value === null) kinds[at] = BLANK
    else if (typeof value === 'number') {
      kinds[at] = Number.isNaN(value) ? ERROR : NUMBER
      places[at] = Number.isNaN(value) ? 0 : value
    } else if (typeof value === 'boolean') {
      kinds[at] = BOOLEAN
      places[at] = Number(value)
    } else if (
      cell?.t !== CellValueType.FORCE_STRING &&
      cell?.p?.body?.dataStream === undefined &&
      formulaError(value)
    )
      kinds[at] = ERROR
    else {
      kinds[at] = TEXT
      texts.set(value, 0)
    }
    return value
  })
  const sorted = [...texts.keys()].map(textKey).sort(compareTextKeys)
  let place = 0
  sorted.forEach((entry, at) => {
    if (at > 0 && compareTextKeys(sorted[at - 1]!, entry) !== 0) place += 1
    texts.set(entry.text, place)
  })
  values.forEach((value, at) => {
    if (kinds[at] === TEXT) places[at] = texts.get(value as string)!
  })
  return { kinds, places }
}

/**
 * The rows sorted: for each of `rows`, from the first, the one that belongs in
 * its place. Rows that are the same by every rule keep their order.
 */
export function sortedRows(
  rows: readonly number[],
  rules: readonly SortRule[],
  cellAt: (row: number, column: number) => Nullable<ICellData>,
): number[] {
  const keys = rules.map(({ column, descending }) => ({
    ...placesOf(rows, (row) => cellAt(row, column)),
    way: descending ? -1 : 1,
  }))
  const order = Array.from(rows, (_row, at) => at)
  order.sort((a, b) => {
    for (const { kinds, places, way } of keys) {
      const [left, right] = [kinds[a]!, kinds[b]!]
      if (left !== right) {
        if (left === BLANK || right === BLANK) return left - right
        return (left - right) * way
      }
      const [from, to] = [places[a]!, places[b]!]
      if (from !== to) return from < to ? -way : way
    }
    return a - b
  })
  return order.map((at) => rows[at]!)
}
