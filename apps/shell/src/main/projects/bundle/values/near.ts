/**
 * Texts that may hold an old value in a notation the finders do not know: "3월중순(13일)",
 * "3월 13·14일", "14h00", "약 125만". They are shown to the person and never changed, so
 * numbers that only happen to be the same may be among them.
 */
import { readMoney, type CountFind } from './amount'
import { civilDate, LASTING, type CivilDate } from './calendar'
import { readDates, type DateFind } from './date'
import { amountOf, minutesOf, perShared } from './held'
import { monthNames, once } from './names'
import { AND, TO } from './periods'
import {
  addressesIn,
  insideOf,
  joinSpans,
  keepLongest,
  matchAt,
  plainTwin,
  type Span,
} from './scan'
import { readTimes } from './time'
import type { FoundPlace, HeldValue, NearMiss, SharedKind, SharedValue } from './types'

/** What a number counts when it is no day and no sum */
const COUNTED = '[명개건회번호층쪽장권부세점위배차학조항절급단%℃㎡]'

/** One old value and the item it belongs to */
interface Old<T> {
  item: SharedValue
  value: T
}

/** Collects what looks like an old value, for the items that had it */
interface Search<T> {
  twin: string
  olds: readonly Old<T>[]
  /** Outside every place, every known notation and every address */
  free(span: Span): boolean
  report(item: SharedValue, start: number, end: number): void
}

// ---------------------------------------------------------------------------
// Dates: the month, and the day close to it

const JOINT = '\\s{0,2}[·ㆍ,~∼〜–-]\\s{0,2}'
const NUMBERED_MONTH = /(?<!\d)(\d{1,2})\s{0,2}[월月]/g
const namedMonth = once(
  () => new RegExp(`(?<![\\p{L}\\p{M}])(${monthNames().pattern})(?![\\p{L}\\p{M}])`, 'gu'),
)
/** The days after a month: "중순(13일)", " 12~13일", " the 13th" */
const DAYS_AFTER = new RegExp(
  `([^\\d\\n]{0,12})(\\d{1,2}(?:\\s{0,2}일?${JOINT}\\d{1,2}){0,4})(?!\\d|[.,:]\\d)` +
    '(\\s{0,2}일|st|nd|rd|th|\\s?\\([월화수목금토일]\\))?',
  'y',
)
/** The days before a month: "13일(3월)", "13 au 15 mars", "13–15 March" */
const DAYS_BEFORE = new RegExp(
  '(?<=(?<!\\d|\\d[.,:/-])((?:(\\d{1,2})(?:st|nd|rd|th|\\.)?\\s{0,2}(?:[–-]|\\p{L}{1,4}|,)\\s{0,2})?)' +
    '((\\d{1,2})[^\\d\\n]{0,8}))',
  'uy',
)
/** The day after a date that has its month: "3. 13.(토)~14.(일)", "3월 13일부터 14일까지" */
const NEXT_DAY = new RegExp(
  `(\\s{0,3}(?:[~∼〜,·ㆍ–-]|부터|및|과|와|또는)\\s{0,3}|(${AND}|${TO}))` +
    `(\\d{1,2})(?!\\d|[.,:/-]\\d|\\s{0,2}일${LASTING})` +
    '(\\s{0,2}일|st|nd|rd|th|\\.(?!\\s?\\d))?(\\s?\\([월화수목금토일]\\))?',
  'y',
)
const NO_DAY = new RegExp(`\\s?(?:${COUNTED}|[년월시분초원만억천백]|[A-Za-z])`, 'y')
const YEAR_BEFORE = /(?<=(\d{4})\s{0,2}[년年.-]\s{0,3})/y
const YEAR_AFTER = /[.,]?\s{0,3}(?:de\s)?(\d{4})(?!\d)/y
const yearIn = (match: RegExpExecArray | null) => (match ? Number(match[1]) : null)
/** "3.13", "3-13", and "13/3", "13.3." the other way round */
const PAIR = /(?<!\d|\d[.,/-])(\d{1,2})\s?([./·-])\s?(\d{1,2})(?!\d|[./-]\d)(\.?)/g
const COMPACT = /(?<!\d)(?:\d{8}|\d{6})(?!\d)/g

