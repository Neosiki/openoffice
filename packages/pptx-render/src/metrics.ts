/**
 * 2.3 Text metrics (fidelity linchpin) — font metrics abstraction layer.
 *
 * The key to fidelity is owning the font metrics: don't rely on browser Canvas
 * measureText (untestable, inconsistent across environments); instead parse real
 * font files with opentype.js to get exact advance width / ascent / descent, so
 * any environment (including node unit tests) yields deterministic wrapping and
 * line-height results.
 *
 * Design: FontMetricsProvider interface + two implementations:
 *   1. OpentypeMetrics — real fonts (opentype.Font), pixel-accurate.
 *   2. HeuristicMetrics — deterministic fallback without font files (advance
 *      estimated by character class), keeping wrapping logic unit-testable and
 *      cross-environment consistent; once the frontend loads real fonts it
 *      switches to exact metrics automatically.
 */

import type { BoldStep } from './bold-step'
import type { VerticalForm } from './vertical-forms'

export interface RunStyle {
  fontFamily: string
  fontSizePx: number
  bold: boolean
  italic: boolean
  /** Apply kern pairs when measuring (PowerPoint kerns only at fontSize ≥ rPr kern; default true) */
  kerning?: boolean
  /** The step slide text is laid out in (px), see typesetWidth; absent = exact widths */
  unitPx?: number
  /** CJK substitution script for a missing fontFamily (from run altLang/lang or the
   *  bucket @charset, PowerPoint semantics); overrides name-based classification */
  substScript?: 'ja' | 'ko' | 'sc' | 'tc'
  /** The run's East Asian language: in vertical text its curly quotes stand upright then */
  eaLang?: 'ja' | 'ko' | 'sc' | 'tc'
  /** The text has no CJK characters: a missing family substitutes as western even when
   *  its name looks CJK (PowerPoint picks the substitute per character script — prod_026's
   *  "ISO 45001" in a missing NanumSquare face sets in Calibri, not Malgun) */
  latinOnly?: boolean
  /** The face lacks these characters, and this font has them (FontMetricsProvider.standIn). Their
   *  widths are its own; the line is still set in the face. */
  standIn?: string
  /**
   * Withheld from the model: the label is all a model ever sees in place of the
   * run's words. Carried on the style so every token a run splits into inherits
   * it — a run is broken into words and glyphs for layout, and the tokens are
   * the only thing the render tree keeps afterwards.
   */
  redact?: string
}

export interface FontMetrics {
  /** Ascent at the font size (baseline to top, px) */
  ascent: number
  /** Descent at the font size (baseline to bottom, px, positive) */
  descent: number
  /** Suggested line height (px) — the line box, without external leading */
  lineHeight: number
  /** External leading (hhea lineGap, px): advances the next line but sits outside the
   *  line box (CoreText/PowerPoint single-spacing = lineHeight + externalLeading) */
  externalLeading?: number
  /** What Windows lets the face reach above and below the baseline, and the gap it leaves between
   *  two lines beyond that (px); unset = the two above */
  win?: { ascent: number; descent: number; gap?: number }
}

/** An upright letter in a column of vertical text (px). */
export interface UprightLetter {
  /** Step down the column to the next letter */
  advance: number
  /** Origin of its glyph, down from the start of the step and right from the middle of the column */
  down: number
  across: number
  /** The glyph lies on its side: a bracket turns with the column */
  turned?: true
}

/** An upright letter `wide` px across whose face says nothing about vertical text. */
export function uprightByWidth(wide: number, em: number): UprightLetter {
  return { advance: wide, down: (wide - em) / 2 + 0.88 * em, across: -wide / 2 }
}

/** One glyph's outline at 1000 units per em, y down, origin on the baseline. */
export interface GlyphOutline {
  /** SVG path data; empty for a glyph with no ink */
  d: string
  advance: number
  /** ink extent above and below the baseline (bottom is negative for ink that ends above it) */
  top: number
  bottom: number
}

/** The outline of a letter of drawn text, and what has to be made of it: its face is not italic or
 *  not bold where the text is. */
export interface TextOutline extends GlyphOutline {
  slant?: true
  thicken?: true
}

