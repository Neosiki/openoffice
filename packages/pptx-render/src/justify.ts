/**
 * Shares out the room left on a justified line as PowerPoint for Windows does (measured letter by
 * letter on Korean, Japanese, Chinese, English and mixed lines):
 *   - Text tagged with an East Asian language opens between its letters too. The spaces widen
 *     first, until each is half an em across; what is left goes in equal parts to every space
 *     and every such letter.
 *   - Other text only opens its spaces, all by the same factor. A line of one long English word
 *     stays as it is.
 *   - "Distributed" text opens every letter, whatever its language.
 *   - What stands before the last tab of the line keeps its place.
 */
import type { GlyphRun } from './render-tree'
import { graphemes, type FontMetricsProvider } from './metrics'

const WIDE_SPACE_EM = 0.5

export function justifyLine(
  runs: GlyphRun[],
  extra: number,
  opensLetters: (run: GlyphRun) => boolean,
  metrics: FontMetricsProvider,
): GlyphRun[] {
  if (!(extra > 0)) return runs
  const from = runs.reduce((at, r, i) => (r.text.includes('\t') ? i + 1 : at), 0)
  const parts = runs.slice(from).map((run) => {
    const letters = graphemes(run.text)
    const spaces = letters.filter((g) => g === ' ').length
    const style = {
      fontFamily: run.fontFamily,
      fontSizePx: run.fontSizePx,
      bold: run.bold,
      italic: run.italic,
      ...(run.standIn ? { standIn: run.standIn } : {}),
    }
    const ls = run.letterSpacingPx ?? 0
    const natural = (text: string): number =>
      metrics.measure(text, style) + ls * graphemes(text).length
    // A space alone may be wider than those of its font (hangul-space.ts)
    const space = !spaces ? 0 : run.text === ' ' ? run.widthPx : natural(' ')
    return {
      run,
      natural,
      letters: letters.length,
      spaces,
      space,
      room: Math.max(WIDE_SPACE_EM * run.fontSizePx - space, 0),
      open: opensLetters(run),
    }
  })
  // Nothing opens after the last letter of the line, nor in the spaces that trail it
  const last = parts[parts.length - 1]
  if (!last) return runs
  const tail = last.run.text.length - last.run.text.replace(/ +$/, '').length
  last.spaces -= tail
  const lastLetter = tail ? 0 : 1

  const total = (of: (p: (typeof parts)[number]) => number): number =>
    parts.reduce((sum, p) => sum + of(p), 0)
  const openEnd = last.open ? lastLetter + tail : 0
  const gaps = total((p) => (p.open ? p.letters : p.spaces)) - openEnd
  const bySpaces = gaps === total((p) => p.spaces)
  const wide = total((p) => p.spaces * (bySpaces ? p.space : p.room))
  const filled = wide > 0 ? (bySpaces ? extra / wide : Math.min(extra / wide, 1)) : 0
  const each = bySpaces || gaps <= 0 ? 0 : Math.max(extra - filled * wide, 0) / gaps
  if (!filled && !each) return runs

  let shift = 0
  const out = parts.flatMap((p): GlyphRun[] => {
    const { run } = p
    const letter = p.open ? each : 0
    const space = (bySpaces ? p.space : p.room) * filled + each - letter
    const isLast = p === last
    // Pieces end where a space does: the letters of one are drawn at one spacing
    const texts = p.spaces ? (run.text.match(/[^ ]+ *| +/g) ?? [run.text]) : [run.text]
    // What share of the run each has; the only one has all of it
    const widths = texts.length > 1 ? texts.map(p.natural) : [1]
    const sum = widths.reduce((a, b) => a + b, 0)
    let x = run.x
    let spacesLeft = p.spaces
    return texts.map((text, i) => {
      const width = (widths[i]! / (sum || 1)) * run.widthPx
      const spaces = Math.min(/ +$/.exec(text)?.[0].length ?? 0, spacesLeft)
      spacesLeft -= spaces
      const count = graphemes(text).length - (isLast && i === texts.length - 1 ? openEnd : 0)
      const wider = count * letter + spaces * space
      const piece: GlyphRun = {
        ...run,
        text,
        x: x + shift,
        widthPx: width + wider,
        ...(letter ? { justifyExtraPx: letter } : {}),
        ...(run.setWidthPx === undefined
          ? {}
          : {
              setWidthPx: Math.max(width - (run.letterSpacingPx ?? 0) * graphemes(text).length, 0),
            }),
      }
      x += width
      shift += wider
      return piece
    })
  })
  return [...runs.slice(0, from), ...out]
}
