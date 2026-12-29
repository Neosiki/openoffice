/**
 * How the transitions of PowerPoint for Windows move: the few curves its effects share, read off
 * the frames of its own video export, and the tools to follow one that has no formula.
 * `t` is the time played, 0..1.
 */

export const clamp = (v: number) => Math.min(1, Math.max(0, v))

export const smooth = (t: number) => t * t * (3 - 2 * t)
export const cosine = (t: number) => (1 - Math.cos(Math.PI * t)) / 2
export const quad = (t: number) => (t < 0.5 ? 2 * t * t : 1 - 2 * (1 - t) * (1 - t))
/** Speeding up all the way: there at 0.71 of the time, and still from then on. */
export const rush = (t: number) => Math.min(1, 2 * t * t)

/** An S-curve that is `k` steep where it is half-way, at time `c`. */
export function settle(k: number, c: number): (t: number) => number {
  const s = (t: number) => 1 / (1 + Math.exp(-k * (t - c)))
  return (t) => (s(t) - s(0)) / (s(1) - s(0))
}

/** Speeds up into place, goes 3% too far and comes back. */
export function bounce(t: number): number {
  const landed = 0.78
  if (t < landed) return (t / landed) ** 2
  const late = (t - landed) / 0.11
  return 1 + 0.047 * Math.exp(-late) * Math.sin(Math.PI * late)
}

/** The value at `t` of a curve known at evenly spaced times. */
export function along(values: readonly number[], t: number): number {
  const at = clamp(t) * (values.length - 1)
  const i = Math.min(values.length - 2, Math.floor(at))
  const f = at - i
  const [b, c] = [values[i]!, values[i + 1]!]
  const a = values[i - 1] ?? b
  const d = values[i + 2] ?? c
  return b + (f / 2) * (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a)))
}

/** Fixed pseudo-random numbers in 0..1, so every frame and every screen draws the same pattern. */
export function noise(i: number): number {
  let v = Math.imul(i + 1, 0x9e3779b1)
  v = Math.imul(v ^ (v >>> 15), 0x85ebca6b)
  v = Math.imul(v ^ (v >>> 13), 0xc2b2ae35)
  return ((v ^ (v >>> 16)) >>> 0) / 0x100000000
}
