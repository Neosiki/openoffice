/**
 * East Asian vertical text (<a:bodyPr vert="eaVert">) is level text set as wide as the box is
 * high and turned a quarter clockwise, with its East Asian letters upright again. Indents, tabs,
 * alignment, justified lines and line breaks are those of level text (measured on PowerPoint for
 * Windows). Two things differ, and they are all this file adds to the metrics of a face:
 *   - An upright letter takes its step down the column where a level one takes its width.
 *   - The middle of a column is what its text stands on: every run has the middle of its own
 *     Windows height there, whatever its font and size.
 */
import {
  graphemes,
  typesetWidth,
  uprightByWidth,
  type FontMetricsProvider,
  type RunStyle,
  type UprightLetter,
} from './metrics'
import { faceSlot, type EaLang } from './line-rules'
import type { GlyphRun } from './render-tree'

/** Half of a single-spaced line, per em */
const HALF_LINE = 0.6

/** What a run sets in its a:ea face stands upright, the rest lies down with the Latin letters
 *  (130 characters asked for in two faces). */
const standsUpright = (char: string, eaLang: EaLang | undefined): boolean =>
  faceSlot(char, eaLang) === 'ea'

/** Upright letters one by one, and the stretches between them. */
function columnPieces(text: string, eaLang: EaLang | undefined): string[] {
  const out: string[] = []
  let lying = false
  for (const g of graphemes(text)) {
    const upright = standsUpright(g, eaLang)
    if (!upright && lying) out[out.length - 1] += g
    else out.push(g)
    lying = !upright
  }
  return out
}

export const uprightLetter = (
  own: FontMetricsProvider,
  char: string,
  style: RunStyle,
): UprightLetter =>
  own.upright?.(char, style) ?? uprightByWidth(own.measure(char, style), style.fontSizePx)

const made = new WeakMap<FontMetricsProvider, FontMetricsProvider>()

/** The metrics to lay a column out with as if it were a level line. */
export function columnMetrics(own: FontMetricsProvider): FontMetricsProvider {
  let column = made.get(own)
  if (column) return column
  const changes: Partial<FontMetricsProvider> = {
    metrics: (style) => {
      const half = HALF_LINE * style.fontSizePx
      return { ...own.metrics(style), win: { ascent: half, descent: half } }
    },
    measure: (text, style) =>
      columnPieces(text, style.eaLang).reduce(
        (sum, piece) =>
          sum +
          (standsUpright(piece, style.eaLang)
            ? uprightLetter(own, piece, style).advance
            : own.measure(piece, style)),
        0,
      ),
  }
  if (own.kernPair)
    changes.kernPair = (left, right, style) =>
      standsUpright(left, style.eaLang) || standsUpright(right, style.eaLang)
        ? 0
        : own.kernPair!(left, right, style)
  column = Object.assign(Object.create(own) as FontMetricsProvider, changes)
  made.set(own, column)
  return column
}

export interface ColumnPlace {
  /** Where the middle of the run's line comes across the box (px) */
  middle: number
  /** How far above its baseline the renderer hangs the run (px) */
  lift: number
  /** The metrics of the face itself */
  metrics: FontMetricsProvider
  /** The step slide text is laid out in (px) */
  unitPx: number
  eaLang?: EaLang
}

/**
 * A run laid out with columnMetrics → the runs drawn: each upright letter by itself, the text
 * between them turned. Its `x` is how far down the column it starts.
 */
export function columnRuns(run: GlyphRun, place: ColumnPlace): GlyphRun[] {
  const { middle, lift, metrics: own, unitPx, eaLang } = place
  if (run.image && !run.equation)
    return [{ ...run, x: middle - run.widthPx / 2, baselineY: run.x + (run.ascentPx ?? 0) }]
  const style: RunStyle = {
    fontFamily: run.fontFamily,
    fontSizePx: run.fontSizePx,
    bold: run.bold,
    italic: run.italic,
    unitPx,
    ...(eaLang ? { eaLang } : {}),
    ...(run.standIn ? { standIn: run.standIn } : {}),
    ...(run.kerningOff ? { kerning: false } : {}),
  }
  const m = own.metrics(style)
  const { ascent, descent } = m.win ?? m
  const foot = middle - (ascent - descent) / 2 + lift
  const pieces = run.equation ? [] : columnPieces(run.text, eaLang)
  const { gradient } = run
  const span = gradient?.box
  /** Text turned, starting at `top` with the head of its letters at `head`: its gradient turns along */
  const turned = (head: number, top: number): GlyphRun => {
    const box = span && { ...span, x: run.x + span.x - top, y: span.y + head - middle - lift }
    const fill = box ? { gradient: { ...gradient, box } } : {}
    return { ...run, x: head, baselineY: top + lift, rotate90: true, ...fill }
  }
  if (!pieces.some((p) => standsUpright(p, eaLang))) return [turned(foot, run.x)]

  const column = columnMetrics(own)
  const spacing = (run.letterSpacingPx ?? 0) + (run.justifyExtraPx ?? 0)
  let at = run.x
  return pieces.map((text, i) => {
    const top = at
    const step =
      i === pieces.length - 1
        ? run.x + run.widthPx - at
        : typesetWidth(text, style, column) + spacing * graphemes(text).length
    at += step
    if (!standsUpright(text, eaLang))
      return {
        ...turned(foot, top),
        text,
        widthPx: step,
        ...(run.setWidthPx === undefined ? {} : { setWidthPx: typesetWidth(text, style, own) }),
      }
    const letter = uprightLetter(own, text, style)
    const widthPx = own.measure(text, style)
    const x = middle + letter.across
    const baselineY = top + letter.down
    if (letter.turned) return { ...turned(x + lift, baselineY), text, widthPx }
    const upright = { ...run, text, x, baselineY, widthPx, ascentPx: letter.down }
    if (!span) return upright
    // the gradient of the column is turned even where the letter is not
    const across = middle - span.y - span.h - x
    const box = { x: across, y: run.x + span.x - baselineY, w: span.h, h: span.w }
    return { ...upright, gradient: { ...gradient, angleDeg: gradient.angleDeg + 90, box } }
  })
}