export interface FontMetricsProvider {
  /** Line metrics for this font + size. */
  metrics(style: RunStyle): FontMetrics
  /** Advance width of a piece of text under this style (px). */
  measure(text: string, style: RunStyle): number
  /**
   * What the face's own `kern` table adds between two characters (px); null when the face has
   * no such table. PowerPoint for Windows reads no other kerning: a face that keeps its pairs
   * in GPOS alone (Pretendard) is set unkerned. Unimplemented = the pairs `measure` applies.
   */
  kernPair?(left: string, right: string, style: RunStyle): number | null
  /** Whether the style's face has a glyph for the character. Unimplemented = it has. */
  covers?(char: string, style: RunStyle): boolean
  /** The font a character is taken from that the style's face lacks; undefined when the face has
   *  it, or no font at hand does. Unimplemented = the caller looks in the run's other face. */
  standIn?(char: string, style: RunStyle): string | undefined
  /** Whether bold text of this style has to be made from a face that is not bold. PowerPoint steps
   *  its letters by rules of its own then (bold-step.ts), which `measure` follows: what the
   *  browser draws has to be spread to that width. */
  thickens?(style: RunStyle): boolean
  /** Width of a space between two Hangul syllables, in a face that has one of its own for it
   *  (Noto Sans KR: 0.28em for 0.224em); undefined for any other. */
  hangulSpace?(style: RunStyle): number | undefined
  /** Missing fonts are replaced as PowerPoint for Windows does it: their text is kerned like any
   *  other, and a name that says heavy ("Futura Black") does not make it bold. Unset = as
   *  PowerPoint for Mac does. */
  readonly replacesLikeWindows?: boolean
  /** Changes when a width asked for before may be different now (fonts arriving late). */
  widthsVersion?(): number
  /**
   * CSS font family actually used for drawing. When a missing font is substituted
   * by an installed one, return the substitute name so the renderer draws with the
   * same font file the metrics used (otherwise baked run x positions drift from the
   * real widths of the browser's own fallback font → overlap/squeezing).
   * Unimplemented = use the original name. `text` lets implementations adjust per
   * script (complex-script runs measure/draw with the same shaping font).
   */
  displayFamily?(style: RunStyle, text?: string): string
  /**
   * True when the requested family is missing and a same-script/class font was
   * substituted. PowerPoint for Mac never kerns substituted text, so layout drops kerning for
   * these runs (not with replacesLikeWindows). Metric-compatible alias resolutions
   * (Calibri→Carlito) are NOT substitutions — PowerPoint has those fonts and kerns them.
   * Unimplemented = never.
   */
  substituted?(style: RunStyle): boolean
  /**
   * Outline of one character in the style's family, or in a math face when that
   * family lacks it; null when no font at hand has the glyph. Equations are
   * typeset from these, so a provider without it leaves them as text.
   */
  glyphOutline?(char: string, style: RunStyle): GlyphOutline | null
  /**
   * Outline of a character of the text as it is drawn: in the face of the style, or the one that
   * stands in for a character it lacks. Null when no font at hand has it. A provider without it
   * leaves warped text to the renderer, which can only turn and stretch whole letters.
   */
  textOutline?(char: string, style: RunStyle): TextOutline | null
  /** How a letter stands in vertical text; absent = by its width, in the middle of the column */
  upright?(char: string, style: RunStyle): UprightLetter
}

// ── Grapheme clusters ───────────────────────────────────────────────

const SEGMENTER: Intl.Segmenter | null =
  typeof Intl !== 'undefined' && 'Segmenter' in Intl
    ? new Intl.Segmenter(undefined, { granularity: 'grapheme' })
    : null

/**
 * Split by grapheme cluster (combining marks / ZWJ emoji / flags / skin-tone
 * sequences stay intact). Both measurement and line breaking must treat clusters
 * as the smallest unit — splitting by code point would push Thai combining vowels
 * to a line start and measure an emoji sequence as N character widths.
 */
export function graphemes(text: string): string[] {
  if (SIMPLE_RE.test(text)) return text.split('')
  if (!SEGMENTER) return [...text]
  const out: string[] = []
  for (const s of SEGMENTER.segment(text)) out.push(s.segment)
  return out
}

// ── PowerPoint's text widths ─────────────────────────────────────────

/** PowerPoint lays text out in steps of 1/576 inch. */
export const LAYOUT_UNIT_PT = 0.125

/** Scripts whose letters join or reorder: a word is not the sum of its letters. */
const JOINING_RE =
  /[\u0590-\u08ff\u0900-\u0dff\u0e00-\u0fff\u1000-\u109f\u1780-\u17ff\ufb1d-\ufdff\ufe70-\ufeff]/
