/**
 * Dates as documents write them. A find says which day it means and writes another day
 * in the same notation: separators, blanks, zeros, apostrophe and brackets stay.
 */
import { isDay, LASTING, twoDigits, weekdayOf, yearOf, type CivilDate } from './calendar'
import { namedDates } from './date-names'
import { languageIn, type NameForm } from './names'
import { inDigitsOf, keepLongest, piecesOf, plainTwin, type Span } from './scan'
import type { CheckReason } from './types'
import { weekdayBeside } from './weekday'

/** What a find writes in its place, and what the new value leaves open there */
export interface Rewritten {
  text: string
  doubt?: CheckReason
}

export interface DateFind extends Span {
  /** Null where none is written */
  year: number | null
  month: number
  day: number
  /** 0 (Sunday) to 6, when one is written beside it */
  weekday?: number
  /** What the notation itself leaves open */
  doubt?: CheckReason
  write(to: CivilDate): Rewritten
}

/** A date before the weekday beside it was looked for */
export interface DateCore extends Span {
  year: number | null
  month: number
  day: number
  doubt?: CheckReason
  /** Without a weekday beside it this may be a fraction or a list number, or is a decimal */
  bare?: 'to-check' | 'no-date'
  /** Named months: what the name can be. A weekday beside it may tell the language */
  names?: readonly NameForm[]
  write(to: CivilDate): string
}

// ---------------------------------------------------------------------------
// Dates in numbers

/**
 * A notation whose one-digit numbers may carry a zero. Where neither number of a date
 * shows it, the other dates of the text do, and else the habit of the notation.
 */
type Family = 'units' | 'dots' | 'dashes' | 'slashes' | 'year-last' | 'short'
const ZEROS_BY_HABIT: Record<Family, boolean> = {
  units: false,
  dots: false,
  dashes: true,
  slashes: true,
  'year-last': true,
  short: false,
}

interface Shape {
  family: Family
  /** Every character it takes is in one group; `orders` says which groups are the numbers */
  pattern: RegExp
  /** More than one: the numbers can be read in each of these orders */
  orders: readonly { year?: number; month: number; day: number }[]
  /** Said of a date that can be read in more than one order */
  doubt?: CheckReason
  bare?: DateCore['bare']
}

const S = '\\s{0,4}'
const APOSTROPHE = "['’‘‛´`]"
/** "27. 3. 13.": more digits or a point before it make it a version, an address or an amount */
const DOTTED_START = '(?<![\\dA-Za-z]|\\d\\.|\\d\\d\\.\\s{1,4})'
const YEAR_FIRST = { year: 1, month: 3, day: 5 }

const SHAPES: readonly Shape[] = [
  {
    // 2027년 3월 13일, '27년 3월 13일, 2027. 3월 13일, and the same in Chinese characters
    family: 'units',
    pattern: new RegExp(
      `(?<!\\d)(\\d{4}|${APOSTROPHE}\\d{2}|\\d{2}(?=${S}[년年]))(${S}[년年]${S}|\\.${S})` +
        `(\\d{1,2})(${S}[월月]${S})(\\d{1,2})(${S}[일日号號])(?!${LASTING})`,
      'g',
    ),
    orders: [YEAR_FIRST],
  },
  {
    family: 'units',
    pattern: new RegExp(
      `(?<!\\d|\\d${S}[년年]${S})(\\d{1,2})(${S}[월月]${S})(\\d{1,2})(${S}[일日号號])(?!${LASTING})`,
      'g',
    ),
    orders: [{ month: 1, day: 3 }],
  },
  {
    // 2027. 3. 13., '27.3.13, 27. 3. 13.
    family: 'dots',
    pattern: new RegExp(
      `(?<![\\d.A-Za-z])(\\d{4}|${APOSTROPHE}?\\d{2})(\\.${S})(\\d{1,2})(\\.${S})(\\d{1,2})(\\.?)(?!\\.?\\d)`,
      'g',
    ),
    orders: [YEAR_FIRST],
  },
  {
    // 3. 13., but not the first two of "1. 3. 13.(토)", where 1 numbers an item of a list
    family: 'dots',
    pattern: new RegExp(
      `${DOTTED_START}(\\d{1,2})(\\.${S})(\\d{1,2})(\\.)(?!\\d|\\s{1,4}\\d{1,2}\\.(?!\\d))`,
      'g',
    ),
    orders: [{ month: 1, day: 3 }],
    bare: 'to-check',
  },
  {
    // 3.13(토)
    family: 'dots',
    pattern: new RegExp(`${DOTTED_START}(\\d{1,2})(\\.${S})(\\d{1,2})(?![\\d.])`, 'g'),
    orders: [{ month: 1, day: 3 }],
    bare: 'no-date',
  },
  {
    // 2027-03-13. "제2027-3-13호" is the number of a document
    family: 'dashes',
    pattern: new RegExp(
      `(?<![\\dA-Za-z-])(\\d{4}|${APOSTROPHE}?\\d{2})(-)(\\d{1,2})(-)(\\d{1,2})(?!\\d|[-.]\\d|\\s?호)`,
      'g',
    ),
    orders: [YEAR_FIRST],
  },
  {
    // 2027/03/13
    family: 'slashes',
    pattern: new RegExp(
      `(?<![\\dA-Za-z/])(\\d{4}|${APOSTROPHE}\\d{2})(\\s?/\\s?)(\\d{1,2})(\\s?/\\s?)(\\d{1,2})(?![\\d/])`,
      'g',
    ),
    orders: [YEAR_FIRST],
  },
  {
    // 13.03.2027: with dots the day comes first wherever the year is last
    family: 'year-last',
    pattern:
      /(?<![\dA-Za-z]|\d[./-])(\d{1,2})(\.\s{0,2})(\d{1,2})(\2)(\d{4})(?!\d|[./-]\d|\s?[년年])/g,
    orders: [{ day: 1, month: 3, year: 5 }],
  },
  {
    // 13/03/2027, 03-13-2027
    family: 'year-last',
    pattern:
      /(?<![\dA-Za-z]|\d[./-])(\d{1,2})(\u200f?\/\u200f?|-)(\d{1,2})(\2)(\d{4})(?!\d|[./-]\d|\s?[년年])/g,
    orders: [
      { day: 1, month: 3, year: 5 },
      { month: 1, day: 3, year: 5 },
    ],
    doubt: 'day-month-order',
  },
  {
    // 3/13/27, 27/3/13
    family: 'short',
    pattern: /(?<![\dA-Za-z/])(\d{1,2})(\/)(\d{1,2})(\/)(\d{1,2})(?![\d/])/g,
    orders: [YEAR_FIRST, { month: 1, day: 3, year: 5 }, { day: 1, month: 3, year: 5 }],
    doubt: 'two-digit-year',
  },
  {
    // 3/13(토)
    family: 'short',
    pattern: /(?<![\dA-Za-z/]|\/\s|\d[.,:-])(\d{1,2})(\s?\/\s?)(\d{1,2})(?![\d/]|\s\/|[.,]\d)/g,
    orders: [{ month: 1, day: 3 }],
    bare: 'to-check',
  },
]