function nearDates(
  { twin, olds, free, report }: Search<CivilDate>,
  dates: readonly DateFind[],
): void {
  const look = (
    month: number,
    day: number,
    start: number,
    end: number,
    year: number | null = null,
  ) => {
    for (const { item, value } of olds)
      if (value.month === month && value.day === day && (year ?? value.year) === value.year)
        report(item, start, end)
  }
  const months = new Set(olds.map(({ value }) => value.month))

  const around = (match: RegExpExecArray, month: number, named: boolean) => {
    const [start, end] = [match.index, match.index + match[0].length]
    const yearBefore = yearIn(matchAt(YEAR_BEFORE, twin, start))
    const after = matchAt(DAYS_AFTER, twin, end)
    // "mac2" is no day of March
    if (after && (!named || after[1])) {
      const [whole, lead, days, closing = ''] = after as unknown as [
        string,
        string,
        string,
        string?,
      ]
      const to = end + whole.length
      const closes = lead.includes('(') && twin[to] === ')' ? 1 : 0
      if (closing || !matchAt(NO_DAY, twin, to))
        for (const day of days.matchAll(/\d+/g)) {
          const at = end + lead.length + day.index
          if (!free({ start: at, end: at + day[0].length })) continue
          // the month may belong to a date of its own: "3월 12일·13일"
          const from = free({ start, end }) ? start : at
          look(month, Number(day[0]), from, to + closes, yearBefore)
        }
    }
    const before = matchAt(DAYS_BEFORE, twin, start)
    if (before && (named || before[3]!.includes('일'))) {
      const at = start - before[3]!.length
      const year = yearIn(named ? matchAt(YEAR_AFTER, twin, end) : matchAt(YEAR_BEFORE, twin, at))
      const closes = before[3]!.includes('(') && twin[end] === ')' ? 1 : 0
      for (const [day, from] of [
        [before[4]!, at],
        [before[2] ?? '', at - before[1]!.length],
      ] as const)
        if (day && free({ start: from, end: from + day.length }))
          look(month, Number(day), from, end + closes, year)
    }
  }

  for (const match of twin.matchAll(NUMBERED_MONTH))
    if (months.has(Number(match[1]))) around(match, Number(match[1]), false)
  if (/[^\d\s가-힣]{3}/.test(twin))
    for (const match of twin.matchAll(namedMonth()))
      for (const { index } of monthNames().read(match[1]!))
        if (months.has(index + 1)) around(match, index + 1, true)

  for (const { start, end, year, month, day, doubt } of dates) {
    // "13.03.27" was read with the year first
    if (doubt === 'two-digit-year' && year !== null) look(month, year % 100, start, end, 2000 + day)
    for (let at = end, match; (match = matchAt(NEXT_DAY, twin, at));) {
      const from = at + match[1]!.length
      at += match[0].length
      if (!free({ start: from, end: from + match[3]!.length })) break
      const isDay = match[2] || match[4] || match[5] || !matchAt(NO_DAY, twin, at)
      if (isDay) look(month, Number(match[3]), from, at, year)
    }
  }

  for (const match of twin.matchAll(PAIR)) {
    const [whole, first, sign, second, dot] = match as unknown as [
      string,
      string,
      string,
      string,
      string,
    ]
    const span = { start: match.index, end: match.index + whole.length }
    if (!free(span) || matchAt(NO_DAY, twin, span.end)) continue
    look(Number(first), Number(second), span.start, span.end - dot.length)
    if (sign === '/' || sign === '-' || dot)
      look(Number(second), Number(first), span.start, span.end)
  }
  for (const { index: start, 0: digits } of twin.matchAll(COMPACT)) {
    const [month, day] = [Number(digits.slice(-4, -2)), Number(digits.slice(-2))]
    const year = Number(digits.slice(0, -4).padStart(4, '20'))
    const end = start + digits.length
    if (free({ start, end })) look(month, day, start, end, year)
  }
}

