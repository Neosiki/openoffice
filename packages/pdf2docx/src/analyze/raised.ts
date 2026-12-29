/**
 * Super- and subscripts: a note's number after its word ("간다.1)"), powers and
 * units (m²), formulas (H₂O, W₀). A PDF only draws them smaller and off the
 * baseline; rebuilt as plain small digits they read as part of the word.
 *
 * Marks the characters (Word output only, `AnalyzeOptions.wordMarks`), so that
 * table cells and paragraphs get them alike. A run counts only when it is small
 * against the character right beside it AND its foot stands off that
 * character's baseline. Measured on public documents: Hancom Office draws
 * superscripts at 0.64 of the size and 0.44 up, note numbers at 0.75 and 0.21,
 * subscripts at 0.64 and 0.08–0.12 down; TeX 0.7 and 0.36 up, 0.15 down;
 * browsers 0.83 and 0.4 up. Small text centred against a big word beside it
 * ("언어이해 | 홀수형") stays under 0.15 or far away.
 */
import type { PdfChar, RaisedText, Stroke } from '../ir'
import { groupIntoLines, isSpaceCode } from './lines'

/** size against the neighbour */
const MIN_RATIO = 0.5
const MAX_RATIO = 0.8
/** browsers' default; so little smaller only counts when far off the baseline */
const WIDE_MAX_RATIO = 0.86
const WIDE_MIN_UP = 0.3
const WIDE_MIN_DOWN = 0.15
/** foot above the neighbour's baseline, in the neighbour's size */
const MIN_UP = 0.18
const MAX_UP = 0.7
/** … and below it. The shallow ones are real only when clearly small */
const MIN_DOWN = 0.05
const DEEP_DOWN = 0.15
const MAX_DOWN = 0.45
const SHALLOW_MAX_RATIO = 0.72
/** gap to the neighbour, in its size: right after it, or … */
const NEAR_GAP = 0.25
/** … with a space between, for clear superscripts ("혹은 ➊연금") */
const SPACED_GAP = 0.75
const SPACED_MIN_UP = 0.3
/** loose boxes overlap this far at most; a reading over its word does more */
const MAX_OVERLAP = 0.8
/** longest run: words are raised too ("(가칭)", an example in brackets) … */
const MAX_UP_CHARS = 24
/** … but only when small and high; else, and below the line, it is a mark */
const MAX_MARK_CHARS = 6
/** a fraction's bar: this near to the run, and not much longer than it */
const BAR_GAP = 0.35
const BAR_OVERHANG = 0.6
const BAR_COVER = 0.7
/** … and the other side of a frame, this near */
const FRAME_GAP = 0.6

interface TextRun {
  chars: PdfChar[]
  size: number
  y: number
}

const isInk = (c: PdfChar): boolean =>
  !isSpaceCode(c.code) && c.code > 0x1f && c.noteRef === undefined && c.text.trim() !== ''

/** neighbours of one size on one baseline */
function runsOf(chars: readonly PdfChar[]): TextRun[] {
  const runs: TextRun[] = []
  for (const c of chars) {
    if (!isInk(c)) continue
    const last = runs[runs.length - 1]
    const tol = 0.05 * c.fontSize
    if (last && Math.abs(last.size - c.fontSize) <= tol && Math.abs(last.y - c.originY) <= tol) {
      last.chars.push(c)
    } else runs.push({ chars: [c], size: c.fontSize, y: c.originY })
  }
  return runs
}

/**
 * The run is a numerator or denominator: a short bar runs along it, with text
 * on the other side of the bar. Without that the bar is the underline of a
 * link, or, when there is one on both sides, the frame of a stamp.
 */
