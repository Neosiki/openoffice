/**
 * Measuring and line breaking for slide infographics. Widths are in points
 * of the text's own size, so they do not depend on the slide canvas scale;
 * the layout converts them to canvas px with the deck's px-to-EMU factor.
 * Nothing here shortens a text: a text that does not fit is reported by the
 * caller as a reason not to place the infographic.
 */

/**
 * Width in points of `text` set at `sizePt` in `fontFamily`. A canvas
 * measurement fits: set the canvas font to `${sizePt}px` and the returned
 * px width is the width in points.
 */
export type MeasureSlideText = (
  text: string,
  sizePt: number,
  fontFamily: string,
  bold: boolean,
) => number

/** A character set one em wide: Hangul, CJK ideographs, kana and full-width forms. */
export function isWideCharacter(code: number): boolean {
  return (
    (code >= 0x1100 && code <= 0x115f) ||
    (code >= 0x2e80 && code <= 0xa4cf) ||
    (code >= 0xac00 && code <= 0xd7a3) ||
    (code >= 0xf900 && code <= 0xfaff) ||
    (code >= 0xfe30 && code <= 0xfe4f) ||
    (code >= 0xff00 && code <= 0xff60) ||
    (code >= 0xffe0 && code <= 0xffe6) ||
    code >= 0x20000
  )
}

/** Bold glyphs are wider than regular ones. */
const BOLD_FACTOR = 1.06

/**
 * A measurement that needs no font: wide characters one em, every other
 * character 0.6 em (wider than the average letter of common body fonts, so a
 * line it accepts fits in the real font too), bold 6% wider.
 */
export function estimateSlideTextWidth(
  text: string,
  sizePt: number,
  _fontFamily = '',
  bold = false,
): number {
  let ems = 0
  for (const char of text) ems += isWideCharacter(char.codePointAt(0)!) ? 1 : 0.6
  return ems * sizePt * (bold ? BOLD_FACTOR : 1)
}

export interface WrapResult {
  lines: string[]
  /** False when a single character is wider than the line, so the text cannot fit at all. */
  fits: boolean
}

/**
 * Breaks a text into lines no wider than `maxWidthPt`, the way a slide text
 * box wraps: at spaces first, inside a word only when the word alone is wider
 * than a line. Line breaks in the text start a new line. A word holding a
 * digit (a value with its unit, a year) is never broken: one that is wider
 * than a line does not fit, so the layout takes a smaller size or refuses.
 */
export function wrapSlideText(
  text: string,
  maxWidthPt: number,
  width: (part: string) => number,
): WrapResult {
  const lines: string[] = []
  let fits = maxWidthPt > 0
  for (const paragraph of text.split('\n')) {
    let line = ''
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const candidate = line ? `${line} ${word}` : word
      if (width(candidate) <= maxWidthPt) {
        line = candidate
        continue
      }
      if (line) lines.push(line)
      line = ''
      if (width(word) <= maxWidthPt) {
        line = word
        continue
      }
      // "128,4" over "00명" reads as two numbers
      if (/\p{Nd}/u.test(word)) fits = false
      for (const char of word) {
        if (line && width(line + char) > maxWidthPt) {
          lines.push(line)
          line = char
        } else line += char
        if (!line.slice(1) && width(char) > maxWidthPt) fits = false
      }
    }
    lines.push(line)
  }
  return { lines, fits }
}