// ---------------------------------------------------------------------------
// Times: the hour on either clock, and the minutes

const HOUR_AND_MINUTES =
  /(?<![\d.,:])(\d{1,2})\s{0,2}[.:,·'’hHч시時点點]\s{0,2}([0-5]\d)(?!\d)(:[0-5]\d(?!\d))?/g
const HOUR_ALONE =
  /(?<![\d.,:])(\d{1,2})(?:\s{0,2}(?:h|H|Uhr|ч|o['’]clock)(?![\p{L}\p{M}\d])|\s{0,2}[~∼〜–-]\s{0,2}\d{1,2}\s{0,2}시(?!간))/gu
const LETTERS_AFTER = /\s?[ap]\.?m\b/iy
/** "오후 두 시", "두시 반" */
const HOURS_IN_WORDS = '한 두 세 네 다섯 여섯 일곱 여덟 아홉 열 열한 열두'.split(' ')
const HOUR_IN_WORDS = new RegExp(
  `(?:(?<![가-힣])|(?<=오전|오후|새벽|아침|낮|저녁|밤))(${[...HOURS_IN_WORDS].reverse().join('|')})\\s?시` +
    '(?:\\s?(?:(반)|(\\d{1,2})\\s?분))?(?:(?![가-힣])|(?=에|부터|까지|쯤|경|정각|로|[은는이가을를의]))',
  'g',
)

function nearTimes({ twin, olds, free, report }: Search<number>): void {
  const look = (match: RegExpExecArray, shown: number, minute: number, sure: boolean) => {
    const [start, end] = [match.index, match.index + match[0].length]
    for (const { item, value } of olds) {
      const hour = Math.floor(value / 60)
      if (value % 60 !== minute || !free({ start, end })) continue
      // "2.00" alone is more often a number than two in the afternoon
      if (shown === hour || (sure && shown === (hour % 12 || 12))) report(item, start, end)
    }
  }
  for (const match of twin.matchAll(HOUR_AND_MINUTES)) {
    const letters = matchAt(LETTERS_AFTER, twin, match.index + match[0].length) !== null
    look(match, Number(match[1]), Number(match[2]), match[2] !== '00' || letters)
  }
  for (const match of twin.matchAll(HOUR_ALONE)) look(match, Number(match[1]), 0, true)
  for (const match of twin.matchAll(HOUR_IN_WORDS))
    look(match, HOURS_IN_WORDS.indexOf(match[1]!) + 1, match[2] ? 30 : Number(match[3] ?? 0), true)
}

// ---------------------------------------------------------------------------
// Amounts: the first figures, in a size that fits

const LOOSE_NUMBER = /(?<![\d.,])(?<!\d-)\d+(?:[.,]\d+|[ \u00a0\u202f'’]\d{3}(?!\d))*/g
const THOUSANDS = /^\d{1,3}(?:[., \u00a0\u202f'’]\d{3})+$/
const NO_SUM = new RegExp(
  `-\\d|\\s?(?:${COUNTED}|[년월일시분초])|\\s?(?!(?:[KMB]|bn|mil|[Ww]on|dollar|euro|yen|yuan|pound))[A-Za-z]`,
  'y',
)
/** What a table or a word leaves off: thousands, 만, millions, 억, billions, 조 */
const SCALES = [1, 1e3, 1e4, 1e6, 1e8, 1e9, 1e12]
const FEWEST_FIGURES = 3
const MOST_FIGURES = 24

/** What a number can come to: with its Korean unit one thing, without a unit several */
function readingsOf(
  token: string,
  count: CountFind | undefined,
): { value: number; step: number }[] {
  const figures = Number(token.replace(/\D/g, ''))
  const places = /[.,](\d+)$/.exec(token)?.[1]!.length ?? 0
  if (count) {
    const written = figures / 10 ** places
    return [{ value: count.value, step: written ? count.value / figures : 0 }]
  }
  const steps = THOUSANDS.test(token) ? [1, 10 ** -places] : [10 ** -places]
  return steps.flatMap((step) =>
    SCALES.map((scale) => ({ value: figures * step * scale, step: step * scale })),
  )
}

function nearAmounts(
  { twin, olds, free, report }: Search<number>,
  units: readonly CountFind[],
): void {
  const counts = new Map(units.map((count) => [count.start, count]))
  for (const { index: start, 0: token } of twin.matchAll(LOOSE_NUMBER)) {
    const count = counts.get(start)
    if (!count && token.length < FEWEST_FIGURES) continue
    const figures = token.replace(/\D/g, '').replace(/^0+/, '')
    if (figures.length > MOST_FIGURES || (!count && figures.length < FEWEST_FIGURES)) continue
    const end = count?.end ?? start + token.length
    // "제3조" is an article of a law
    const article = count && twin[start - 1] === '제'
    if (article || !free({ start, end }) || matchAt(NO_SUM, twin, end)) continue
    // "약 118만" for 1,183,450: what is left after its first three figures or more
    const first = figures.replace(/0+$/, '')
    const cut = (old: number) => first.length >= FEWEST_FIGURES && String(old).startsWith(first)
    const readings = readingsOf(token, count)
    for (const { item, value: old } of olds)
      if (
        readings.some(
          ({ value, step }) => value === old || (cut(old) && value < old && old < value + step),
        )
      )
        report(item, start, end)
  }
}

// ---------------------------------------------------------------------------

function oldValues<T>(
  shared: readonly SharedValue[],
  kind: SharedKind,
  read: (held: HeldValue) => T | null,
): Old<T>[] {
  return shared.flatMap((item) =>
    item.kind !== kind
      ? []
      : item.was.flatMap((held) => {
          const value = read(held)
          return value === null ? [] : [{ item, value }]
        }),
  )
}

const oldOnes = perShared((shared) => ({
  dates: oldValues(shared, 'date', ({ value }) => civilDate(value)).filter(({ item, value }) => {
    // the day of the current value too, in another year: nothing here is old
    const now = civilDate(item.value)
    return now?.month !== value.month || now.day !== value.day
  }),
  times: oldValues(shared, 'time', ({ value }) => minutesOf(value)),
  // a sum of one or two figures is like any other small number
  amounts: oldValues(shared, 'amount', amountOf).filter(
    ({ value }) => value >= 10 ** (FEWEST_FIGURES - 1),
  ),
}))

/** Loose finds of old dates, times and amounts, outside `places` and every known notation */
export function findNear(
  text: string,
  shared: readonly SharedValue[],
  places: readonly FoundPlace[],
): NearMiss[] {
  const { dates, times, amounts } = oldOnes(shared)
  const twin = plainTwin(text)
  if (!(dates.length || times.length || amounts.length) || !/\d|시/.test(twin)) return []

  const money = readMoney(text)
  const written = readDates(text)
  // a number alone in a cell still tells: "1,250" in a table in thousands
  const sums = money.amounts.filter(({ currencies }) => currencies.length)
  const covered = insideOf(
    joinSpans([...places, ...written, ...readTimes(text), ...sums, ...addressesIn(text)]),
  )
  const found = new Map<SharedValue, Span[]>()
  const common = {
    twin,
    free: (span: Span) => !covered(span),
    report: (item: SharedValue, start: number, end: number) => {
      const spans = found.get(item)
      if (spans) spans.push({ start, end })
      else found.set(item, [{ start, end }])
    },
  }
  if (dates.length) nearDates({ ...common, olds: dates }, written)
  if (times.length) nearTimes({ ...common, olds: times })
  if (amounts.length) nearAmounts({ ...common, olds: amounts }, money.counts)

  return [...found]
    .flatMap(([item, spans]) =>
      keepLongest(spans)
        // two old values may have found the same characters
        .filter(({ start }, i, all) => all[i - 1]?.start !== start)
        .map(({ start, end }) => ({ sharedId: item.id, start, end, text: text.slice(start, end) })),
    )
    .sort((a, b) => a.start - b.start)
}
