/**
 * Fixed outside inputs for byte-baseline tests: a frozen clock and UTC as the
 * local time zone (save-pdf.ts writes note dates with the local offset).
 * Mirrors apps/mobile/tests/pdf-engine/deterministic.ts.
 */

/** 2026-01-02T03:04:05Z */
export const FIXED_TIME_MS = Date.UTC(2026, 0, 2, 3, 4, 5)

/** Freeze Date at `ms` and set TZ to UTC; returns the restore function */
export function installFixedClock(ms: number = FIXED_TIME_MS): () => void {
  const RealDate = globalThis.Date
  const realTz = process.env.TZ
  process.env.TZ = 'UTC'
  const Fixed = function (this: unknown, ...args: unknown[]) {
    if (!new.target) return new RealDate(ms).toString()
    const ctorArgs = (args.length === 0 ? [ms] : args) as [number]
    return Reflect.construct(RealDate, ctorArgs, new.target)
  } as unknown as DateConstructor
  Object.setPrototypeOf(Fixed, RealDate)
  Object.defineProperty(Fixed, 'prototype', { value: RealDate.prototype })
  Fixed.now = () => ms
  globalThis.Date = Fixed
  return () => {
    globalThis.Date = RealDate
    if (realTz === undefined) delete process.env.TZ
    else process.env.TZ = realTz
  }
}
