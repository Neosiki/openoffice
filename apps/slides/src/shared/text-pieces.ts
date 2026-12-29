/**
 * A laid-out text cut into its words or its letters: the one cut that Morph, the
 * animation player and the main process (which times a by-letter build) all go by.
 */
import type { GlyphRun, RenderTextLayout, ShapeRenderNode, TextLine } from '@genoffice/pptx-render'

/** Whether a shape draws a fill or a line of its own, for an effect to bring in before its text. */
export const drawsBody = ({ fill, stroke }: Pick<ShapeRenderNode, 'fill' | 'stroke'>): boolean =>
  (!!fill && fill.kind !== 'none') || !!stroke

export type MorphTextUnit = 'word' | 'char'

export interface TextPiece {
  /** what the piece says: the same on both slides for a pair */
  key: string
  /** index of the line it sits on */
  line: number
  /** the piece as a run of its own, placed where it is drawn */
  run: GlyphRun
}

/** Width of `text` in the run's font, in any unit: only ratios within one run are used */
export type MeasureRun = (run: GlyphRun, text: string) => number

const byLength: MeasureRun = (_run, text) => text.length

/** A stretch of a run as a run of its own. Its gradient still runs over the whole line. */
export function runPart(run: GlyphRun, text: string, x: number, widthPx: number): GlyphRun {
  const { gradient } = run
  const box = gradient?.box && { ...gradient.box, x: gradient.box.x + run.x - x }
  return { ...run, text, x, widthPx, ...(box ? { gradient: { ...gradient, box } } : {}) }
}

/** The gradient of a run that is drawn `k` times as large. */
export function grownGradient({ gradient }: GlyphRun, k: number): Pick<GlyphRun, 'gradient'> {
  if (!gradient?.box) return {}
  const { x, y, w, h } = gradient.box
  return { gradient: { ...gradient, box: { x: x * k, y: y * k, w: w * k, h: h * k } } }
}

/**
 * The words, or the characters, of a laid-out text. A piece's place inside its run is the
 * run's own width shared out by the measured widths, so pieces sit where the run drew them.
 */
export function textPieces(
  text: RenderTextLayout,
  unit: MorphTextUnit,
  measure: MeasureRun = byLength,
): TextPiece[] {
  const out: TextPiece[] = []
  text.lines.forEach((line, li) => {
    for (const run of line.runs) {
      // A field, an equation or a picture bullet is one thing whatever the unit. So is a
      // right-to-left run: its letters are drawn from its right end, and are not cut here.
      if (run.equation || run.image || run.field || run.rtl || !run.text) {
        if (run.text.trim() || run.equation || run.image)
          out.push({ key: run.text || '￼', line: li, run })
        continue
      }
      const whole = measure(run, run.text) || 1
      const re = unit === 'word' ? /\S+/g : /\S/gu
      for (const m of run.text.matchAll(re)) {
        const before = run.text.slice(0, m.index)
        const x = run.x + (measure(run, before) / whole) * run.widthPx
        const widthPx = (measure(run, m[0]) / whole) * run.widthPx
        out.push({ key: m[0], line: li, run: runPart(run, m[0], x, widthPx) })
      }
    }
  })
  return out
}

/** More pieces than this and an animated text is played whole */
export const MAX_ANIM_PIECES = 400

/** Text a build can be played on piece by piece: plain lines, not mirrored, not warped */
export const canCutLayout = (
  text: RenderTextLayout | undefined,
  box: { flipH?: boolean; flipV?: boolean },
): boolean => !!text && !text.vert && !text.txWarp && !text.columns && !box.flipH && !box.flipV

/** The paragraph each line belongs to: a line that does not start one continues the one before. */
export function lineParagraphs(lines: readonly TextLine[]): number[] {
  let at = -1
  return lines.map((line, i) => (line.paraStart === false && i > 0 ? at : ++at))
}

/**
 * The paragraph of each piece a build plays one by one, of one paragraph when `para` is
 * given: a bullet comes with the piece after it. None when the text is played whole.
 */
export function buildPieceParagraphs(
  text: RenderTextLayout | undefined,
  box: { flipH?: boolean; flipV?: boolean },
  unit: 'letter' | 'word',
  para?: number,
): number[] {
  if (!text || !canCutLayout(text, box)) return []
  const paraOf = lineParagraphs(text.lines)
  const paras = textPieces(text, unit === 'letter' ? 'char' : 'word')
    .filter((p) => !p.run.isBullet && (para == null || paraOf[p.line] === para))
    .map((p) => paraOf[p.line]!)
  return paras.length > MAX_ANIM_PIECES ? [] : paras
}

/**
 * The interval each piece of a build starts at, counted from the first piece. By letter
 * they follow one another evenly; by word a paragraph break takes an interval of its own.
 */
export function buildSlots(paras: readonly number[], unit: 'letter' | 'word'): number[] {
  let breaks = 0
  return paras.map((p, i) => {
    if (unit === 'word' && i > 0 && p !== paras[i - 1]) breaks++
    return i + breaks
  })
}