function numberedDates(text: string, twin: string): DateCore[] {
  const cores: DateCore[] = []
  const zeros = new Map<Family, boolean>()

  const coreOf = (
    match: RegExpExecArray,
    { family, bare }: Shape,
    order: Shape['orders'][number],
  ): DateCore | undefined => {
    const yearText = order.year ? match[order.year]! : ''
    const digits = yearText.length === 4 ? 4 : 2
    const year = yearText ? yearOf(yearText.slice(-digits)) : null
    if (yearText.length === 1 || (year !== null && year < 1000)) return undefined
    const [monthText, dayText] = [match[order.month]!, match[order.day]!]
    const [month, day] = [Number(monthText), Number(dayText)]
    if (!isDay(year, month, day)) return undefined
    const small = month < 10 ? monthText : day < 10 ? dayText : undefined
    if (small && !zeros.has(family)) zeros.set(family, small.length === 2)
    return {
      start: match.index,
      end: match.index + match[0].length,
      year,
      month,
      day,
      bare,
      doubt: yearText.length === 2 ? 'two-digit-year' : undefined,
      write: (to) => {
        const pieces = piecesOf(text, match)
        const put = (group: number, was: string, next: number) => {
          if (Number(was) === next) return
          const shows = [was, monthText, dayText].find((number) => Number(number) < 10)
          const zero = shows ? shows.length === 2 : (zeros.get(family) ?? ZEROS_BY_HABIT[family])
          pieces[group - 1] = inDigitsOf(pieces[group - 1]!, zero ? twoDigits(next) : String(next))
        }
        put(order.month, monthText, to.month)
        put(order.day, dayText, to.day)
        if (order.year && to.year !== year) {
          const written = pieces[order.year - 1]!
          const next = inDigitsOf(written, String(to.year).slice(-digits))
          pieces[order.year - 1] = written.slice(0, -digits) + next
        }
        return pieces.join('')
      },
    }
  }

  for (const shape of SHAPES)
    for (const match of twin.matchAll(shape.pattern)) {
      const first = cores.length
      for (const order of shape.orders) {
        const core = coreOf(match, shape, order)
        if (core) cores.push(core)
      }
      if (cores.length - first > 1) for (const core of cores.slice(first)) core.doubt = shape.doubt
    }
  return cores
}

// ---------------------------------------------------------------------------

/**
 * Every date in a text. Two finds of the same characters are two ways to read them
 * (03/04/2027), each with its doubt; otherwise no two overlap.
 */
export function readDates(text: string): DateFind[] {
  const twin = plainTwin(text)
  if (!/\d/.test(twin)) return []
  const language = languageIn(text)
  const finds: DateFind[] = []
  // a weekday goes to one date only: "3/13 Sat, 3/14"
  let free = 0
  const cores = keepLongest([...numberedDates(text, twin), ...namedDates(text, twin, language)])
  for (const core of cores) {
    const last = finds.at(-1)
    if (last && last.end <= core.start) free = last.end
    const beside = weekdayBeside(text, twin, core, free, language)
    if (core.bare === 'no-date' && !beside) continue
    const noWeekday = core.bare === 'to-check' && !beside ? 'no-weekday' : undefined
    finds.push({
      start: beside?.start ?? core.start,
      end: beside?.end ?? core.end,
      year: core.year,
      month: core.month,
      day: core.day,
      weekday: beside?.day ?? undefined,
      doubt: core.doubt ?? (beside?.day === null ? 'unknown-weekday' : noWeekday),
      write: (to) => {
        const written = core.write(to)
        if (!beside) return { text: written }
        const { before, after, doubt } = beside.write(weekdayOf(to))
        return { text: before + written + after, doubt }
      },
    })
  }
  return finds
}
