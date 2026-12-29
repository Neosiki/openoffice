/** The signs, words and codes a sum of money carries its currency by */

/** A plain dollar sign is that of the reader's own country; the American one is the likeliest */
const DOLLARS = ['USD', 'CAD', 'AUD', 'NZD', 'TWD', 'HKD', 'SGD', 'MXN']
const LETTERED_DOLLARS: Record<string, string> = {
  US: 'USD',
  CA: 'CAD',
  C: 'CAD',
  AU: 'AUD',
  A: 'AUD',
  NZ: 'NZD',
  NT: 'TWD',
  HK: 'HKD',
  SG: 'SGD',
  S: 'SGD',
  MX: 'MXN',
  R: 'BRL',
}
const SIGNS: Record<string, readonly string[]> = {
  '₩': ['KRW'],
  '￦': ['KRW'],
  $: DOLLARS,
  '€': ['EUR'],
  '£': ['GBP'],
  '¥': ['JPY', 'CNY'],
  '￥': ['JPY', 'CNY'],
  '₫': ['VND'],
  '฿': ['THB'],
  '₹': ['INR'],
  '₽': ['RUB'],
  '₺': ['TRY'],
  '₪': ['ILS'],
  '₱': ['PHP'],
}
const WORDS: Record<string, readonly string[]> = {
  원: ['KRW'],
  달러: DOLLARS,
  유로: ['EUR'],
  엔: ['JPY'],
  위안: ['CNY'],
  円: ['JPY'],
  元: ['CNY', 'TWD'],
}
/** Read wherever they stand beside a number. Other codes look too much like words: "TOP 10" */
export const COMMON_CODES: readonly string[] = (
  'KRW USD EUR JPY CNY GBP TWD HKD SGD AUD CAD NZD CHF SEK NOK DKK PLN CZK HUF RON TRY RUB UAH ' +
  'INR IDR MYR THB VND PHP ILS SAR AED EGP BRL MXN ZAR'
).split(' ')

/** For a character class: every sign but the dollar */
export const SIGN_CHARS = Object.keys(SIGNS).join('').replace('$', '')

/** "원칙", "원격", "원색" and the like begin with the letter for won */
export const NO_WON = '(?![칙격래본리형활장주색소년])'

const isCode = (sign: string) => /^[A-Z]{3}$/.test(sign)

/** What a sign, a word or a code can stand for, the likeliest first; nothing for anything else */
export function currenciesOf(sign: string, codes: ReadonlySet<string>): readonly string[] {
  if (isCode(sign)) return codes.has(sign) ? [sign] : []
  const letters = /^([A-Z]+)\$$/.exec(sign)?.[1]
  if (letters) return letters in LETTERED_DOLLARS ? [LETTERED_DOLLARS[letters]!] : []
  return SIGNS[sign] ?? WORDS[sign] ?? []
}

/** What another currency puts in the place of `sign`: a word for a word, a code for a code */
export function signLike(sign: string, currency: string): string {
  if (isCode(sign)) return currency
  const table = sign in WORDS ? WORDS : SIGNS
  return Object.keys(table).find((each) => table[each]![0] === currency) ?? ` ${currency} `
}