/** Every character is a cluster of its own: no need to ask the segmenter, which is slow. */
const SIMPLE_RE =
  /^[\u0020-\u007e\u00a0-\u024f\u2010-\u2027\u2030-\u205e\u2190-\u21ff\u2460-\u27bf\u3001-\u3029\u3030-\u3098\u309b-\u33ff\u3400-\u9fff\uac00-\ud7a3\uff01-\uffe6]*$/

type Widths = Map<string, number>

const typesetCache = new WeakMap<
  FontMetricsProvider,
  {
    version: number
    styles: Map<string, Widths>
    /** The same by the style itself: the words of a run share one */
    known: WeakMap<RunStyle, Widths>
  }
>()

function typesetWidths(style: RunStyle, metrics: FontMetricsProvider): Widths {
  const version = metrics.widthsVersion?.() ?? 0
  let entry = typesetCache.get(metrics)
  if (!entry || entry.version !== version)
    typesetCache.set(metrics, (entry = { version, styles: new Map(), known: new WeakMap() }))
  const known = entry.known.get(style)
  if (known) return known
  const key = `${style.fontFamily}|${style.fontSizePx}|${style.unitPx}|${style.bold ? 1 : 0}${style.italic ? 1 : 0}${style.latinOnly ? 1 : 0}|${style.substScript ?? ''}|${style.eaLang ?? ''}|${style.standIn ?? ''}`
  let widths = entry.styles.get(key)
  if (!widths) entry.styles.set(key, (widths = new Map()))
  entry.known.set(style, widths)
  return widths
}

/** Splits text into the pieces typesetWidth adds up; null for text that has to be shaped whole. */
export function typesetPieces(text: string): string[] | null {
  return JOINING_RE.test(text) ? null : graphemes(text)
}

/** What kerning adds between two neighbouring pieces, as `style` says. */
export function typesetKern(
  left: string,
  right: string,
  style: RunStyle,
  metrics: FontMetricsProvider,
): number {
  if (style.kerning === false) return 0
  if (metrics.kernPair) return metrics.kernPair(left, right, style) ?? 0
  const k =
    metrics.measure(left + right, style) -
    metrics.measure(left, style) -
    metrics.measure(right, style)
  return Number.isFinite(k) && Math.abs(k) >= 1e-6 ? k : 0
}

/**
 * Width of text on a slide. PowerPoint for Windows rounds the advance of every character to
 * 1/576 inch and adds the kerning pairs as they are (measured on 16 families, 7..40pt: every
 * line is within 0.02pt). Exact advances drift from it by up to 1pt in a 30-character line,
 * which moves a line break wherever a word just fits. Without `unitPx` = `measure`.
 */
export function typesetWidth(text: string, style: RunStyle, metrics: FontMetricsProvider): number {
  const unit = style.unitPx
  if (!unit || !text) return metrics.measure(text, style)
  const pieces = typesetPieces(text)
  if (!pieces) return metrics.measure(text, style)
  const widths = typesetWidths(style, metrics)
  let plain: RunStyle | undefined
  let w = 0
  for (let i = 0; i < pieces.length; i++) {
    const c = pieces[i]!
    let a = widths.get(c)
    if (a === undefined) {
      plain ??= { ...style, kerning: false }
      // the hair keeps an advance that is exactly half a step from rounding down
      a = Math.round(metrics.measure(c, plain) / unit + 1e-6) * unit
      widths.set(c, a)
    }
    w += a
    if (i && style.kerning !== false) w += typesetKern(pieces[i - 1]!, c, style, metrics)
  }
  return w
}

// ── Heuristic fallback (deterministic, unit-testable) ───────────────

/** Unicode East Asian Width = Wide/Fullwidth ranges (covers all fullwidth scripts at once; don't patch per language). */
const WIDE_RANGES: ReadonlyArray<readonly [number, number]> = [
  [0x1100, 0x115f], // Hangul Jamo (initial consonants)
  [0x2e80, 0x303e], // CJK radicals / Kangxi radicals / CJK punctuation
  [0x3041, 0x33ff], // Kana / Bopomofo / compatibility Hangul Jamo / CJK compatibility
  [0x3400, 0x4dbf], // CJK Extension A
  [0x4e00, 0x9fff], // CJK basic
  [0xa000, 0xa4cf], // Yi
  [0xa960, 0xa97f], // Hangul Jamo Extended-A
  [0xac00, 0xd7a3], // Hangul syllables
  [0xf900, 0xfaff], // compatibility ideographs
  [0xfe30, 0xfe4f], // CJK compatibility forms
  [0xff00, 0xff60], // fullwidth ASCII
  [0xffe0, 0xffe6], // fullwidth symbols
  [0x1b000, 0x1b2ff], // Kana extensions
  [0x20000, 0x3fffd], // CJK Extension B+
]

