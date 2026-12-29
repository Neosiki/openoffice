/** Every value written in a text, and values as people type them and as the screen says them */
import { SHARED_LIMITS } from '@genoffice/project-store/bundle-api'
import type { Lang } from '@genoffice/i18n'
import { readMoney } from './amount'
import { civilDate, isoDate, monthDayOf, twoDigits, weekdayOf } from './calendar'
import { readDates } from './date'
import { amountOf, currencyOf, minutesOf } from './held'
import { addressesIn, insideOf, keepLongest, type Span } from './scan'
import { readTimes } from './time'
import type { HeldValue, SharedKind, WrittenValue } from './types'

const clock = (minutes: number) =>
  `${twoDigits(Math.floor(minutes / 60))}:${twoDigits(minutes % 60)}`

/**
 * Every date, time and amount of a text that can be read in one way only. "03/04/2027" and
 * "2시" are left out. A cell that is only a number with thousands comes without a currency:
 * it can confirm an amount written elsewhere, not stand for one by itself.
 */
export function writtenValues(text: string): WrittenValue[] {
  const values: WrittenValue[] = []
  const add = (kind: WrittenValue['kind'], { start, end }: Span, rest: Partial<WrittenValue>) =>
    values.push({ kind, value: null, ...rest, start, end, text: text.slice(start, end) })
  for (const find of readDates(text)) {
    const { year, month, day, weekday, doubt } = find
    // "11.2.6" is more often the number of a section than a date
    const section = doubt === 'two-digit-year' && /\d/.test(text.charAt(find.end - 1))
    if (doubt === 'day-month-order' || section) continue
    const value = year === null ? null : isoDate({ year, month, day })
    const beside = weekday === undefined ? {} : { weekday }
    add('date', find, { value, monthDay: monthDayOf(month, day), ...beside })
  }
  for (const find of readTimes(text))
    if (!find.doubt) add('time', find, { value: clock(find.minutes) })
  for (const find of readMoney(text).amounts) {
    const currency = find.currencies[0]
    if (currency) add('amount', find, { value: find.value, currency })
    else if (text.includes(',')) add('amount', find, { value: find.value })
  }
  if (!values.length) return values
  const skip = insideOf(addressesIn(text))
  const spots = new Map<string, number>()
  const spotOf = ({ start, end }: Span) => `${start}:${end}`
  for (const value of values) spots.set(spotOf(value), (spots.get(spotOf(value)) ?? 0) + 1)
  return keepLongest(values).filter((value) => spots.get(spotOf(value)) === 1 && !skip(value))
}

// ---------------------------------------------------------------------------
// What a person typed or an AI proposed

/** Longer than any way to write one date, time or amount */
const TYPED_CHARS = 100

const isCurrency = (code: string) => Intl.supportedValuesOf('currency').includes(code)

/** Reads a typed value. Null for one that is none, or that can be read in more than one way */
export function parseShared(kind: SharedKind, raw: string, currency?: string): HeldValue | null {
  const typed = raw.slice(0, SHARED_LIMITS.textChars * 10).trim()
  if (kind === 'text') {
    if (/[\n\r\u2028\u2029]/.test(typed)) return null
    const value = typed.replace(/\s+/g, ' ')
    const fits = value !== '' && value.length <= SHARED_LIMITS.textChars
    return fits && !/\p{Cc}/u.test(value) ? { value } : null
  }
  if (!typed || typed.length > TYPED_CHARS) return null
  const whole = <T extends Span>(finds: readonly T[], length = typed.length): T | null => {
    const [find, another] = finds.filter(({ start, end }) => start === 0 && end === length)
    return find && !another ? find : null
  }
  if (kind === 'date') {
    const find = whole(readDates(typed))
    if (!find || find.year === null) return null
    const { year, month, day } = find
    return { value: isoDate({ year, month, day }) }
  }
  if (kind === 'time') {
    // on the clock of a field for times, 9:00 is nine in the morning
    if (/^\d:[0-5]\d$/.test(typed)) return { value: `0${typed}` }
    const find = whole(readTimes(typed))
    return find ? { value: clock(find.minutes) } : null
  }
  const chosen = currency?.trim().toUpperCase()
  if (chosen && !isCurrency(chosen)) return null
  const written = whole(readMoney(typed, chosen ? [chosen] : []).amounts)
  if (written?.currencies.length) {
    const { value, currencies } = written
    return { value, currency: chosen && currencies.includes(chosen) ? chosen : currencies[0]! }
  }
  const plain = whole(readMoney(`${typed}원`).amounts, typed.length + 1)
  return plain ? { value: plain.value, currency: chosen ?? 'KRW' } : null
}

const tidy = (text: string | number) => String(text).trim().replace(/\s+/g, ' ')

/**
 * Whether two values say the same. Amounts are compared with their currency. Two texts
 * with short forms that differ are not the same: a document may hold either short form.
 */
export function sameValue(kind: SharedKind, a: HeldValue, b: HeldValue): boolean {
  if (kind === 'amount')
    return Number(a.value) === Number(b.value) && currencyOf(a) === currencyOf(b)
  if (tidy(a.value) !== tidy(b.value)) return false
  return kind !== 'text' || !a.short || !b.short || tidy(a.short) === tidy(b.short)
}

// ---------------------------------------------------------------------------
// The value on the screen

const WEEKDAYS = '일월화수목금토'

/** How a value reads in the language of the screen */
export function sayValue(kind: SharedKind, value: HeldValue, lang: Lang): string {
  if (kind === 'date') {
    const date = civilDate(value.value)
    if (!date) return String(value.value)
    const { year, month, day } = date
    if (lang === 'ko') return `${year}년 ${month}월 ${day}일(${WEEKDAYS[weekdayOf(date)]})`
    return new Intl.DateTimeFormat(lang, {
      timeZone: 'UTC',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      weekday: 'short',
    }).format(Date.UTC(year, month - 1, day))
  }
  if (kind === 'time') {
    const minutes = minutesOf(value.value)
    if (minutes === null) return String(value.value)
    const [hour, minute] = [Math.floor(minutes / 60), minutes % 60]
    if (lang === 'ko') {
      const shown = hour === 0 ? 0 : hour % 12 || 12
      return `${hour < 12 ? '오전' : '오후'} ${shown}시${minute ? ` ${minute}분` : ''}`
    }
    return new Intl.DateTimeFormat(lang, {
      timeZone: 'UTC',
      hour: 'numeric',
      minute: '2-digit',
    }).format(Date.UTC(2027, 0, 1, hour, minute))
  }
  if (kind === 'amount') {
    const amount = amountOf(value)
    const currency = currencyOf(value)
    if (amount === null || !isCurrency(currency)) return String(value.value)
    if (lang === 'ko' && currency === 'KRW') return `${amount.toLocaleString('ko')}원`
    return new Intl.NumberFormat(lang, {
      style: 'currency',
      currency,
      maximumFractionDigits: 0,
    }).format(amount)
  }
  return String(value.value)
}