function isBarred(
  run: TextRun,
  up: boolean,
  em: number,
  strokes: readonly Stroke[],
  chars: readonly PdfChar[],
): boolean {
  const x0 = Math.min(...run.chars.map((c) => c.box.x0))
  const x1 = Math.max(...run.chars.map((c) => c.box.x1))
  const y0 = Math.min(...run.chars.map((c) => c.box.y0))
  const y1 = Math.max(...run.chars.map((c) => c.box.y1))
  const isNear = (gap: number, most = BAR_GAP): boolean => gap >= -0.1 * em && gap <= most * em
  const barsAt = (below: boolean, most: number): Stroke[] =>
    strokes.filter((s) => {
      if (s.orientation !== 'h') return false
      const cover = Math.min(x1, s.box.x1) - Math.max(x0, s.box.x0)
      if (cover < BAR_COVER * (x1 - x0)) return false
      if (s.box.x0 < x0 - BAR_OVERHANG * em || s.box.x1 > x1 + BAR_OVERHANG * em) return false
      const y = (s.box.y0 + s.box.y1) / 2
      return isNear(below ? y0 - y : y - y1, most)
    })
  const bars = barsAt(up, BAR_GAP)
  if (bars.length === 0) return false
  if (barsAt(!up, FRAME_GAP).length > 0) return true
  return bars.some((s) => {
    const y = (s.box.y0 + s.box.y1) / 2
    return chars.some((c) => {
      const x = (c.box.x0 + c.box.x1) / 2
      if (x <= s.box.x0 || x >= s.box.x1 || !isInk(c)) return false
      return isNear(up ? y - c.box.y1 : c.box.y0 - y)
    })
  })
}

function kindOf(
  run: TextRun,
  beside: PdfChar,
  isAfter: boolean,
  strokes: readonly Stroke[],
  chars: readonly PdfChar[],
): RaisedText['kind'] | null {
  const em = beside.fontSize
  if (!(em > 0)) return null
  const ratio = run.size / em
  const shift = (run.y - beside.originY) / em
  const first = run.chars[0]!
  const last = run.chars[run.chars.length - 1]!
  // whichever side the neighbour stands on (right-to-left lines)
  const gap =
    Math.max(
      Math.min(first.looseBox.x0, last.looseBox.x0) - beside.looseBox.x1,
      beside.looseBox.x0 - Math.max(first.looseBox.x1, last.looseBox.x1),
    ) / em
  if (ratio < MIN_RATIO || ratio > WIDE_MAX_RATIO || gap < -MAX_OVERLAP) return null
  const isMark = run.chars.length <= MAX_MARK_CHARS
  const isWide = ratio > MAX_RATIO
  if (shift > 0) {
    if (shift < (isWide ? WIDE_MIN_UP : MIN_UP) || shift > MAX_UP) return null
    if (gap > (shift >= SPACED_MIN_UP ? SPACED_GAP : NEAR_GAP)) return null
    if (!isMark && (isWide || shift < SPACED_MIN_UP || run.chars.length > MAX_UP_CHARS)) return null
    return isBarred(run, true, em, strokes, chars) ? null : 'superscript'
  }
  // nothing hangs below the line in front of its word
  if (!isAfter || !isMark || gap > NEAR_GAP) return null
  const down = -shift
  const minDown = isWide ? WIDE_MIN_DOWN : ratio <= SHALLOW_MAX_RATIO ? MIN_DOWN : DEEP_DOWN
  if (down < minDown || down > MAX_DOWN) return null
  return isBarred(run, false, em, strokes, chars) ? null : 'subscript'
}

/** Sets `vertAlign` on a page's super- and subscript characters, in place. */
export function markRaisedText(chars: readonly PdfChar[], strokes: readonly Stroke[]): void {
  for (const line of groupIntoLines(chars)) {
    const runs = runsOf(line.chars)
    if (runs.length < 2) continue
    /** the last character that stands on the line; scripts stand beside it */
    let onLine: PdfChar | undefined
    for (const [i, run] of runs.entries()) {
      const before = onLine
      const beside = before ?? runs[i + 1]?.chars[0]
      const kind = beside && kindOf(run, beside, before !== undefined, strokes, chars)
      if (!beside || !kind) {
        onLine = run.chars[run.chars.length - 1]
        continue
      }
      const vertAlign: RaisedText = { kind, basePt: beside.fontSize }
      for (const c of run.chars) c.vertAlign = vertAlign
    }
  }
}
