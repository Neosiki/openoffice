/** Places of each kind before it is settled whose they are, with what leaves them in doubt */
import { readMoney } from './amount'
import { civilDate, isoDate, weekdayOf, type CivilDate } from './calendar'
import { doubt, type Candidate } from './candidate'
import type { DateFind } from './date'
import { amountOf, currencyOf, heldBy, minutesOf, onePerItem, perShared } from './held'
import { inAmountRange, sharesMonth } from './periods'
import { insideOf, type Span } from './scan'
import { inLinesOf, readTexts } from './text'
import type { TimeFind } from './time'
import type { SharedValue } from './types'

type Skip = (span: Span) => boolean

// ---------------------------------------------------------------------------
// Dates

const OTHER_YEAR_WORD = /재?작년|지난해|내년|전년|(?:last|next|previous) year/i
/** How far before a value such a word still speaks of it */
const WORD_REACH = 14
const YEAR_ALONE =
  /(?<![\d.,-])((?:1[89]|2[01])\d{2})(?!\d|[,-]\d|\s?[명원개건회부권점번호쪽㎡%])|['’‘](\d{2})(?=\s?(?:년|학년도))/g

/**
 * Tells whether a paragraph names another year, so that a date without one may not be
 * the value it looks like, or will not read as the new one.
 */
function otherYears(twin: string, dates: readonly DateFind[], skip: Skip) {
  const inDate = insideOf(dates)
  const years = new Map<number, number>()
  const fullDates = new Map<string, number>()
  const count = <K>(map: Map<K, number>, key: K) => map.set(key, (map.get(key) ?? 0) + 1)
  for (const { year, month, day } of dates)
    if (year !== null) {
      count(years, year)
      count(fullDates, isoDate({ year, month, day }))
    }
  for (const match of twin.matchAll(YEAR_ALONE)) {
    const span = { start: match.index, end: match.index + match[0].length }
    if (!inDate(span) && !skip(span)) count(years, Number(match[1] ?? `20${match[2]}`))
  }
  return (was: CivilDate, next: CivilDate) => {
    if (!years.size) return false
    if (years.size > 1 || !years.has(was.year)) return true
    // the year moves on: it is right again only where the full date beside it is rewritten too
    return was.year !== next.year && years.get(was.year)! > (fullDates.get(isoDate(was)) ?? 0)
  }
}

const dayKey = ({ month, day }: { month: number; day: number }) => month * 100 + day
const heldDates = perShared((shared) =>
  heldBy(shared, 'date', ({ value }) => civilDate(value), dayKey),
)

export function datePlaces(
  text: string,
  twin: string,
  dates: readonly DateFind[],
  shared: readonly SharedValue[],
  skip: Skip,
): Candidate[] {
  const held = heldDates(shared)
  if (!held.size || !dates.length) return []
  const inDate = insideOf(dates)
  const saysOtherYear = OTHER_YEAR_WORD.test(text)
  let otherYear: ReturnType<typeof otherYears> | undefined
  return dates.flatMap((find) => {
    const { start, end, year, weekday } = find
    let here = held.get(dayKey(find))
    if (here && year !== null) here = here.filter(({ value }) => value.year === year)
    if (!here?.length) return []
    // the weekday tells apart the same day of two years
    const onThatDay =
      weekday === undefined ? here : here.filter(({ value }) => weekdayOf(value) === weekday)
    return onePerItem(onThatDay.length ? onThatDay : here).map(
      ({ item, value, source, current, now }) => {
        const candidate: Candidate = { start, end, item, current, now: '', held: source.value }
        if (!current) {
          const written = find.write(now)
          candidate.now = written.text
          doubt(candidate, written.doubt)
        }
        const next = current ? value : now
        candidate.moment = { was: value, next }
        doubt(candidate, find.doubt)
        doubt(candidate, !onThatDay.length && 'wrong-weekday')
        if (saysOtherYear) {
          const lead = text.slice(Math.max(0, start - WORD_REACH), start)
          doubt(candidate, OTHER_YEAR_WORD.test(lead) && 'other-year-word')
        }
        if (year === null) {
          otherYear ??= otherYears(twin, dates, skip)
          doubt(candidate, otherYear(value, next) && 'other-year-nearby')
        }
        const moved = value.month !== next.month || value.year !== next.year
        doubt(candidate, moved && sharesMonth(twin, find, inDate) && 'range')
        return candidate
      },
    )
  })
}

// ---------------------------------------------------------------------------
// Times, amounts, texts

const heldTimes = perShared((shared) =>
  heldBy(
    shared,
    'time',
    ({ value }) => minutesOf(value),
    (minutes) => minutes,
  ),
)

export function timePlaces(
  times: readonly TimeFind[],
  shared: readonly SharedValue[],
): Candidate[] {
  const held = heldTimes(shared)
  return times.flatMap((find) =>
    onePerItem(held.get(find.minutes) ?? []).map(({ item, value, source, current, now }) => {
      const { start, end } = find
      const next = current ? value : now
      const written = current ? '' : find.write(now).text
      const moment = { was: value, next }
      const place = { start, end, item, current, held: source.value }
      const candidate: Candidate = { ...place, now: written, moment }
      doubt(candidate, find.doubt)
      return candidate
    }),
  )
}

const heldAmounts = perShared((shared) => {
  const held = heldBy(shared, 'amount', amountOf, (amount) => amount)
  const codes = [...held.values()].flat().map(({ source }) => currencyOf(source))
  return { held, codes: [...new Set(codes)] }
})

export function amountPlaces(
  text: string,
  twin: string,
  shared: readonly SharedValue[],
): Candidate[] {
  const { held, codes } = heldAmounts(shared)
  if (!held.size) return []
  return readMoney(text, codes).amounts.flatMap((find) => {
    const { start, end, currencies } = find
    const here = (held.get(find.value) ?? []).filter(
      ({ source }) => !currencies.length || currencies.includes(currencyOf(source)),
    )
    return onePerItem(here).map(({ item, source, current, now }) => {
      const candidate: Candidate = { start, end, item, current, now: '', held: source.value }
      if (!current) {
        const written = find.write(now, currencyOf(item))
        candidate.now = written.text
        doubt(candidate, written.doubt)
        doubt(candidate, inAmountRange(twin, find) && 'range')
      }
      doubt(candidate, find.doubt)
      return candidate
    })
  })
}

type TextForm = Pick<Candidate, 'current' | 'now' | 'held' | 'reason'>

/** What to look for, by item: the characters, and what they stand for */
const heldTexts = perShared((shared) =>
  shared.flatMap((item) => {
    if (item.kind !== 'text') return []
    const full = String(item.value).trim()
    const short = item.short?.trim()
    /** The current value first: a form both values share is the current one */
    const forms = new Map<string, TextForm>()
    const look = (wanted: string | undefined, form: TextForm) => {
      if (wanted && !forms.has(wanted)) forms.set(wanted, form)
    }
    look(full, { current: true, now: '', held: item.value })
    look(short, { current: true, now: '', held: item.value })
    for (const old of full ? item.was : []) {
      const form: TextForm = { current: false, now: full, held: old.value }
      look(String(old.value).trim(), form)
      look(old.short?.trim(), short ? { ...form, now: short } : { ...form, reason: 'no-short' })
    }
    return [...forms].map(([wanted, form]) => ({ item, wanted, form }))
  }),
)

export function textPlaces(text: string, shared: readonly SharedValue[]): Candidate[] {
  return heldTexts(shared).flatMap(({ item, wanted, form }) =>
    readTexts(text, wanted).map(({ start, end, partOfWord }) => {
      const now = inLinesOf(text.slice(start, end), form.now)
      const candidate: Candidate = { start, end, item, ...form, now }
      doubt(candidate, partOfWord && 'part-of-word')
      return candidate
    }),
  )
}
