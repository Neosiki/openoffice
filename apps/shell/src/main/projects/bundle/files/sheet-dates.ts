/**
 * Dates and times as a workbook keeps them: a count of days with a number format. Which
 * formats show a date, what a count reads as, and the count of a new date or time.
 */

/** What a number shown in a format is */
export type DateKind = 'date' | 'time' | 'datetime'

/**
 * Number formats a file names without spelling them out (ECMA-376 part 1, 18.8.30).
 * `any`: a date in some languages of the program and a time in others; the value decides.
 */
const BUILT_IN = new Map<number, DateKind | 'any'>()
const builtIn = (kind: DateKind | 'any', ...ids: number[]) =>
  ids.forEach((id) => BUILT_IN.set(id, kind))
builtIn(
  'date',
  14,
  15,
  16,
  17,
  27,
  28,
  29,
  30,
  31,
  36,
  50,
  51,
  52,
  53,
  54,
  57,
  58,
  71,
  72,
  73,
  74,
  81,
)
builtIn('time', 18, 19, 20, 21, 32, 33, 75, 76)
builtIn('datetime', 22, 77)
builtIn('any', 34, 35, 55, 56)

/** The first section of a format code without quoted and escaped characters */
export function bareCode(code: string): string {
  let out = ''
  let quoted = false
  for (let at = 0; at < code.length; at++) {
    const char = code[at]!
    if (char === '"') quoted = !quoted
    else if (quoted) continue
    // the character after these is shown, or only its width or a filling of it
    else if (char === '\\' || char === '_' || char === '*') at++
    else if (char === ';') break
    else out += char
  }
  return out
}

/** What a format code makes of a number; null when it does not show a date or a time of day */
export function dateKindOf(code: string): DateKind | null {
  const bare = bareCode(code)
  // [h] counts hours beyond a day: a length of time, not a time of day
  if (/\[(?:h+|m+|s+)\]/i.test(bare)) return null
  const tokens = bare
    .replace(/\[[^\]]*\]/g, '')
    .toLowerCase()
    // a colour, a condition and a language are in brackets; these are words, not letters of a date
    .replace(/general|e[+-]/g, '')
    .replace(/am\/pm|a\/p|上午\/下午|오전\/오후|午前\/午後/g, 'h')
    .match(/y+|b+|e+|g+|d+|a{3,}|h+|m+|s+|[^ybegdhmsa]+|a/g)
  if (!tokens) return null
  const letters = tokens.filter((token) => /^(?:[ybegdhms]|aaa)/.test(token))
  let date = false
  let time = false
  letters.forEach((token, n) => {
    const kind = token[0]!
    if (kind === 'h' || kind === 's') time = true
    // m is a minute beside hours or seconds, a month anywhere else
    else if (kind === 'm') {
      const minutes =
        token.length < 3 && (letters[n - 1]?.[0] === 'h' || letters[n + 1]?.[0] === 's')
      if (minutes) time = true
      else date = true
    } else date = true
  })
  // minutes and seconds alone are a length of time too
  if (time && !letters.some((token) => token[0] === 'h')) return date ? 'date' : null
  if (date) return time ? 'datetime' : 'date'
  return time ? 'time' : null
}

/** The kind of a cell format, by its number and, for a format of the file's own, its code */
export function formatKind(id: number, code: string | undefined): DateKind | 'any' | null {
  return code === undefined ? (BUILT_IN.get(id) ?? null) : dateKindOf(code)
}

const DAY_MS = 86_400_000
const DAY_MINUTES = 1440
const DAY_SECONDS = 86_400
/** 9999-12-31 */
const LAST_DAY = 2_958_465
const pad = (value: number, width = 2) => String(value).padStart(width, '0')

/** Day 1 is 1900-01-01, and 1900-02-29, which never was, is day 60. The other system starts in 1904. */
const epoch = (from1904: boolean, day: number) =>
  from1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, day < 60 ? 31 : 30)

/** The date of a whole day count, or null for one that is no date */
function dayText(day: number, from1904: boolean): string | null {
  if (day < (from1904 ? 0 : 1) || day > LAST_DAY || (!from1904 && day === 60)) return null
  const date = new Date(epoch(from1904, day) + day * DAY_MS)
  if (date.getUTCFullYear() > 9999) return null
  return `${pad(date.getUTCFullYear(), 4)}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`
}

export interface ReadDate {
  kind: DateKind
  /** `YYYY-MM-DD`, `HH:MM` (`HH:MM:SS` when it has seconds), or both with a space between */
  text: string
}

/** What a day count reads as in a format of this kind; null when it is only a number there */
export function readSerial(
  serial: number,
  format: DateKind | 'any',
  from1904: boolean,
): ReadDate | null {
  if (!Number.isFinite(serial) || serial < 0) return null
  const seconds = Math.round((serial - Math.floor(serial)) * DAY_SECONDS)
  // a fraction that rounds up to a whole day is the next one
  const day = Math.floor(serial) + (seconds === DAY_SECONDS ? 1 : 0)
  const second = seconds % DAY_SECONDS
  const clock =
    `${pad(Math.floor(second / 3600))}:${pad(Math.floor(second / 60) % 60)}` +
    (second % 60 ? `:${pad(second % 60)}` : '')
  const kind = format === 'any' ? (serial < 1 ? 'time' : 'date') : format
  if (kind === 'time') return { kind, text: clock }
  const date = dayText(day, from1904)
  if (!date) return kind === 'datetime' && serial < 1 ? { kind: 'time', text: clock } : null
  return kind === 'date' ? { kind, text: date } : { kind, text: `${date} ${clock}` }
}

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/
const TIME = /^([01]\d|2[0-3]):([0-5]\d)$/

/** The day count of a date; throws for one that is none, or that the system cannot count */
export function dayOf(date: string, from1904: boolean): number {
  const [, year, month, day] = DATE.exec(date) ?? []
  const at = Date.UTC(Number(year), Number(month) - 1, Number(day))
  const before60 = !from1904 && at < Date.UTC(1900, 2, 1)
  const count = (at - epoch(from1904, before60 ? 1 : 61)) / DAY_MS
  if (dayText(count, from1904) !== date) throw new Error(`no date: ${date}`)
  return count
}

/** The part of a day at a time of day */
export function dayPartOf(time: string): number {
  const [, hours, minutes] = TIME.exec(time) ?? []
  if (hours === undefined) throw new Error(`no time: ${time}`)
  return (Number(hours) * 60 + Number(minutes)) / DAY_MINUTES
}

/** A day count with another date or time of day; what is not given stays */
export function withDate(
  serial: number,
  { date, time }: { date?: string; time?: string },
  from1904: boolean,
): number {
  const wholeDays = Math.floor(serial)
  const day = date === undefined ? wholeDays : dayOf(date, from1904)
  const part = time === undefined ? serial - wholeDays : dayPartOf(time)
  // the sum of a large and a small number rounds away what the subtraction above left
  return day + part
}