/** Whether a code point is EAW fullwidth/wide (word breaking may break per cluster on these). */
export function isWideChar(code: number): boolean {
  for (const [lo, hi] of WIDE_RANGES) {
    if (code >= lo && code <= hi) return true
  }
  return false
}

/**
 * Estimate advance by character class (ratio relative to font size).
 * EAW fullwidth ≈ 1.0em, general Latin ≈ 0.5em, narrow chars smaller. Bold adds a bit.
 * These factors are only for the deterministic no-real-font fallback and don't aim
 * for pixel accuracy; real typesetting is handled by OpentypeMetrics.
 */
function charAdvanceEm(code: number): number {
  if (isWideChar(code)) return 1.0
  // emoji ranges (rough)
  if (code >= 0x1f000 || (code >= 0x2600 && code <= 0x27bf)) return 1.0
  // Geometric shapes (◆ ○ ▪ ► …) and the CJK reference mark ※: EAW "Ambiguous" —
  // this fallback runs when the resolved font lacks the glyph, and the browser then
  // substitutes a CJK font where these draw full-width. Over-estimating only widens
  // a gap; under-estimating makes bullet glyphs overlap the text they precede.
  if ((code >= 0x25a0 && code <= 0x25ff) || code === 0x203b) return 1.0
  // Enclosed alphanumerics (① … ⑸ … ⓩ): same ambiguous-width fallback story as above
  if (code >= 0x2460 && code <= 0x24ff) return 1.0
  // narrow characters
  if ("iIlj.,:;'!|".includes(String.fromCharCode(code))) return 0.28
  if (' ftr'.includes(String.fromCharCode(code))) return 0.32
  if ('mwMW'.includes(String.fromCharCode(code))) return 0.82
  // general Latin / digits
  return 0.52
}

/** Zero-width code points: non-spacing combining marks (Thai vowels/tones, diacritics) and format chars (ZWJ etc.). */
const ZERO_WIDTH_RE = /[\p{Mn}\p{Me}\p{Cf}]/u
/** Emoji composition parts: ZWJ (200d) / VS16 (fe0f) / regional indicators (flags) / skin-tone modifiers. */
// eslint-disable-next-line no-misleading-character-class -- individual composition code points are matched on purpose
const EMOJI_JOIN_RE = /[\u200d\ufe0f\u{1f1e6}-\u{1f1ff}\u{1f3fb}-\u{1f3ff}]/u

/**
 * Estimated width of one grapheme cluster: an emoji composition cluster draws as
 * one glyph at 1em; otherwise sum per code point, counting zero-width marks as 0
 * (spacing vowel marks Mc, e.g. Devanagari, have real width and use the default factor).
 */
function clusterAdvanceEm(g: string): number {
  if (g.length > 1 && EMOJI_JOIN_RE.test(g)) return 1.0
  let em = 0
  for (const ch of g) {
    em += ZERO_WIDTH_RE.test(ch) ? 0 : charAdvanceEm(ch.codePointAt(0) ?? 0)
  }
  return em
}

export class HeuristicMetrics implements FontMetricsProvider {
  metrics(style: RunStyle): FontMetrics {
    const s = style.fontSizePx
    // Typical sans-serif ratios: ascent≈0.8em, descent≈0.2em, lineHeight≈1.2em
    return {
      ascent: s * 0.8,
      descent: s * 0.2,
      lineHeight: s * 1.2,
    }
  }

  measure(text: string, style: RunStyle): number {
    let em = 0
    for (const g of graphemes(text)) {
      em += clusterAdvanceEm(g)
    }
    const boldFactor = style.bold ? 1.04 : 1
    return em * style.fontSizePx * boldFactor
  }
}

// ── Exact metrics via opentype.js ───────────────────────────────────

