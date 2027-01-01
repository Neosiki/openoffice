/**
 * Texts as numbers, the way Excel takes them in a calculation and in a
 * criterion: "1,234", "5%", "2026-03-05", "9:30". What some of them come to
 * depends on the settings of the computer ("3/4" is a day in March, or one in
 * April), and `UNSURE` is thrown. Compared with Excel's VALUE and COUNTIF.
 */

/** Thrown where Excel's result is not known here: Univer's engine calculates the cell then. */
export const UNSURE = new Error('Excel’s result for this cell is not known here')

const DAY_MS = 86_400_000
const DAY_SECONDS = 86_400
/// Serial number of 1970-01-01; Excel counts a 1900-02-29 that never was, so
/// the days before it sit one lower.
const UNIX_DAY = 25_569
const LEAP_DAY_1900 = 60
export const LAST_DAY = 2_958_465

/** The serial number of a day; months and days out of range run over, as in DATE. */
export function daySerial(year: number, month: number, day: number): number {
  const serial = Date.UTC(year, month - 1, day) / DAY_MS + UNIX_DAY
  if (year === 1900 && month === 2 && day === 29) return LEAP_DAY_1900
  return serial <= LEAP_DAY_1900 ? serial - 1 : serial
}

export interface DateParts {
  readonly year: number
  readonly month: number
  readonly day: number
}

export function datePartsOf(day: number): DateParts {
  if (day === LEAP_DAY_1900) return { year: 1900, month: 2, day: 29 }
  if (day === 0) return { year: 1900, month: 1, day: 0 }
  const date = new Date((day - UNIX_DAY + (day < LEAP_DAY_1900 ? 1 : 0)) * DAY_MS)
  return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate() }
}

/** The serial number of a day there is; null: there is none. */
function serialOf(year: number, month: number, day: number): number | null {
  if (year < 1900 || year > 9999 || month < 1 || month > 12 || day < 1 || day > 31) return null
  const serial = daySerial(year, month, day)
  return datePartsOf(serial).day === day ? serial : null
}

const MOST_DIGITS = 15

/** Excel shows and compares 15 digits of a number. */
export const digits15 = (value: number): number =>
  Number.isInteger(value) ? value : Number(value.toPrecision(MOST_DIGITS))

/** The number written: Excel reads 15 digits and takes zeros for the rest. Null: too large, or too small. */
function written(text: string): number | null {
  if (text.length <= MOST_DIGITS && !/e/i.test(text)) return Number(text)
  let digits = 0
  const mantissa = /^[^e]*/i.exec(text)![0]
  const kept = mantissa.replace(/\d/g, (digit) => {
    if (digits > 0 || digit !== '0') digits += 1
    return digits > MOST_DIGITS ? '0' : digit
  })
  const number = Number(kept + text.slice(mantissa.length))
  return Number.isFinite(number) && (number !== 0 || digits === 0) ? number : null
}

