/**
 * Number and value texts of an infographic in the document's language.
 * A value keeps the decimals it was given with; a computed percent is marked
 * with "≈" whenever rounding changed it.
 */
import type { SharePart, TargetProgress } from '@genoffice/pipelines/infographics'
import { isWideCharacter } from './text'

/** Decimal places of a number as JavaScript writes it, at most 20. */
export function decimalsOf(value: number): number {
  const written = String(Math.abs(value))
  const [mantissa = '', exponent] = written.split('e')
  const fraction = mantissa.split('.')[1]?.length ?? 0
  const shift = exponent ? -Number(exponent) : 0
  return Math.max(0, Math.min(20, fraction + shift))
}

/** Rounds a computed amount (a total, a difference) to the decimals of the values it came from. */
export function roundLike(value: number, sources: readonly number[]): number {
  const decimals = Math.max(0, ...sources.map(decimalsOf))
  const rounded = Number(value.toFixed(Math.min(20, decimals)))
  return rounded === 0 ? 0 : rounded
}

/** Currency signs written before the number. */
const PREFIX_UNITS: ReadonlySet<string> = new Set(['$', '€', '£', '¥', '₩', '₹', '₺', '₫', '฿'])

/** Units written right after the number without a space. */
function attachesToNumber(unit: string): boolean {
  const first = unit.codePointAt(0)!
  return (
    unit.startsWith('%') || unit.startsWith('‰') || unit.startsWith('°') || isWideCharacter(first)
  )
}

const PERCENT_UNITS: ReadonlySet<string> = new Set(['%', 'percent', 'per cent', '퍼센트', '프로'])

/** Whether a unit already means percent, so its values are shares themselves. */
export function isPercentUnit(unit: string): boolean {
  return PERCENT_UNITS.has(unit.normalize('NFKC').trim().toLowerCase())
}

function resolveLocale(lang: string): string {
  const tag = lang.trim()
  if (!tag) return 'en'
  try {
    return Intl.NumberFormat.supportedLocalesOf([tag])[0] ?? 'en'
  } catch {
    return 'en'
  }
}

export interface ValueFormatter {
  /** A number with the decimals it has. */
  number(value: number): string
  /** A number with its unit. */
  value(value: number, unit: string): string
  /** A computed percent: rounded, marked "≈" when rounding changed it. */
  percent(part: Pick<SharePart | TargetProgress, 'percent' | 'roundedPercent'>): string
}

export function valueFormatter(lang: string): ValueFormatter {
  const locale = resolveLocale(lang)
  const fixed = (value: number, decimals: number, style: 'decimal' | 'percent' = 'decimal') =>
    new Intl.NumberFormat(locale, {
      style,
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    }).format(value === 0 ? 0 : value)
  const number = (value: number) => fixed(value, decimalsOf(value))
  return {
    number,
    value(value, unit) {
      if (!unit) return number(value)
      if (PREFIX_UNITS.has(unit))
        return value < 0 ? `-${unit}${number(-value)}` : `${unit}${number(value)}`
      return attachesToNumber(unit) ? `${number(value)}${unit}` : `${number(value)} ${unit}`
    },
    percent(part) {
      const decimals = decimalsOf(part.roundedPercent)
      const text = fixed(part.roundedPercent / 100, decimals, 'percent')
      return part.roundedPercent === part.percent ? text : `≈${text}`
    },
  }
}
