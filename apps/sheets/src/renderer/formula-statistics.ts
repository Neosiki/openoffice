/** What a list of numbers comes to, worked out the way Excel does. */
import { FormulaError, type Scalar } from './formula-scalars'

type Numbers = ArrayLike<number> & Iterable<number>

/** The smallest number that still has all its digits. */
const LEAST_WHOLE = 2 ** -1022

/** Scale only where the squares do not fit a number: scaling rounds, and the variance of
 * 69, 33 and 45 would no longer be 224. Shift before scaling so nearby large values keep
 * their differences. Take the square root before restoring the scale when only the
 * deviation fits. */
function spread(numbers: Numbers, less: 0 | 1, root: boolean): number | FormulaError {
  if (numbers.length <= less) return FormulaError.DIV
  let low = Infinity
  let high = -Infinity
  for (const value of numbers) {
    low = Math.min(low, value)
    high = Math.max(high, value)
  }
  if (low === high) return 0
  const range = high - low
  // For opposite extremes even the distance between them may not fit.
  const origin = Number.isFinite(range) ? low : 0
  const plain = squaresAround(numbers, origin, 1) / (numbers.length - less)
  if (Number.isFinite(plain) && plain >= LEAST_WHOLE) return root ? Math.sqrt(plain) : plain
  const scale = Number.isFinite(range) ? range : Math.max(-low, high)
  const normalized = squaresAround(numbers, origin, scale) / (numbers.length - less)
  const result = root ? Math.sqrt(normalized) * scale : normalized * scale * scale
  return Number.isFinite(result) ? result : FormulaError.NUM
}

/** The sum of the squared distances from the mean, in units of `scale` from `origin`. */
function squaresAround(numbers: Numbers, origin: number, scale: number): number {
  let sum = 0
  for (const value of numbers) sum += (value - origin) / scale
  const mean = sum / numbers.length
  let squares = 0
  for (const value of numbers) squares += ((value - origin) / scale - mean) ** 2
  return squares
}

/** `less`: 1 for a sample, 0 for all there are. */
export function variance(numbers: Numbers, less: 0 | 1): number | FormulaError {
  return spread(numbers, less, false)
}

export function deviation(numbers: Numbers, less: 0 | 1): Scalar {
  return spread(numbers, less, true)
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
  return sorted.length % 2 === 1 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2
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
  return high === undefined ? FormulaError.NUM : low + rest * (high - low)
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
