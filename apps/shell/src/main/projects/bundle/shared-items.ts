import type { Lang } from '@genoffice/i18n'
import {
  SHARED_LIMITS,
  type StoredBundle,
  type StoredSharedItem,
} from '@genoffice/project-store/bundle-api'
import { withNewValue, type ValueSearch } from './file'
import type { DocumentValues } from './types'
import { sameValue } from './values'
import type { HeldValue } from './values/types'

/** Shared items as they are written by a person or proposed by an AI, checked and put in the list */

const oneLine = (text: string): string => text.normalize('NFC').replace(/\s+/g, ' ').trim()
const lengthOf = (text: string): number => Array.from(text).length

/** The name as it is kept; null when it is too long */
export function readName(raw: string): string | null {
  const name = oneLine(raw)
  return lengthOf(name) <= SHARED_LIMITS.nameChars ? name : null
}

/** The short form as it is kept, '' for none; null when it is too short or too long */
export function readShort(raw: string | undefined, value: string | number): string | null {
  const short = oneLine(raw ?? '')
  if (short === '' || short === String(value)) return ''
  const length = lengthOf(short)
  return length >= SHARED_LIMITS.shortMinChars && length <= SHARED_LIMITS.shortChars ? short : null
}

export const itemOf = (bundle: StoredBundle, id: string): StoredSharedItem | undefined =>
  bundle.shared.find((item) => item.id === id)

export function withItem(bundle: StoredBundle, item: StoredSharedItem): StoredBundle {
  const isKnown = itemOf(bundle, item.id) !== undefined
  return {
    ...bundle,
    shared: isKnown
      ? bundle.shared.map((each) => (each.id === item.id ? item : each))
      : [...bundle.shared, item],
  }
}

export const isSameHeld = (a: HeldValue, b: HeldValue): boolean =>
  a.value === b.value && a.currency === b.currency && a.short === b.short

/**
 * `item` with a new current value. `searched` is the value the documents were searched for:
 * when it is another one by now, nobody knows whether they hold it, and it is kept.
 */
export function takeValue(
  item: StoredSharedItem,
  next: HeldValue,
  searched: HeldValue | undefined,
  search: ValueSearch,
): StoredSharedItem {
  if (isSameHeld(item, next)) return item
  const isKnown = searched !== undefined && isSameHeld(item, searched)
  return withNewValue(item, next, isKnown ? search : { found: false, unread: true })
}

/** Names of the other items that have the same value now */
export const namesWithSameValue = ({ shared }: StoredBundle, item: StoredSharedItem): string[] =>
  shared
    .filter(({ id, kind }) => id !== item.id && kind === item.kind)
    .filter((other) => sameValue(item.kind, other, item))
    .map(({ name }) => name)

/** What an amount is in where a language is spoken, as long as the documents say nothing else */
const CURRENCY_OF: Record<Lang, string> = {
  ar: 'SAR',
  cs: 'CZK',
  de: 'EUR',
  en: 'USD',
  es: 'EUR',
  fr: 'EUR',
  he: 'ILS',
  hi: 'INR',
  id: 'IDR',
  it: 'EUR',
  ja: 'JPY',
  ko: 'KRW',
  ms: 'MYR',
  nl: 'EUR',
  pl: 'PLN',
  pt: 'BRL',
  ru: 'RUB',
  th: 'THB',
  tr: 'TRY',
  vi: 'VND',
  zh: 'CNY',
  'zh-TW': 'TWD',
}

/** The currency most amounts of the documents are in, else the one of the interface language */
export function currencyFor(found: Iterable<Pick<DocumentValues, 'values'>>, lang: Lang): string {
  const counts = new Map<string, number>()
  for (const { values } of found) {
    for (const { currency, places } of values) {
      if (currency) counts.set(currency, (counts.get(currency) ?? 0) + places)
    }
  }
  const [most] = [...counts].sort((a, b) => b[1] - a[1])
  return most?.[0] ?? CURRENCY_OF[lang]
}
