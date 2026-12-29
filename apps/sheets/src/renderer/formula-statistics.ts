/** What a list of numbers comes to, worked out the way Excel does. */
import { FormulaError, type Scalar } from './formula-scalars'

type Numbers = ArrayLike<number> & Iterable<number>

/** `less`: 1 for a sample, 0 for all there are. */
export function variance(numbers: Numbers, less: 0 | 1): number | FormulaError {
  if (numbers.length <= less) return FormulaError.DIV
  let sum = 0
  for (const value of numbers) sum += value
  const mean = sum / numbers.length
  let squares = 0
  for (const value of numbers) squares += (value - mean) ** 2
  return squares / (numbers.length - less)
}

export function deviation(numbers: Numbers, less: 0 | 1): Scalar {
  const spread = variance(numbers, less)
  return typeof spread === 'number' ? Math.sqrt(spread) : spread
}

export function product(numbers: Numbers): Scalar {
  let result = numbers.length === 0 ? 0 : 1
  for (const value of numbers) result *= value
  return Number.isFinite(result) ? result : FormulaError.NUM
}

/** The number that comes first of those that come most often. */
export function mode(numbers: Numbers): Scalar {
  const times = new Map<number, number>()
  let most = 1
  for (const value of numbers) {
    const now = (times.get(value) ?? 0) + 1
    times.set(value, now)
    if (now > most) most = now
  }
  if (most === 1) return FormulaError.NA
  for (const [value, count] of times) if (count === most) return value
  return FormulaError.NA
}

// The rest takes numbers in ascending order.

export function median(sorted: ArrayLike<number>): Scalar {
  if (sorted.length === 0) return FormulaError.NUM
  const middle = sorted.length >> 1
  if (sorted.length % 2 === 1) return sorted[middle]!
  const low = sorted[middle - 1]!
  const high = sorted[middle]!
  const sum = low + high
  return Number.isFinite(sum) ? sum / 2 : low / 2 + high / 2
}

export const largest = (sorted: ArrayLike<number>, position: number): Scalar =>
  (position < 1 ? undefined : sorted[sorted.length - Math.ceil(position)]) ?? FormulaError.NUM

export const smallest = (sorted: ArrayLike<number>, position: number): Scalar =>
  (position < 1 || position > sorted.length ? undefined : sorted[Math.floor(position) - 1]) ??
  FormulaError.NUM

/** The value at a place between two of them. */
function between(sorted: ArrayLike<number>, place: number): Scalar {
  const below = Math.floor(place)
  const low = sorted[below]
  if (low === undefined) return FormulaError.NUM
  const rest = place - below
  if (rest === 0) return low
  const high = sorted[below + 1]
  if (high === undefined) return FormulaError.NUM
  const span = high - low
  return Number.isFinite(span) ? low + rest * span : low * (1 - rest) + high * rest
}

export const percentile = (sorted: ArrayLike<number>, share: number): Scalar =>
  share < 0 || share > 1 ? FormulaError.NUM : between(sorted, share * (sorted.length - 1))

export const quartile = (sorted: ArrayLike<number>, quarter: number): Scalar =>
  percentile(sorted, Math.trunc(quarter) / 4)

/** PERCENTILE.EXC: the ends stand for 0 and 1, which nothing reaches. */
export const percentileWithin = (sorted: ArrayLike<number>, share: number): Scalar =>
  share <= 0 || share >= 1 ? FormulaError.NUM : between(sorted, share * (sorted.length + 1) - 1)

export const quartileWithin = (sorted: ArrayLike<number>, quarter: number): Scalar =>
  percentileWithin(sorted, Math.trunc(quarter) / 4)
