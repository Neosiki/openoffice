/**
 * What a cell is given when an AI writes a value the way a person would: a date, an amount with
 * its unit or a percentage becomes the number the column holds, and stays a text in a column of texts.
 */
import { dayOf, dayPartOf } from '../files/sheet-dates'
import { isScaled, type NumberFormat, type ShownKind } from '../files/sheet-formats'
import { cellAt, formatOf, type Grid, type GridCell, type GridSheet } from '../files/sheet-grid'
import type { CellPosition } from '../files/sheet-refs'
import { writtenValues } from '../values'
import type { SheetValue } from './types'

/** What a cell can take */
export interface Expected {
  kind: ShownKind
  /** The format of the cell itself says so, and not the cells above and below it */
  isOwn: boolean
  /** The format a number needs in this cell when its own shows no such thing */
  code?: string
  format: NumberFormat
  /** For a date that comes without one */
  year?: number
}

export type Stored =
  | { text: string }
  /** `code`: the format the cell has to get for it */
  | { number: number; code?: string }
  | { problem: string }

/** Cells looked at above and below an empty one, over at most so many rows */
const NEIGHBOURS = 3
const ROWS_AROUND = 60

/** The nearest cells of the column that hold something, by turns above and below */
function neighbours(sheet: GridSheet, { row, column }: CellPosition): GridCell[] {
  const along = (step: 1 | -1): GridCell[] => {
    const out: GridCell[] = []
    for (let n = 1; n <= ROWS_AROUND && out.length < NEIGHBOURS && row + n * step > 0; n++) {
      const cell = cellAt(sheet, { row: row + n * step, column })
      if (cell && cell.kind !== 'empty') out.push(cell)
    }
    return out
  }
  const [above, below] = [along(-1), along(1)]
  return above
    .flatMap((cell, n) => [cell, ...(below[n] ? [below[n]] : [])])
    .concat(below.slice(above.length))
}

/** Stands for something that nobody knows yet */
const IS_OPEN = /^[\s○〇◯□_?.…–—-]+$/

/** A heading, and a name or a number that is kept as a text, stays a text whatever is below it */
function staysText(sheet: GridSheet, { kind, text, row, column }: GridCell): boolean {
  if (kind !== 'text' || IS_OPEN.test(text)) return false
  const above = neighbours(sheet, { row, column }).some((cell) => cell.row < row)
  return !above || /\d/.test(text)
}

/** A number without a format of its own is still a number */
const kindOfNumber = ({ kind }: NumberFormat): ShownKind =>
  kind === 'any' || kind === 'text' ? 'number' : kind

/**
 * What a cell takes: what it holds, else what its format shows, else what the cells above and
 * below it hold. `like`: for a cell of a new row, the one whose look it gets.
 */
export function expectedIn(
  grid: Grid,
  sheet: GridSheet,
  position: CellPosition,
  like?: GridCell,
): Expected {
  const cell = like ?? cellAt(sheet, position)
  const format = formatOf(grid, cell?.style)
  const around = neighbours(sheet, position)
  const dated = [cell, ...around].find((one) => one?.date && one.date.kind !== 'time')
  const year = dated && Number(dated.date!.text.slice(0, 4))
  const more = { format, ...(year !== undefined && { year }) }
  if (!like && cell && staysText(sheet, cell)) return { kind: 'text', isOwn: true, ...more }
  if (cell?.kind === 'number') return { kind: kindOfNumber(format), isOwn: true, ...more }
  if (format.kind !== 'any') return { kind: format.kind, isOwn: true, ...more }

  const near = like && cell?.kind === 'text' ? [cell, ...around] : around
  const number = near.slice(0, 2).find(({ kind }) => kind === 'number')
  if (number) {
    const { code, kind } = formatOf(grid, number.style)
    return {
      kind: kindOfNumber({ code, kind, date: null }),
      isOwn: false,
      ...(kind !== 'any' && kind !== 'text' && { code: code ?? 'yyyy-mm-dd' }),
      ...more,
    }
  }
  // one text alone may be the heading of a column that is still empty
  const texts = near.filter(({ kind }) => kind === 'text').length + (cell?.kind === 'text' ? 1 : 0)
  return { kind: texts > 1 ? 'text' : 'any', isOwn: false, ...more }
}

const PLAIN_NUMBER = /^[-+]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?$/
const WITH_UNIT = /^([^\d+-]*)([-+]?[\d,]*\d(?:\.\d+)?)(\D*)$/
const CURRENCY = /^[\p{Sc}원円元]?$/u
/** Nothing but figures and the signs between them: meant as a number or a date, and none */
const ONLY_FIGURES = /^[\d\s.,/:-]+$/
/** A number has 15 digits at most; a longer one, and one that begins with 0, names something */
const IS_NAME = /^[-+]?0\d|^\d{16}/

