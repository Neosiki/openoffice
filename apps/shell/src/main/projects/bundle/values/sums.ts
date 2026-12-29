/** Numbers as sums are written: 1,250,000, 125만, 12억 3,456만, 1억2천만, 844백만, 1.6조 */
import type { Rewritten } from './date'
import { BIG_UNITS } from './numerals'
import { matchAt } from './scan'

/** A number with thousands and decimals, whole: it does not end inside a longer one */
export const NUMBER = '\\d{1,16}(?:,\\d{3}){0,6}(?:\\.\\d{1,6})?(?!\\d|[.,]\\d)'
const TERM = new RegExp(`(${NUMBER})(?:(\\s{0,2})([십백천][만억조]?|[만억조]))?(\\s{0,2})`, 'y')

const SMALL_SCALES: Record<string, number> = { 천: 1000, 백: 100, 십: 10 }
const BIG_SCALES = Object.fromEntries(BIG_UNITS) as Record<string, number>
const scaleOf = ({ small, big }: Pick<Term, 'small' | 'big'>) =>
  (SMALL_SCALES[small] ?? 1) * (BIG_SCALES[big] ?? 1)

/** A number and the unit after it: the "2천만" of "1억 2천만" */
export interface Term {
  number: string
  /** The blanks before the unit */
  gap: string
  /** 십, 백 or 천 */
  small: string
  /** 만, 억 or 조 */
  big: string
  /** The blanks after the unit */
  after: string
  end: number
}

export const hasUnit = ({ small, big }: Term) => small !== '' || big !== ''

/** The terms of one sum from `at` on: units only get smaller, so "5만 3만" are two sums */
export function termsAt(twin: string, at: number): Term[] {
  const terms: Term[] = []
  let smallest = Infinity
  let lowest = Infinity
  for (let from = at; ;) {
    const match = matchAt(TERM, twin, from)
    if (!match) return terms
    const [whole, number, gap = '', unit = '', after] = match as unknown as [
      string,
      string,
      string | undefined,
      string | undefined,
      string,
    ]
    const big = unit.slice(-1) in BIG_SCALES ? unit.slice(-1) : ''
    const small = big ? unit.slice(0, -1) : unit
    const [smallScale, bigScale] = [SMALL_SCALES[small] ?? 1, BIG_SCALES[big] ?? 1]
    if (smallScale >= smallest || bigScale >= lowest) return terms
    const end = from + whole.length - after.length
    terms.push({ number, gap, small, big, after, end })
    if (!unit) return terms
    smallest = big ? Infinity : smallScale
    if (big) lowest = bigScale
    from = end + after.length
  }
}

/** What the terms come to, or null when that is no whole number */
export function sumOf(terms: readonly Term[]): number | null {
  let sum = 0
  let scale = 1
  for (const { number, small, big } of [...terms].reverse()) {
    // "5.000 €" is five thousand in half of the languages, so it is not known
    if (!small && !big && /^\d{1,3}\.\d{3}$/.test(number)) return null
    if (big) scale = BIG_SCALES[big]!
    const [whole, decimals = ''] = number.split('.') as [string, string?]
    const [first, ...rest] = whole.split(',') as [string, ...string[]]
    if (rest.length && first.length > 3) return null
    const part = Number(first + rest.join('') + decimals) * (SMALL_SCALES[small] ?? 1) * scale
    if (part % 10 ** decimals.length) return null
    sum += part / 10 ** decimals.length
  }
  return Number.isSafeInteger(sum) ? sum : null
}

export const withThousands = (digits: string) => digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',')

/** Writes `to` in the units and the figures of `terms` */
export function sumLike(terms: readonly Term[], to: number): Rewritten {
  const first = terms[0]!
  const decimals = first.number.split('.')[1] ?? ''
  const commas =
    terms.some(({ number }) => number.includes(',')) ||
    !terms.some(({ number }) => /^\d{4}/.test(number))
  const figure = (value: number | string) => {
    const [whole, rest] = String(value).split('.') as [string, string?]
    return (commas ? withThousands(whole) : whole) + (rest ? `.${rest}` : '')
  }
  const only = terms.length === 1
  if (only && !hasUnit(first)) return { text: figure(decimals ? `${to}.${decimals}` : to) }

  /** "8천만", "1억2천만": a digit before each unit, not a count of units as in "844백만" */
  const spelled = terms.some(({ number, small }) => small && number.length === 1)
  const blank = terms.slice(0, -1).find(({ big }) => big)?.after ?? (spelled ? '' : ' ')
  /** In 조, 억 and 만, and what is left below them */
  const inBigUnits = (write: (value: number, big: string) => string) =>
    [...BIG_UNITS, ['', 1] as const]
      .map(
        ([big, scale]) => [Math.floor(to / scale) % (big === '조' ? Infinity : 1e4), big] as const,
      )
      .flatMap(([value, big]) => (value ? write(value, big) + big : []))
      .join(blank)
  const uneven = (): Rewritten => ({
    text: to % 1e4 ? figure(to) : inBigUnits(figure),
    doubt: 'inexact',
  })

  if (spelled)
    return { text: inBigUnits((value, big) => spelledOut(terms, value, big) ?? figure(value)) }
  if (!only) {
    const belowTenThousand = terms.some(({ big }) => !big)
    return to % 1e4 && !belowTenThousand ? uneven() : { text: inBigUnits(figure) }
  }
  // one unit: as many decimals as there were, or one
  const places = Math.max(decimals.length, 1)
  const step = scaleOf(first) / 10 ** places
  if (step >= 1 && to % step) return uneven()
  const fixed = (to / scaleOf(first)).toFixed(places)
  const number = decimals.endsWith('0') ? fixed : fixed.replace(/\.?0+$/, '')
  return { text: figure(number) + first.gap + first.small + first.big }
}

/** "2천", "7천5백": a part of a sum in its small units, or null when it is plainer in figures */
function spelledOut(terms: readonly Term[], value: number, big: string): string | null {
  const least = terms.some(({ small }) => small === '십') ? 10 : 100
  // 억 and 조 are counted in figures ("12억") unless this very sum spells them out ("3천억")
  const counted = (big === '억' || big === '조') && !terms.some((t) => t.small && t.big === big)
  if (counted || value % least) return null
  const between = terms.find((term) => term.small && !term.big)?.after ?? ''
  return Object.entries(SMALL_SCALES)
    .flatMap(([unit, scale]) => {
      const digit = Math.floor(value / scale) % 10
      return digit ? `${digit}${unit}` : []
    })
    .join(between)
}