/** Minimal interface of opentype.Font (avoids a hard type dependency; the frontend injects the real instance). */
export interface OpentypeFontLike {
  unitsPerEm: number
  ascender: number
  descender: number
  /** hhea lineGap (external leading, font units); part of the single-spacing line height */
  lineGap?: number
  /** Unset = read from the parsed font's own OS/2 table */
  extent?: FaceExtent
  /** 'truetype' or 'cff', as opentype.js names them */
  outlinesFormat?: string
  /** The character in vertical text; null when the face has no such glyph */
  vertical?(char: string): VerticalForm | null
  /** options matches opentype.js Font.getAdvanceWidth (kerning defaults to true) */
  getAdvanceWidth(text: string, fontSize: number, options?: { kerning?: boolean }): number
  /** Optional: char → glyph index (0 = missing glyph). Used for the missing-glyph heuristic fallback. */
  charToGlyphIndex?(char: string): number
  /** The `kern` table as opentype.js reads it ("left,right" glyph indices → font units); empty without one */
  kerningPairs?: Record<string, number>
  /** What the `kern` table adds between two characters (font units); null without a table.
   *  Unset = read from `kerningPairs`. */
  kernValue?(left: string, right: string): number | null
  /** On a face whose letters are thickened for the style it was resolved for */
  boldStep?: BoldStep
  /** The space it has for Korean text (font units), see hangul-space.ts */
  hangulSpace?: number
}

/** Width of text in a face, `px` being what its own advances add up to: letters it has to make
 *  bold step differently. */
export function boldWidth(
  px: number,
  text: string,
  style: RunStyle,
  font: OpentypeFontLike | undefined,
): number {
  if (!font?.boldStep || !px) return px
  const unit = style.fontSizePx / font.unitsPerEm
  return font.boldStep(px / unit, graphemes(text).length) * unit
}

/** Says which form of a character is meant, and takes no room */
const VARIATION_RE = /[\ufe00-\ufe0f]/g

const kernReaders = new WeakMap<object, (left: string, right: string) => number | null>()

/** Reads a parsed font's own `kern` table; a font without one answers null for every pair. */
export function kernTableReader(
  font: OpentypeFontLike,
): (left: string, right: string) => number | null {
  let read = kernReaders.get(font)
  if (!read) {
    const pairs = font.kerningPairs
    const index = font.charToGlyphIndex?.bind(font)
    read =
      pairs && index && Object.keys(pairs).length
        ? (left, right) => pairs[`${index(left)},${index(right)}`] ?? 0
        : () => null
    kernReaders.set(font, read)
  }
  return read
}

/** What the OS/2 table of a face says about its lines (font units). */
export interface FaceExtent {
  /** What Windows lets the face reach above and below the baseline */
  ascent: number
  descent: number
  /** What is left of the line gap beyond that (the external leading of GDI) */
  gap: number
  /** sTypoAscender and sTypoDescender: the em box of an East Asian face */
  typoAscent: number
  typoDescent: number
}

const USE_TYPO_METRICS = 1 << 7

/** Reads the extent of a parsed face; undefined when its file does not say. */
export function faceExtent(
  font: Omit<OpentypeFontLike, 'getAdvanceWidth'>,
): FaceExtent | undefined {
  if (font.extent) return font.extent
  const { os2, fvar } =
    (font as { tables?: { os2?: Record<string, number | undefined>; fvar?: unknown } }).tables ?? {}
  const hhea = (font as { tables?: { hhea?: { lineGap?: number } } }).tables?.hhea
  if (!os2?.usWinAscent || os2.usWinDescent === undefined) return undefined
  const typoAscent = os2.sTypoAscender ?? 0
  const typoDescent = Math.abs(os2.sTypoDescender ?? 0)
  // A face can ask for its typographic extent instead. PowerPoint then counts the line gap in,
  // though not that of a variable face (measured with nine faces).
  const typo = !!((os2.fsSelection ?? 0) & USE_TYPO_METRICS) && typoAscent + typoDescent > 0
  const winHeight = os2.usWinAscent + Math.abs(os2.usWinDescent)
  const inWin = winHeight - (font.ascender + Math.abs(font.descender))
  return {
    ascent: typo ? typoAscent + (fvar ? 0 : (os2.sTypoLineGap ?? 0)) : os2.usWinAscent,
    descent: typo ? typoDescent : Math.abs(os2.usWinDescent),
    gap: typo ? 0 : Math.max((hhea?.lineGap ?? 0) - inWin, 0),
    typoAscent,
    typoDescent,
  }
}

