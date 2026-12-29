import { htmlLang, type Lang } from '@genoffice/i18n'
import type { HeldValue, SharedKind } from '@genoffice/project-store/bundle-api'

/**
 * How a shared value reads in the language of the screen. The stored value
 * never changes. Main says values the same way in what it writes for the screen.
 */
export function formatValue(kind: SharedKind, held: HeldValue, lang: Lang): string {
  const plain = String(held.value)
  if (kind === 'date') return dateText(plain, lang) ?? plain
  if (kind === 'time') return timeText(plain, lang) ?? plain
  if (kind === 'amount') return amountText(Number(held.value), currencyOf(held), lang) ?? plain
  return plain
}

/** An amount that does not name its currency is in won */
export const currencyOf = (held: Pick<HeldValue, 'currency'>): string => held.currency ?? 'KRW'

const KO_WEEKDAYS = '일월화수목금토'

function dateText(value: string, lang: Lang): string | null {
  const read = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!read) return null
  const [year, month, day] = [Number(read[1]), Number(read[2]), Number(read[3])]
  const at = Date.UTC(year, month - 1, day)
  // written out: how `Intl` sets the weekday apart in Korean changes with its version
  if (lang === 'ko')
    return `${year}년 ${month}월 ${day}일(${KO_WEEKDAYS[new Date(at).getUTCDay()]})`
  return new Intl.DateTimeFormat(lang, {
    timeZone: 'UTC',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    weekday: 'short',
  }).format(at)
}

function timeText(value: string, lang: Lang): string | null {
  const read = /^(\d{2}):(\d{2})$/.exec(value)
  if (!read) return null
  const [hour, minute] = [Number(read[1]), Number(read[2])]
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

function amountText(value: number, currency: string, lang: Lang): string | null {
  if (!Number.isSafeInteger(value) || value <= 0) return null
  if (lang === 'ko' && currency === 'KRW') return `${value.toLocaleString('ko')}원`
  try {
    return new Intl.NumberFormat(lang, {
      style: 'currency',
      currency,
      maximumFractionDigits: 0,
    }).format(value)
  } catch {
    // not a currency code
    return null
  }
}

/** The value as the field for its kind takes it */
export function fieldValue(kind: SharedKind, held: HeldValue): string {
  // the grouping main reads in every language of the screen
  return kind === 'amount' ? Number(held.value).toLocaleString('en-US') : String(held.value)
}

/** The currencies main finds in documents by their code */
export const CURRENCIES: readonly string[] = (
  'KRW USD EUR JPY CNY GBP TWD HKD SGD AUD CAD NZD CHF SEK NOK DKK PLN CZK HUF RON TRY RUB UAH ' +
  'INR IDR MYR THB VND PHP ILS SAR AED EGP BRL MXN ZAR'
).split(' ')

/** "KRW South Korean Won", in the language of the screen */
export function currencyLabel(code: string, lang: Lang): string {
  const name = new Intl.DisplayNames([htmlLang(lang)], { type: 'currency', fallback: 'none' })
  const said = /^[A-Z]{3}$/.test(code) ? name.of(code) : undefined
  return said ? `${code} ${said}` : code
}