const PLAIN_NUMBER = /^ *[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)? *$/
const GROUPED_NUMBER = /^ *[+-]?[1-9]\d{0,2}(?:,\d{3})+(?:\.\d*)? *$/
const PERCENTAGE = /^ *([+-]?(?:\d+\.?\d*|\.\d+)) *% *$/
const TIME_TEXT = /^ *(\d{1,2}|[1-9]\d{2,3}):(\d{1,2})(?::(\d{1,2}))? *$/
const TWELVE_HOUR_TIME = /^ *(\d{1,2})(?::(\d{1,2})(?::(\d{1,2}))?)? +([ap])m? *$/i
const DATE_TEXT = /^ *(\d{4})([-/])(\d{1,2})\2(\d{1,2})(?: +(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)? *$/

const partOfDay = (hours: string, minutes: string, seconds = '0'): number =>
  (Number(hours) * 3600 + Number(minutes) * 60 + Number(seconds)) / DAY_SECONDS

/// Digits and signs of East Asian fonts mean what the plain ones do.
const halfWidth = (text: string): string =>
  text.replace(/[\uff01-\uff5e]/g, (sign) => String.fromCharCode(sign.charCodeAt(0) - 0xfee0))

/** The number a text stands for in a calculation; null: none. */
export function textNumber(source: string): number | null {
  if (PLAIN_NUMBER.test(source)) return written(source)
  const text = halfWidth(source)
  if (!/\d/.test(text)) return null
  if (text !== source && PLAIN_NUMBER.test(text)) return written(text)
  if (GROUPED_NUMBER.test(text)) return written(text.replaceAll(',', ''))
  const percentage = PERCENTAGE.exec(text)
  // Apply the scale while reading the digits, before an oversized mantissa can overflow.
  if (percentage) return written(percentage[1]! + 'e-2')
  const time = TIME_TEXT.exec(text)
  if (time) return partOfDay(time[1]!, time[2]!, time[3])
  const half = TWELVE_HOUR_TIME.exec(text)
  if (half) {
    const hours = Number(half[1])
    if (hours < 1 || hours > 12) return null
    const morning = partOfDay(String(hours % 12), half[2] ?? '0', half[3])
    return half[4]!.toLowerCase() === 'p' ? morning + 0.5 : morning
  }
  const date = DATE_TEXT.exec(text)
  if (date) {
    const day = serialOf(Number(date[1]), Number(date[3]), Number(date[4]))
    if (day === null || date[5] === undefined) return day
    return day + partOfDay(date[5], date[6]!, date[7])
  }
  if (!mayBeNumber(text) || readings(text)?.length === 0) return null
  throw UNSURE
}

/**
 * The number a criterion asks for, or a cell is found as, in COUNTIF and its
 * kin. With a space before it a date or a time is a mere text there.
 */
export function soughtNumber(text: string): number | null {
  if (!text.startsWith(' ')) return textNumber(text)
  const normalized = halfWidth(text)
  const isMoment = [DATE_TEXT, TIME_TEXT, TWELVE_HOUR_TIME].some((form) => form.test(normalized))
  return isMoment ? null : textNumber(normalized)
}

/**
 * The numbers a text may stand for, one or another by the settings of the
 * computer; null: any at all. Undefined where there is no doubt.
 */
export function doubt(text: string): readonly number[] | null | undefined {
  try {
    soughtNumber(text)
    return undefined
  } catch (error) {
    if (error !== UNSURE) throw error
    return readings(halfWidth(text))
  }
}

const UNITS = {
  year: '년年',
  month: '월月',
  day: '일日',
  hour: '시時时',
  minute: '분分',
  second: '초秒',
}
const UNIT_LETTERS = Object.values(UNITS).join('')
const HAS_UNIT = new RegExp(`[${UNIT_LETTERS}]`)
const WITH_UNIT = new RegExp(`(\\d+) *([${UNIT_LETTERS}])`, 'g')
const HALF_OF_DAY = /[ap]m|오전|오후|午前|午後|上午|下午/gi
/// What else dates, times and amounts are written with. A space that does not
/// break a line stands between thousands in some countries.
const MARKS = /^(?:[\d .,:/()+\-%$₩￦\\€£¥'\p{L}]|(?<=\d)[\u00a0\u202f](?=\d{3}))+$/u
const EXPONENT = /(?<=[\d.])e(?=[+-]?\d)/gi

/** Whether there is nothing in a text that no number, date or time has. */
function mayBeNumber(text: string): boolean {
  const words = text.replace(EXPONENT, '').match(/\p{L}+/gu) ?? []
  return words.every(isDateWord) && MARKS.test(text)
}

const dateWords = new Map<string, boolean>()

function isDateWord(word: string): boolean {
  let known = dateWords.get(word)
  if (known === undefined) {
    const rest = word.replace(HALF_OF_DAY, '')
    known = [...rest].every((letter) => UNIT_LETTERS.includes(letter)) || monthOf(word) !== null
    // Words of codes and names come here as well; few of them are worth keeping.
    if (dateWords.size > 10_000) dateWords.clear()
    dateWords.set(word, known)
  }
  return known
}

/** Names of the months in English and in the language of the computer. */
let monthNames: readonly (readonly [name: string, month: number])[] | null = null

/** The month a word names: three of its letters will do. */
function monthOf(word: string): number | null {
  if (word.length < 3) return null
  monthNames ??= ['en', undefined].flatMap((language) =>
    (['long', 'short'] as const).flatMap((length) => {
      const format = new Intl.DateTimeFormat(language, { month: length, timeZone: 'UTC' })
      return Array.from({ length: 12 }, (_unused, month) => {
        const name = format
          .format(Date.UTC(2026, month, 1))
          .toLowerCase()
          .replace(/\.$/, '')
        return [name, month + 1] as const
      })
    }),
  )
  const start = word.toLowerCase()
  return monthNames.find(([name]) => name.startsWith(start))?.[1] ?? null
}

/**
 * All numbers Excel may take a text for under one setting or another; none: it
 * is no number anywhere. Null: not known.
 */
function readings(source: string): readonly number[] | null {
  const text = source.trim().toLowerCase()
  const found = ((): readonly (number | null)[] | null => {
    if (HAS_UNIT.test(text)) return ofUnits(text)
    if (text.includes(':') || text.search(HALF_OF_DAY) >= 0) return ofTime(text)
    if (/\p{L}{3}/u.test(text)) return ofMonthName(text)
    if (/^[\d ./()+-]+$/.test(text)) return ofGroups(text)
    return ofAmount(text)
  })()
  return found && [...new Set(found.filter((one) => one !== null).map(digits15))]
}

/** 2026년 3월 5일, 9시 30분. One of these alone is a text. */
function ofUnits(text: string): readonly (number | null)[] | null {
  const parts = new Map<string, string>()
  const rest = text.replace(WITH_UNIT, (_all, digits: string, unit: string) => {
    const name = Object.entries(UNITS).find(([, letters]) => letters.includes(unit))![0]
    parts.set(name, digits)
    return ''
  })
  if (parts.size < 2) return []
  const [year, month, day] = ['year', 'month', 'day'].map((name) => parts.get(name))
  const [hour, minute, second] = ['hour', 'minute', 'second'].map((name) => parts.get(name))
  const halves = halvesOf(rest)
  const isBare = rest.replace(HALF_OF_DAY, '').trim() === ''
  // Two digits may be a year of another calendar.
  if (!isBare || (year !== undefined && year.length !== 4)) return null
  if (hour !== undefined) {
    const time = partOfDay(hour, minute ?? '0', second)
    return year === undefined && month === undefined && day === undefined
      ? halves.map((half) => time + half)
      : null
  }
  if (month === undefined) return []
  return [serialOf(Number(year ?? new Date().getFullYear()), Number(month), Number(day ?? 1))]
}

/** What "p.m." may add to a time, or take away from 12 o'clock. */
const halvesOf = (text: string): number[] => (text.search(HALF_OF_DAY) < 0 ? [0] : [0, 0.5, -0.5])

/** 9:30 PM, 9 PM, 9:30:15.5, 3/5 9:30 */
function ofTime(text: string): readonly (number | null)[] | null {
  const halves = halvesOf(text)
  const bare = text.replace(HALF_OF_DAY, ' ').trim()
  if (/^\d{1,2}$/.test(bare)) return halves.map((half) => partOfDay(bare, '0') + half)
  const parts = /^(.*?)(?<![\d:])(\d{1,4}):(\d{0,3})(?::(\d{0,3}(?:\.\d*)?))?(?![\d:])(.*)$/.exec(
    bare,
  )
  if (!parts) return /:[^:]*:[^:]*:/.test(bare) ? [] : null
  const [, before = '', hours = '', minutes = '', seconds = '0', after = ''] = parts
  const rest = `${before} ${after}`.trim()
  const days = rest === '' ? [0] : readings(rest)
  // Thousandths of a second are as fine as it gets.
  const time = partOfDay(hours, minutes, seconds.replace(/(?<=\.\d{3})\d+/, ''))
  return days && days.flatMap((day) => halves.map((half) => day + time + half))
}

/** The years two or four digits stand for. */
function yearsOf(digits: string): number[] {
  if (digits.length === 4) return [Number(digits)]
  return digits.length < 3 ? [1900 + Number(digits), 2000 + Number(digits)] : []
}

/** Mar 5, 5-Mar-21, March 2021 */
function ofMonthName(text: string): readonly (number | null)[] | null {
  const months = text.match(/\p{L}+/gu)!.map(monthOf)
  const [month] = months
  const [a, b, ...more] = text.match(/\d+/g)!
  if (months.length > 1 || !month || a === undefined || more.length > 0) return null
  if (b !== undefined) {
    return [
      ...yearsOf(b).map((year) => serialOf(year, month, Number(a))),
      ...yearsOf(a).map((year) => serialOf(year, month, Number(b))),
    ]
  }
  const thisYear = serialOf(new Date().getFullYear(), month, Number(a))
  return [thisYear, ...yearsOf(a).map((year) => serialOf(year, month, 1))]
}

/** What has only digits, spaces and the signs between the parts of a date. */
function ofGroups(text: string): readonly (number | null)[] {
  const fraction = /^([-+]?)(\d+) +(\d+)\/(\d+)$/.exec(text)
  if (fraction) {
    const size = Number(fraction[2]) + Number(fraction[3]) / Number(fraction[4])
    return Number.isFinite(size) ? [fraction[1] === '-' ? -size : size] : []
  }
  const groups = text.match(/\d+/g)!
  const isWhole = groups.length === 1 || /^[-+( ]*\d{1,3}([. ])\d{3}(?:\1\d{3})*[) ]*$/.test(text)
  if (isWhole) {
    const size = groups.length === 1 ? Number(text.replace(/[^\d.]/g, '')) : Number(groups.join(''))
    return Number.isFinite(size) ? [size, -size] : []
  }
  // Telephone numbers, codes and the like: no date has more parts, or longer ones.
  if (groups.length > 3 || groups.some(({ length }) => length === 3 || length > 4)) return []
  if (!/\d *[-/.] *\d/.test(text)) return []
  const [a, b, c] = groups as [string, string, string?]
  const dates: (number | null)[] = []
  const add = (year: string, month: string, day: string): void => {
    for (const one of yearsOf(year)) dates.push(serialOf(one, Number(month), Number(day)))
  }
  if (c !== undefined) {
    add(a, b, c)
    add(a, c, b)
    add(c, a, b)
    add(c, b, a)
  } else {
    const thisYear = String(new Date().getFullYear())
    add(thisYear, a, b)
    add(thisYear, b, a)
    add(a, b, '1')
    add(b, a, '1')
  }
  return dates
}

/** ₩1,000, (1,234.50), 1.234,5, 5 % */
function ofAmount(text: string): readonly number[] | null {
  const percents = text.split('%').length - 1
  const digits = text.replace(/[ \u00a0\u202f\\₩￦$€£¥%()+-]/g, '')
  if (percents > 1) return []
  if (!/^[\d.,']+$/.test(digits)) return null
  const sizes = [digits.replace(/[,']/g, ''), digits.replace(/[.']/g, '').replace(',', '.')]
    .map(Number)
    .filter(Number.isFinite)
    .map((size) => (percents === 1 ? size / 100 : size))
  return sizes.flatMap((size) => [size, -size])
}
