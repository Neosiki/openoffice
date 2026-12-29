/**
 * Chinese, Japanese or Korean written from top to bottom. Its letters stand
 * upright, so their angles show nothing, but the analysis looks for lines
 * across the page and makes scraps of one letter each.
 */
import type { PdfChar } from '../ir'
import { isEastAsianScript } from '../script'

/**
 * a page of columns: over this share of all its letters, figures and Latin
 * ones too, stand right above the next one. A table of figures or a page of
 * English can have labels written down in it: measured, such pages stay below
 * 0.5 and vertical writing with dates and Latin words in it is over 0.7. In
 * doubt a page stays text, for a picture loses all its cells…
 */
const STACKED_SHARE = 0.6
/** …out of at least this many, or the labels of a narrow table look like one */
const STACKED_PAIRS = 20
/** the next letter down is this many letter sizes away at least, and at most */
const STEP_MIN = 0.5
const STEP_MAX = 2
/** and no further aside than this */
const ASIDE_MAX = 0.3

export function isWrittenDown(chars: readonly PdfChar[]): boolean {
  let letters = 0
  let pairs = 0
  let stacked = 0
  let last: PdfChar | null = null
  for (const c of chars) {
    if (c.isGenerated || c.invisible || c.text.trim() === '') continue
    letters++
    if (last && isEastAsianScript(last.script) && isEastAsianScript(c.script)) {
      pairs++
      const down = (last.originY - c.originY) / c.fontSize
      const aside = Math.abs(last.originX - c.originX) / c.fontSize
      if (aside < ASIDE_MAX && down > STEP_MIN && down < STEP_MAX) stacked++
    }
    last = c
  }
  return pairs >= STACKED_PAIRS && stacked > STACKED_SHARE * letters
}
