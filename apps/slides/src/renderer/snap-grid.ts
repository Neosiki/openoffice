/**
 * The grid of a slide as PowerPoint for Windows has it. Its lines run through the center of the
 * slide, not from the corner; an object dragged puts its left and top edge on them, and an arrow key
 * takes the edge that leads to the next one.
 */

/** The grid line nearest to `value`, on an axis `len` long */
export function gridLine(value: number, step: number, len: number): number {
  const origin = len / 2
  return origin + Math.round((value - origin) / step) * step
}

/** How far one arrow press takes a box from `lo` to `hi` until its leading edge is on the next line */
export function toNextLine(lo: number, hi: number, dir: 1 | -1, step: number, len: number): number {
  const edge = (dir > 0 ? hi : lo) - len / 2
  const lines = edge / step
  // an edge on a line, give or take rounding, goes on to the next one
  const next = dir > 0 ? Math.floor(lines + 1e-3) + 1 : Math.ceil(lines - 1e-3) - 1
  return next * step - edge
}

/** On screen, lines nearer than this are thinned out */
const MIN_LINE_PX = 36
/** and so are the dots a line is drawn with */
const MIN_DOT_PX = 5

/** The grid as drawn: dotted lines every `line` slide px, a dot every `dot` of them */
export function gridDrawing(step: number, zoom: number): { line: number; dot: number } | null {
  if (!(step > 0) || !(zoom > 0)) return null
  const every = (px: number) => Math.max(1, Math.ceil(px / (step * zoom) - 1e-6))
  const line = step * every(MIN_LINE_PX)
  let dot = step * every(MIN_DOT_PX)
  // a wide grid is dotted between its lines too
  if (dot * zoom > 2 * MIN_DOT_PX) dot /= Math.floor((dot * zoom) / MIN_DOT_PX)
  // the dots meet where the lines cross
  return { line, dot: line / Math.round(line / dot) }
}

/** A new guide lands 12.5 pt past the last one of its direction */
export const GUIDE_STEP_EMU = 158750

export function newGuidePosition(
  guides: ReadonlyArray<{ axis: 'v' | 'h'; pos: number }>,
  axis: 'v' | 'h',
  step: number,
): number {
  const last = guides.filter((g) => g.axis === axis).at(-1)
  return last ? Math.min(1, last.pos + step) : 0.5
}