/**
 * Exact metrics using fonts already loaded via opentype.js.
 * fontResolver: returns the font instance for family+bold+italic (undefined if not found → caller falls back).
 */
export class OpentypeMetrics implements FontMetricsProvider {
  constructor(
    private fontResolver: (style: RunStyle) => OpentypeFontLike | undefined,
    private fallback: FontMetricsProvider = new HeuristicMetrics(),
  ) {}

  metrics(style: RunStyle): FontMetrics {
    const font = this.fontResolver(style)
    if (!font) return this.fallback.metrics(style)
    const scale = style.fontSizePx / font.unitsPerEm
    const ascent = font.ascender * scale
    const descent = Math.abs(font.descender) * scale
    // Single spacing includes the hhea lineGap as EXTERNAL leading: CoreText — and with
    // it PowerPoint for Mac — paces Times New Roman/Arial at (asc+desc+gap) = 1.15em,
    // not the bare asc+desc 1.107/1.117em (dropping the gap made multi-line text creep
    // upward). The gap advances lines but stays outside the line box.
    const lineGap = (font.lineGap ?? 0) * scale
    const win = faceExtent(font)
    return {
      ascent,
      descent,
      lineHeight: ascent + descent,
      ...(lineGap > 0 ? { externalLeading: lineGap } : {}),
      ...(win
        ? {
            win: { ascent: win.ascent * scale, descent: win.descent * scale, gap: win.gap * scale },
          }
        : {}),
    }
  }

  /**
   * Measured on PowerPoint for Windows with ten TrueType faces, to 0.01em: the middle of the
   * column is the middle of the face's own Windows height, and the em box stands with its left
   * edge one typographic descent left of the baseline. PowerPoint for Windows lays the letters of
   * a face with CFF outlines down like Latin ones; they stand here, taking the same step.
   */
  upright(char: string, style: RunStyle): UprightLetter {
    const em = style.fontSizePx
    const wide = this.measure(char, style)
    const font = this.fontResolver(style)
    const face = font && faceExtent(font)
    if (!face?.typoAscent || font?.outlinesFormat === 'cff') return uprightByWidth(wide, em)
    const { typoAscent, typoDescent } = face
    const form = font!.vertical?.(char) ?? {
      advance: typoAscent + typoDescent,
      down: typoAscent,
      across: 0,
    }
    const scale = em / font!.unitsPerEm
    const baseline = (face.descent - face.ascent) / 2
    return {
      advance: form.advance * scale,
      down: form.down * scale,
      across: (baseline - typoDescent + form.across) * scale,
      ...(form.turned ? { turned: true } : {}),
    }
  }

  kernPair(left: string, right: string, style: RunStyle): number | null {
    const font = this.fontResolver(style)
    if (!font) return null
    const units = font.kernValue ? font.kernValue(left, right) : kernTableReader(font)(left, right)
    return units === null ? null : (units / font.unitsPerEm) * style.fontSizePx
  }

  covers(char: string, style: RunStyle): boolean {
    const font = this.fontResolver(style)
    return !font?.charToGlyphIndex || font.charToGlyphIndex(char) !== 0
  }

  thickens(style: RunStyle): boolean {
    return !!this.fontResolver(style)?.boldStep
  }

  hangulSpace(style: RunStyle): number | undefined {
    const font = this.fontResolver(style)
    if (font?.hangulSpace === undefined) return undefined
    return boldWidth((font.hangulSpace / font.unitsPerEm) * style.fontSizePx, ' ', style, font)
  }

  measure(text: string, style: RunStyle): number {
    const font = this.fontResolver(style)
    if (!font) return this.fallback.measure(text, style)
    text = text.replace(VARIATION_RE, '')
    try {
      // Missing-glyph guard: if any character has no glyph (e.g. CJK landing on a Latin
      // font) → fall back to heuristics for the whole run, so advance=0 doesn't make
      // line widths badly undersized.
      if (font.charToGlyphIndex) {
        for (const ch of text) {
          if (font.charToGlyphIndex(ch) === 0) return this.fallback.measure(text, style)
        }
      }
      const px = font.getAdvanceWidth(text, style.fontSizePx, { kerning: style.kerning !== false })
      return boldWidth(px, text, style, font)
    } catch {
      return this.fallback.measure(text, style)
    }
  }
}
