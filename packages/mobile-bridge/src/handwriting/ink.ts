/** One stroke, from pen down to pen up, in the order in which the pen went. */
export interface InkStroke {
  readonly x: readonly number[]
  /** Grows downwards, in the same unit as `x`. The unit itself does not matter. */
  readonly y: readonly number[]
  /** When the pen was at each point, in milliseconds from any one moment. See `recognize`. */
  readonly t?: readonly number[]
}

/** The engine's own rule: it looks at no more of the text before the line. */
const BEFORE = 20

export const textBefore = (text: string): string => [...text].slice(-BEFORE).join('')

/**
 * The strokes without broken points. Either every point of the line has a time or none has: the
 * engine takes the speed of the pen from them, so times that jump back or stand still are worse
 * than none.
 */
export function cleanInk(strokes: readonly InkStroke[]): InkStroke[] {
  const lines = strokes
    .map(({ x, y, t }) =>
      x
        .map((at, i) => ({ x: at, y: y[i], t: t?.[i] ?? NaN }))
        .filter((point) => Number.isFinite(point.x) && Number.isFinite(point.y)),
    )
    .filter((points) => points.length > 0)
  const times = lines.flat().map((point) => point.t)
  const timed =
    times[times.length - 1] > times[0] && times.every((t, i) => i === 0 || t >= times[i - 1])
  return lines.map((points) => ({
    x: points.map((point) => point.x),
    y: points.map((point) => point.y),
    ...(timed && { t: points.map((point) => Math.round(point.t)) }),
  }))
}
