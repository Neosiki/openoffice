/**
 * The text of a laid-out paragraph as its file has it.
 *
 * What is drawn is not all of it: the white space a line ends in is swallowed, a no-break space is
 * drawn as a plain one, and letters set in capitals are drawn as capitals. Whoever hands text back
 * to the model (the editor, a change of case, formatting of table cells) has to hand back what the
 * file says, or runs nobody touched are written anew.
 */
import type { GlyphRun, TextLine } from './render-tree'

export interface SourcePiece {
  text: string
  /** Index of the model run it belongs to */
  srcRun?: number
  /** What it is drawn as, or would be; none for a line break */
  run?: GlyphRun
  line: TextLine
  /** White space the end of its line swallowed */
  swallowed?: true
  /** A break inside the paragraph (<a:br/>), its text "\n" */
  isBreak?: true
}

/** The pieces of a paragraph, in the order they are read in. `lines` = its lines alone. */
export function sourcePieces(lines: readonly TextLine[]): SourcePiece[] {
  const out: SourcePiece[] = []
  for (const line of lines) {
    // Lines are laid out in the order they are seen in, which bidi text is not read in
    const runs = [...line.runs].sort(
      (a, b) =>
        (a.logicalOrder ?? Number.MAX_SAFE_INTEGER) - (b.logicalOrder ?? Number.MAX_SAFE_INTEGER),
    )
    for (const run of runs) {
      if (run.isBullet || run.text === '') continue
      out.push({ text: run.srcText ?? run.text, srcRun: run.srcRunIdx, run, line })
    }
    for (const run of line.trailingRuns ?? [])
      out.push({ text: run.text, srcRun: run.srcRunIdx, run, line, swallowed: true })
    if (line.softBreakAfter != null)
      out.push({ text: '\n', srcRun: line.softBreakAfter, line, isBreak: true })
  }
  return out
}

/** The size the file has a drawn run at (pt), to the hundredth */
export const statedPt = (run: GlyphRun, scale: number): number =>
  run.sizePt ?? Math.round((run.fontSizePx * 75) / (scale || 1)) / 100