const numberIn = (text: string): number => Number(text.replaceAll(',', ''))

function readNumber(text: string, { code = '' }: NumberFormat): number | null {
  if (PLAIN_NUMBER.test(text)) return numberIn(text)
  const [amount, other] = writtenValues(text)
  if (amount?.kind === 'amount' && !other && amount.start === 0 && amount.end === text.length) {
    return Number(amount.value)
  }
  const [, before = '', figures = '', after = ''] = WITH_UNIT.exec(text) ?? []
  const isShown = (unit: string) => CURRENCY.test(unit.trim()) || code.includes(unit.trim())
  return PLAIN_NUMBER.test(figures) && isShown(before) && isShown(after) ? numberIn(figures) : null
}

function readDate(text: string, { kind, year }: Expected, from1904: boolean): number | null {
  const values = writtenValues(text)
  const [first, second] = values
  const rest = values.reduceRight(
    (left, { start, end }) => left.slice(0, start) + left.slice(end),
    text,
  )
  if (!first || /[^\s,T]/.test(rest)) return null
  const time = [first, second].find((value) => value?.kind === 'time')
  const date = [first, second].find((value) => value?.kind === 'date')
  if (values.length !== [time, date].filter(Boolean).length) return null
  if (kind === 'time' ? date || !time : !date || (kind === 'date' && time)) return null
  const part = time ? dayPartOf(String(time.value)) : 0
  if (!date) return part
  const day = date.value ?? (year === undefined ? null : `${year}-${date.monthDay}`)
  try {
    return day === null ? null : dayOf(String(day), from1904) + part
  } catch {
    return null
  }
}

const HOW = {
  date: 'This cell holds a date. Give it as a text: "YYYY-MM-DD".',
  time: 'This cell holds a time of day. Give it as a text: "HH:MM".',
  datetime: 'This cell holds a date with a time. Give both as a text: "YYYY-MM-DD HH:MM".',
  percent: 'This cell shows a percentage. Give it as a text with its sign: "25%".',
  number: 'This cell holds a number and shows no percentage. Give the number alone: 1200000.',
  scaled: 'This cell shows its number in thousands or millions. Give the whole number.',
} as const

const isDated = (kind: ShownKind): kind is 'date' | 'time' | 'datetime' =>
  kind === 'date' || kind === 'time' || kind === 'datetime'

/** `given` is neither null nor a formula */
export function readValue(
  given: Exclude<SheetValue, null>,
  expected: Expected,
  from1904: boolean,
): Stored {
  const { kind, isOwn, format, code } = expected
  const asNumber = (number: number): Stored => ({ number, ...(code !== undefined && { code }) })
  if (typeof given === 'number') {
    if (!Number.isFinite(given)) return { problem: 'This is no number.' }
    if (kind === 'text') return { text: String(given) }
    if (isDated(kind) && isOwn) return { problem: HOW[kind] }
    // 0.5 may mean a half or half a percent
    if (kind === 'percent' && given !== 0) return { problem: HOW.percent }
    return kind === 'number' || kind === 'percent' ? asNumber(given) : { number: given }
  }
  const text = given.trim()
  if (kind === 'text' || !/\d/.test(text)) return { text: given }
  if (isDated(kind)) {
    const serial = readDate(text, expected, from1904)
    if (serial !== null) return asNumber(serial)
    if (isOwn && ONLY_FIGURES.test(text)) return { problem: HOW[kind] }
  } else if (kind === 'percent') {
    const figures = /^(.*\d)\s*%$/.exec(text)?.[1]
    // without the noise of a division
    if (figures && PLAIN_NUMBER.test(figures)) return asNumber(Number(`${numberIn(figures)}e-2`))
    if (ONLY_FIGURES.test(text)) return { problem: HOW.percent }
  } else if (kind === 'number') {
    const number = readNumber(text, format)
    // "1,200" beside others in thousands may be 1,200 or 1,200,000: only a bare number is clear
    if (number !== null && isScaled(format) && !/^[-+]?\d+(?:\.\d+)?$/.test(text)) {
      return { problem: HOW.scaled }
    }
    if (number !== null) return asNumber(number)
    if (/^[-+\d.,\s]+%$/.test(text) || (isOwn && /^[\d.,\s]+$/.test(text))) {
      return { problem: HOW.number }
    }
  }
  const isNumber = PLAIN_NUMBER.test(text) && !IS_NAME.test(text)
  return isNumber && !isOwn ? { number: numberIn(text) } : { text: given }
}
