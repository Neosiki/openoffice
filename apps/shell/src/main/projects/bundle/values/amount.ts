/** Sums of money as documents write them, each able to write another sum the same way */
import { COMMON_CODES, currenciesOf, NO_WON, SIGN_CHARS, signLike } from './currencies'
import type { Rewritten } from './date'
import { NUMERALS, readNumeral, writeNumeral } from './numerals'
import { inDigitsOf, keepLongest, matchAt, plainTwin, type Span } from './scan'
import { hasUnit, NUMBER, sumLike, sumOf, termsAt, withThousands } from './sums'
import type { CheckReason } from './types'

export interface AmountFind extends Span {
  value: number
  /** What the sign or word beside it can stand for, the likeliest first; empty for none */
  currencies: readonly string[]
  /** `bare-number`: a cell or a paragraph that is a number and nothing else */
  doubt?: CheckReason
  write(to: number, currency: string): Rewritten
}

/** A number with a Korean unit and no currency: "약 125만" */
export interface CountFind extends Span {
  value: number
}

/** Blanks and apostrophes part the thousands in many languages: "1 250 €" is not 250 */
const GROUP = "[ \\u00a0\\u2009\\u202f'’](?=\\d{3}(?!\\d))"
const NOT_WITHIN = `(?<![\\d.,△▲▽▼\\u2212]|\\d${GROUP})`
/** Numbers with a unit or a currency beside them. Any other is passed over at full speed */
const MONEY = new RegExp(
  `${NOT_WITHIN}(?:${NUMBER}(?=\\s{0,3}(?:[십백천만억조원달유엔위円元$${SIGN_CHARS}]|[A-Z]{3}))|` +
    `(?<=[$${SIGN_CHARS}A-Z]\\s{0,2})${NUMBER})`,
  'g',
)
const ONLY_NUMBER = new RegExp(`^\\s*(?=(${NUMBER})\\s*$)`)
const SIGN_BEFORE = new RegExp(
  `(?<=(?<![A-Za-z])((?:[A-Z]{1,2})?\\$|[A-Z]{3}|[${SIGN_CHARS}])(\\s{0,2}))`,
  'y',
)
const SIGN_AFTER = new RegExp(
  `(\\s{0,3})(원${NO_WON}|달러|유로|엔(?![가-힣]?[진터])|위안(?!에)|円|元|` +
    `[$${SIGN_CHARS}](?!\\s?\\d|[A-Za-z_])|[A-Z]{3}(?![A-Za-z]))`,
  'y',
)

const NUMBER_AFTER = /\s{0,2}\d/y
/** What makes a number with a sign a larger one than it looks: "$2 million", "€ 1 250" */
const LARGER = new RegExp(
  `\\s{0,2}(?:[万萬億亿兆千百]|(?:thousand|million|billion|trillion|bn|[kmb]|mil|mill[io]\\p{L}{1,9}|` +
    `mili\\p{L}{2,9}|milh\\p{L}{2,9}|mio|mrd|mln|тыс|млн|млрд)(?!\\p{L}))|${GROUP}`,
  'iuy',
)

const IN_WORDS = new RegExp(
  `(?:(?<![가-힣\\d.,]|\\d\\s)|(?<=금\\s?))([${NUMERALS}](?:\\s?[${NUMERALS}]){1,30})(\\s{0,2}원)${NO_WON}`,
  'g',
)

function amountsInWords(text: string): AmountFind[] {
  return [...text.matchAll(IN_WORDS)].flatMap((match) => {
    const [whole, words, won] = match as unknown as [string, string, string]
    // "금일 이만원" (20,000 won today): the number may begin after a blank only
    const starts = [0, ...[...words.matchAll(/\s/g)].map((blank) => blank.index + 1)]
    const from = starts.find((start) => readNumeral(words.slice(start)) !== null)
    if (from === undefined) return []
    const like = words.slice(from)
    // "단위: 백만원" is the unit of a table; as a sum it stands after 금
    if (/^[십백천][만억조]$/.test(like) && !/금\s?$/.test(text.slice(0, match.index).slice(-2)))
      return []
    return {
      start: match.index + from,
      end: match.index + whole.length,
      value: readNumeral(like)!,
      currencies: ['KRW'],
      write: (to, currency) =>
        currency === 'KRW'
          ? { text: writeNumeral(to, like) + won }
          : { text: withThousands(String(to)) + signLike('원', currency) },
    }
  })
}

/** The sum at `start` with the sign before and after it, or null when it is no whole number */
function sumAt(text: string, twin: string, start: number, codes: ReadonlySet<string>) {
  const terms = termsAt(twin, start)
  if (!terms.length) return null
  let last = terms.at(-1)!
  let sign = matchAt(SIGN_AFTER, twin, last.end)
  if (!sign && terms.length > 1 && !hasUnit(last)) {
    // "12억 3명": the last number belongs to something else
    terms.pop()
    last = terms.at(-1)!
    sign = matchAt(SIGN_AFTER, twin, last.end)
  }
  const value = sumOf(terms)
  if (!value) return null
  const { end } = last
  if (!hasUnit(last) && matchAt(LARGER, twin, end)) return null
  const [, gap = '', after = ''] = sign ?? []
  // "3원인" (three causes), but "1,250,000원인"
  const cause = after === '원' && value < 1000 && twin[end + gap.length + 1] === '인'
  const [, before = '', beforeGap = ''] = matchAt(SIGN_BEFORE, twin, start) ?? []
  const [ahead, behind] = [currenciesOf(before, codes), cause ? [] : currenciesOf(after, codes)]
  const prefix = ahead.length ? before : ''
  // "KRW 1,250,000 USD 900": the second code is that of the next sum
  const next = prefix && matchAt(NUMBER_AFTER, twin, end + gap.length + after.length)
  const suffix = behind.length && !next ? after : ''
  const currencies =
    prefix && suffix ? ahead.filter((each) => behind.includes(each)) : prefix ? ahead : behind
  // "￦1,250 USD" says two things at once
  if (prefix && suffix && !currencies.length) return null
  return {
    value,
    start: prefix ? start - prefix.length - beforeGap.length : start,
    end: suffix ? end + gap.length + suffix.length : end,
    number: { start, end },
    hasUnit: hasUnit(terms[0]!),
    currencies,
    /** Writes the sum anew with its signs, or with those of another currency */
    write: (to: number, sameCurrency: boolean, currency: string) => {
      const { text: sum, doubt } = sumLike(terms, to)
      const figures = inDigitsOf(text.slice(start, end), sum)
      // a sum that left its unit is written tight: "125만 원", but "1,183,450원"
      const tight = suffix === '원' && hasUnit(last) && /\d$/.test(sum)
      const lead = prefix && (sameCurrency ? prefix : signLike(prefix, currency)) + beforeGap
      const tail =
        suffix && (tight ? '' : gap) + (sameCurrency ? suffix : signLike(suffix, currency))
      return { text: (lead + figures + (prefix && !sameCurrency ? '' : tail)).trim(), doubt }
    },
  }
}

/** Yen or yuan: the letters of the text around the sign tell */
function signOfChina(text: string): boolean {
  return /\p{sc=Hani}/u.test(text) && !/[\p{sc=Hira}\p{sc=Kana}\p{sc=Hang}]/u.test(text)
}

/**
 * Every sum of money in a text, and the numbers that have a unit but no currency. `held`
 * names the currencies to read by their code beside the common ones.
 */
export function readMoney(
  text: string,
  held: readonly string[] = [],
): { amounts: AmountFind[]; counts: CountFind[] } {
  const twin = plainTwin(text)
  const codes = new Set([...COMMON_CODES, ...held])
  const amounts = amountsInWords(text)
  const counts: CountFind[] = []
  const alone = ONLY_NUMBER.exec(twin)
  let chinese: boolean | undefined
  /** @returns where the sum at `at` ends */
  const add = (at: number): number => {
    const sum = sumAt(text, twin, at, codes)
    if (!sum) return at
    const { value, start, end, number } = sum
    let { currencies } = sum
    if (currencies[0] === 'JPY' && currencies.length > 1 && (chinese ??= signOfChina(text)))
      currencies = [...currencies].reverse()
    if (!currencies.length && !alone) {
      if (sum.hasUnit) counts.push({ ...number, value })
      return end
    }
    amounts.push({
      start,
      end,
      value,
      currencies,
      doubt: currencies.length ? undefined : 'bare-number',
      write: (to, currency) =>
        sum.write(to, !currencies.length || currencies.includes(currency), currency),
    })
    return end
  }
  if (alone) add(alone[0].length)
  MONEY.lastIndex = 0
  for (let match; !alone && (match = MONEY.exec(twin));)
    MONEY.lastIndex = Math.max(add(match.index), MONEY.lastIndex)
  return { amounts: keepLongest(amounts), counts }
}
