/**
 * 2.3 Text layout — replicates PPT text-box layout: wrapping / line spacing /
 * paragraph spacing / vertical alignment / autofit.
 *
 * Input: TextBody (pptx-engine parse result) + text box pixel size + font metrics.
 * Output: RenderTextLayout (glyph runs per line with exact px coordinates).
 *
 * Wrapping rules:
 *   - wrap=true: wrap to the available width; prefer breaking at whitespace, CJK may
 *     break per character, over-long words without whitespace hard-break.
 *   - wrap=false: no wrapping (overflow handled by clipping/autofit).
 *   - autofit=shrink: laid out at the ratio the file states; fitText works out a new one
 *     once the box is edited.
 *
 * Alignment (baked into glyph coordinates; the renderer computes nothing):
 *   - Paragraph align (l/ctr/r/just) → each line offsets horizontally within the
 *     available width; negative offsets allowed on overflow (wrap=none centered
 *     content overflows equally to both sides).
 *   - bodyPr anchor (t/ctr/b) → the overall vertical offset is added to each line's
 *     top/baselineY.
 */
import type { TextBody, Paragraph, TextRun } from '@genoffice/pptx-engine'
import type {
  GlyphRun,
  ParaFormat,
  RenderReflection,
  RenderShadow,
  RenderTextLayout,
  TextLine,
} from './render-tree'
import { isSpatial } from './scene3d'
import { textArt } from './text-art'
import { warpsAlongPath } from '@genoffice/pptx-engine/text-warp'
import bidiFactory from 'bidi-js'
import {
  graphemes,
  isWideChar,
  LAYOUT_UNIT_PT,
  typesetKern,
  typesetPieces,
  typesetWidth,
  type FontMetrics,
  type FontMetricsProvider,
  type RunStyle,
} from './metrics'
import { emuToPx, ptToPx, type Viewport } from './coords'
import type { MediaResolver } from './fill'
import { formatAutoNum } from './auto-num'
import { justifyLine } from './justify'
import { columnMetrics, columnRuns, uprightLetter } from './column-metrics'
import { cacheKeyFor, jpegSize } from './image-dpi'
import {
  BREAK_AFTER_DASH,
  faceSlot,
  LINE_END_MARKS,
  standsAlone,
  type EaLang,
  type LineEndMarks,
} from './line-rules'
import {
  equationFontFamily,
  layoutEquation,
  restyledEquationXml,
  type EquationBox,
} from './equation'

export { formatAutoNum }

const DEFAULT_FONT = 'Arial'
const DEFAULT_SIZE_PT = 18

/** <a:bodyPr> inset defaults (EMU): 0.1" left/right, 0.05" top/bottom. Mirrors the
 *  engine's DEFAULT_BODY_INSETS — importing it would drag the engine runtime into the
 *  renderer bundle, so a test asserts the two stay equal instead. */
export const DEFAULT_INSETS_EMU = { l: 91440, t: 45720, r: 91440, b: 45720 }

interface Token {
  text: string
  style: RunStyle
  color: string
  underline: boolean
  strike?: boolean
  /** Text highlight color (<a:rPr><a:highlight>, drawn as a background behind the run) */
  highlight?: string
  /** Raw super/subscript baseline % (for editor round-trips; blShift is the baked px) */
  blPct?: number
  /** Letter spacing (px/char, may be negative; <a:rPr spc>, counted in both width and rendering) */
  ls: number
  /** Stands alone: a line may end on either side of it. Between two tokens that do not, a line
   *  ends only after a dash (see line-rules.ts) */
  breakable: boolean
  /** Whether it is whitespace (trailing whitespace may be swallowed when wrapping) */
  isSpace: boolean
  /** Tab character: width comes from the paragraph's tab stops, not the font */
  isTab?: boolean
  /** Layout-computed width (px) overriding the font measurement (tab advance) */
  wOverride?: number
  /** Width of a space that stands between two Hangul syllables, in a face with one for that (px) */
  hangulSpacePx?: number
  /** Forced line break (<a:br/> soft-break sentinel "\n") */
  isBreak?: boolean
  /** Source model run index (index into Paragraph.runs) */
  srcRun: number
  /** The model run's raw font name (absent = no explicit font; style.fontFamily is a fallback) */
  srcFont?: string
  /** Logical token order before bidi visual reordering (used by editable DOM to restore source order). */
  logicalOrder?: number
  /** UAX#9 direction level (odd = RTL); unset for paragraphs without RTL text */
  level?: number
  /** Super/subscript baseline shift (px, positive = up; <a:rPr baseline> percentage × font size) */
  blShift?: number
  /** Text outline (<a:rPr><a:ln>, commonly used by WordArt) */
  outline?: { color: string; widthPx: number }
  /** Run outer shadow (px, offset resolved from dist/dir) */
  shadow?: NonNullable<GlyphRun['shadow']>
  /** WordArt gradient text fill (resolved stops + screen angle) */
  gradient?: NonNullable<GlyphRun['gradient']>
  /** Run glow (px radius) */
  glow?: { color: string; blurPx: number }
  /** The run's East Asian language: selects the kinsoku/hanging rules (none when absent) */
  eaLang?: EaLang
  /** Latin word that may split mid-word at a line end (<a:pPr latinLnBrk="1">, non-Korean run) */
  midBreak?: boolean
  innerShadow?: RenderShadow
  /** Run reflection (faded mirror below the baseline) */
  reflection?: RenderReflection
  /** Run hyperlink (TextRun.hyperlink encoding) */
  link?: string
  /** The run is an equation typeset to this box; it never splits */
  eq?: EquationBox
  eqXml?: string
}

/** Alpha of a #RRGGBB(AA) color as 0..1 (1 when opaque or unset). */
function hexAlpha(hex: string | undefined): number {
  return hex && hex.length === 9 ? parseInt(hex.slice(7), 16) / 255 : 1
}

/** Multiply a #RRGGBB(AA) color's alpha by factor → #RRGGBBAA. */
function scaleHexAlpha(hex: string, factor: number): string {
  if (factor >= 1) return hex
  const a = Math.round(hexAlpha(hex) * factor * 255)
  return hex.slice(0, 7) + Math.max(0, Math.min(255, a)).toString(16).padStart(2, '0').toUpperCase()
}

/** Whether a run has an effect that is cast from the form of its letters. */
const needsOutlines = ({ glow, reflection, innerShadow, shadow }: GlyphRun): boolean =>
  !!glow ||
  !!reflection ||
  !!innerShadow ||
  !!(shadow?.skewXDeg || shadow?.skewYDeg) ||
  (shadow?.scaleX ?? 1) !== 1 ||
  (shadow?.scaleY ?? 1) !== 1

/** Where a shadow falls (px). */
function shadowOffset(
  { dist, dirDeg }: { dist: number; dirDeg: number },
  scale: number,
): { offsetX: number; offsetY: number } {
  const [far, dir] = [emuToPx(dist, scale), (dirDeg * Math.PI) / 180]
  return { offsetX: far * Math.cos(dir), offsetY: far * Math.sin(dir) }
}

// Super/subscript glyphs draw at 2/3 of the run size whatever the offset is (probe: 18pt
// at baseline 13.3 / 30 / -25 / 100 % all measure 12pt in the PDF export)
export const SCRIPT_SIZE_RATIO = 2 / 3

/**
 * PowerPoint renders autofit text at round(size × fontScale) whole points — glyphs
 * and the 1.2em line pitch both quantize (probe-measured: 20pt at 46/44/42.5% all
 * draw 9pt, 47.5/48% draw 10pt, 28pt×46%=12.88 draws 13pt, 20pt×52%=10.4 draws 10pt).
 * Explicit fractional sizes without autofit (10.5pt) are untouched. Its size box names
 * the size drawn too.
 */
export const shrunkPt = (sizePt: number, fontScale = 1): number =>
  fontScale !== 1 ? Math.max(1, Math.round(sizePt * fontScale)) : sizePt

function runStyle(run: TextRun, scale: number, fontScale: number): RunStyle {
  const sizePt = (run.fontSize ?? DEFAULT_SIZE_PT) * (run.baseline ? SCRIPT_SIZE_RATIO : 1)
  const effPt = shrunkPt(sizePt, fontScale)
  // PowerPoint kerns only at effective size ≥ the rPr kern threshold (absent = 12 pt
  // default, 0 = never; probe-measured). The autofit fontScale counts toward the size.
  const kernMinPt = run.kern ?? 12
  return {
    fontFamily: run.fontFamily || DEFAULT_FONT,
    ...(run.fontScriptHint != null ? { substScript: run.fontScriptHint } : {}),
    ...(run.eaLang && run.eaLang !== 'none' ? { eaLang: run.eaLang } : {}),
    ...(run.text && !hasWideChar(run.text) ? { latinOnly: true } : {}),
    // travels with the run so every token it splits into keeps the mark
    ...(run.redact ? { redact: run.redact } : {}),
    fontSizePx: ptToPx(effPt, scale),
    unitPx: ptToPx(LAYOUT_UNIT_PT, scale),
    bold: !!run.bold,
    italic: !!run.italic,
    kerning: kernMinPt > 0 && effPt >= kernMinPt,
  }
}

// Weight baked into the family name: a heavy family (HG "...UB" gothics, "Futura Black")
// drawn with a substitute must still read bold; a light family with b=1 renders in
// PowerPoint as a synthetic-bold light face — about regular weight, never a true bold.
const HEAVY_FAMILY_RE = /\s(?:black|heavy|(?:extra|ultra)[- ]?bold)$/i
const HG_HEAVY_RE = /^HG.*(?:UB|EB)$/
const LIGHT_FAMILY_RE = /\s(?:thin|hairline|(?:extra|ultra|semi)?[- ]?light)$/i

/**
 * PowerPoint for Mac never kerns text drawn with a substituted font: an overlapped pair of
 * identical runs (kern default vs kern=0) diverges when the font is installed but
 * coincides pixel-exactly when it's missing (probe-measured); PowerPoint for Windows does
 * (replacesLikeWindows). Neither kerns a face without a `kern` table. Such a token measures and
 * draws unkerned, keeping the two sides consistent either way.
 */
function substituteStyle(tok: Token, metrics: FontMetricsProvider): Token {
  const st = tok.style
  let next: RunStyle | undefined
  if (st.bold && LIGHT_FAMILY_RE.test(st.fontFamily) && !metrics.thickens?.(st))
    next = { ...st, bold: false }
  const substituted = !metrics.replacesLikeWindows && metrics.substituted?.(st)
  if (st.kerning !== false && (substituted || metrics.kernPair?.('A', 'V', st) === null))
    next = { ...(next ?? st), kerning: false }
  if (substituted) {
    if (!st.bold && (HEAVY_FAMILY_RE.test(st.fontFamily) || HG_HEAVY_RE.test(st.fontFamily)))
      next = { ...(next ?? st), bold: true }
  }
  return next ? { ...tok, style: next } : tok
}

/** Token width = font advance width + letter spacing × char count (matches canvas letterSpacing: appended after each char) */
function tokenWidth(tok: Token, metrics: FontMetricsProvider): number {
  if (tok.wOverride != null) return tok.wOverride
  if (tok.hangulSpacePx != null) return tok.hangulSpacePx + tok.ls
  const w = typesetWidth(tok.text, tok.style, metrics)
  return tok.ls ? w + tok.ls * [...tok.text].length : w
}

const HANGUL_ENDS_RE = /[\uac00-\ud7a3]$/
const HANGUL_STARTS_RE = /^[\uac00-\ud7a3]/

const sameLetters = (a: RunStyle, b: RunStyle): boolean =>
  a.fontFamily === b.fontFamily &&
  a.fontSizePx === b.fontSizePx &&
  a.bold === b.bold &&
  a.italic === b.italic &&
  !a.standIn &&
  !b.standIn

/** Gives the spaces between Hangul words the width their face has for them (hangul-space.ts). */
function setHangulSpaces(tokens: Token[], metrics: FontMetricsProvider): Token[] {
  if (!metrics.hangulSpace) return tokens
  return tokens.map((tok, i) => {
    const before = tokens[i - 1]
    const after = tokens[i + 1]
    if (!before || !after || !tok.isSpace || tok.text !== ' ') return tok
    if (!HANGUL_ENDS_RE.test(before.text) || !HANGUL_STARTS_RE.test(after.text)) return tok
    if (!sameLetters(before.style, tok.style) || !sameLetters(after.style, tok.style)) return tok
    const own = metrics.hangulSpace!(tok.style)
    if (own === undefined) return tok
    const unit = tok.style.unitPx
    return { ...tok, hangulSpacePx: unit ? Math.round(own / unit + 1e-6) * unit : own }
  })
}

/** Whether the letters of the token are to be spread to the width they are given here (GlyphRun
 *  setWidthPx). Letters that join are drawn whole. */
const setsItsOwnWidth = (tok: Token, metrics: FontMetricsProvider): boolean =>
  !tok.isTab &&
  tok.wOverride == null &&
  !!metrics.thickens?.(tok.style) &&
  typesetPieces(tok.text) !== null

/** Whether a renderer that kerns by itself would set the token narrower than it was measured. */
const drawsUnkerned = (tok: Token): boolean =>
  tok.style.kerning === false && /[\u0021-\u10ff][\u0020-\u10ff]/.test(tok.text)

type KernCache = Map<string, number>

/**
 * Kerning across a token boundary (word|space, space|word, word|punctuation). PowerPoint
 * kerns the whole line — the glyph positions in its PDF export kern every pair that
 * touches a space — while tokens measure in isolation; Constantia's space pairs alone
 * shorten a 22pt line by about 1%, enough to pull one more word up.
 */
function pairKern(prev: Token, tok: Token, metrics: FontMetricsProvider, cache: KernCache): number {
  if (prev.isTab || tok.isTab || prev.isBreak || tok.isBreak || prev.ls || tok.ls) return 0
  if (prev.wOverride != null || tok.wOverride != null) return 0
  const a = prev.style
  const b = tok.style
  if (a.kerning === false || b.kerning === false) return 0
  if (a.fontFamily !== b.fontFamily || a.fontSizePx !== b.fontSizePx) return 0
  if (a.standIn !== b.standIn) return 0
  if (a.bold !== b.bold || a.italic !== b.italic) return 0
  const last = [...prev.text].pop()
  const first = [...tok.text][0]
  if (!last || !first || hasWideChar(last) || hasWideChar(first)) return 0
  const key = `${last}${first}|${a.fontFamily}|${a.fontSizePx}|${a.bold ? 1 : 0}${a.italic ? 1 : 0}`
  let k = cache.get(key)
  if (k === undefined) cache.set(key, (k = typesetKern(last, first, a, metrics)))
  return k
}

/**
 * rPr cap="all"/"small" display transform. Length-preserving: code points whose uppercase
 * expands (ß→SS) stay as-is so click-to-caret offsets keep mapping 1:1 to source text.
 */
function applyCap(text: string, cap: string | undefined): string {
  if (cap !== 'all' && cap !== 'small') return text
  let out = ''
  for (const ch of text) {
    const u = ch.toUpperCase()
    out += [...u].length === 1 ? u : ch
  }
  return out
}

/**
 * Adobe Symbol encoding → Unicode (the differing positions; digits/punctuation are identity).
 * Symbol-font runs store legacy byte codes ('m' = μ): PowerPoint draws them through the
 * font's symbol cmap, but macOS's Symbol.ttf (and every fallback) is Unicode-encoded, so both
 * measuring and drawing need the real code points. Exotic bracket-piece glyphs stay unmapped.
 */
const SYMBOL_TO_UNICODE: Record<number, number> = {
  0x22: 0x2200,
  0x24: 0x2203,
  0x27: 0x220b,
  0x2a: 0x2217,
  0x2d: 0x2212,
  0x40: 0x2245,
  0x41: 0x0391,
  0x42: 0x0392,
  0x43: 0x03a7,
  0x44: 0x0394,
  0x45: 0x0395,
  0x46: 0x03a6,
  0x47: 0x0393,
  0x48: 0x0397,
  0x49: 0x0399,
  0x4a: 0x03d1,
  0x4b: 0x039a,
  0x4c: 0x039b,
  0x4d: 0x039c,
  0x4e: 0x039d,
  0x4f: 0x039f,
  0x50: 0x03a0,
  0x51: 0x0398,
  0x52: 0x03a1,
  0x53: 0x03a3,
  0x54: 0x03a4,
  0x55: 0x03a5,
  0x56: 0x03c2,
  0x57: 0x03a9,
  0x58: 0x039e,
  0x59: 0x03a8,
  0x5a: 0x0396,
  0x5c: 0x2234,
  0x5e: 0x22a5,
  0x60: 0x203e,
  0x61: 0x03b1,
  0x62: 0x03b2,
  0x63: 0x03c7,
  0x64: 0x03b4,
  0x65: 0x03b5,
  0x66: 0x03c6,
  0x67: 0x03b3,
  0x68: 0x03b7,
  0x69: 0x03b9,
  0x6a: 0x03d5,
  0x6b: 0x03ba,
  0x6c: 0x03bb,
  0x6d: 0x03bc,
  0x6e: 0x03bd,
  0x6f: 0x03bf,
  0x70: 0x03c0,
  0x71: 0x03b8,
  0x72: 0x03c1,
  0x73: 0x03c3,
  0x74: 0x03c4,
  0x75: 0x03c5,
  0x76: 0x03d6,
  0x77: 0x03c9,
  0x78: 0x03be,
  0x79: 0x03c8,
  0x7a: 0x03b6,
  0x7e: 0x223c,
  0xa1: 0x03d2,
  0xa2: 0x2032,
  0xa3: 0x2264,
  0xa4: 0x2044,
  0xa5: 0x221e,
  0xa6: 0x0192,
  0xa7: 0x2663,
  0xa8: 0x2666,
  0xa9: 0x2665,
  0xaa: 0x2660,
  0xab: 0x2194,
  0xac: 0x2190,
  0xad: 0x2191,
  0xae: 0x2192,
  0xaf: 0x2193,
  0xb0: 0x00b0,
  0xb1: 0x00b1,
  0xb2: 0x2033,
  0xb3: 0x2265,
  0xb4: 0x00d7,
  0xb5: 0x221d,
  0xb6: 0x2202,
  0xb7: 0x2022,
  0xb8: 0x00f7,
  0xb9: 0x2260,
  0xba: 0x2261,
  0xbb: 0x2248,
  0xbc: 0x2026,
  0xbf: 0x21b5,
  0xc0: 0x2135,
  0xc1: 0x2111,
  0xc2: 0x211c,
  0xc3: 0x2118,
  0xc4: 0x2297,
  0xc5: 0x2295,
  0xc6: 0x2205,
  0xc7: 0x2229,
  0xc8: 0x222a,
  0xc9: 0x2283,
  0xca: 0x2287,
  0xcb: 0x2284,
  0xcc: 0x2282,
  0xcd: 0x2286,
  0xce: 0x2208,
  0xcf: 0x2209,
  0xd0: 0x2220,
  0xd1: 0x2207,
  0xd2: 0x00ae,
  0xd3: 0x00a9,
  0xd4: 0x2122,
  0xd5: 0x220f,
  0xd6: 0x221a,
  0xd7: 0x22c5,
  0xd8: 0x00ac,
  0xd9: 0x2227,
  0xda: 0x2228,
  0xdb: 0x21d4,
  0xdc: 0x21d0,
  0xdd: 0x21d1,
  0xde: 0x21d2,
  0xdf: 0x21d3,
  0xe0: 0x25ca,
  0xe1: 0x2329,
  0xe5: 0x2211,
  0xf1: 0x232a,
  0xf2: 0x222b,
}
const SYMBOL_FONT_RE = /^symbol$/i
/** Translate a Symbol-encoded run to Unicode (accepts both raw bytes and F0xx PUA storage). */
function symbolRunText(text: string): string {
  let out = ''
  for (const ch of text) {
    let cp = ch.codePointAt(0) ?? 0
    if (cp >= 0xf000 && cp <= 0xf0ff) cp -= 0xf000
    // Unmapped positions: ASCII identity slots (digits/punctuation) use the stripped code
    // even when stored as PUA; high unmapped slots (bracket pieces) keep the original char
    // (stripping would fabricate Latin-1 letters like U+00E6).
    const fallback = cp >= 0x20 && cp <= 0x7f ? cp : (ch.codePointAt(0) ?? 0)
    out += String.fromCodePoint(SYMBOL_TO_UNICODE[cp] ?? fallback)
  }
  return out
}

/** Splits a paragraph's runs into a breakable token stream (whitespace / single CJK chars / Latin words). */
function hasWideChar(text: string): boolean {
  for (const ch of text) if (isWideChar(ch.codePointAt(0) ?? 0)) return true
  return false
}

const HALFWIDTH_KANA_RE = /[\uff61-\uff9f]/

/** The paragraph's own format in file units, for dialogs that open with the current values. */
function paraFormatOf(p: Paragraph): ParaFormat {
  const runs = p.runs.filter((r) => r.text && r.text !== '\n')
  const caps = new Set(runs.map((r) => (r.cap === 'small' || r.cap === 'all' ? r.cap : 'none')))
  const spacings = new Set(runs.map((r) => r.letterSpacing ?? r.letterSpacingInherited ?? 0))
  const kerns = new Set(runs.map((r) => r.kern))
  return {
    align: p.align === 'justify' && p.justifyKind === 'dist' ? 'dist' : (p.align ?? 'left'),
    bullet: !!p.bullet && p.bullet.type !== 'none',
    marLEmu: p.marL ?? 0,
    indentEmu: p.indent ?? 0,
    spaceBeforePt: p.spaceBeforePct ? null : (p.spaceBefore ?? 0),
    spaceAfterPt: p.spaceAfterPct ? null : (p.spaceAfter ?? 0),
    ...(p.lineExact != null
      ? { lineExactPt: p.lineExact }
      : { lineSpacingPct: p.lineHeight ?? 100 }),
    cap: caps.size > 1 ? 'mixed' : ([...caps][0] ?? 'none'),
    letterSpacingPt: spacings.size > 1 ? null : ([...spacings][0] ?? 0),
    ...(kerns.size > 1 ? { kernPt: null } : [...kerns][0] != null ? { kernPt: [...kerns][0] } : {}),
    eaLnBrk: p.eaLnBrk ?? true,
    latinLnBrk: p.latinLnBrk ?? false,
    hangingPunct: p.hangingPunct ?? true,
  }
}

/** PowerPoint small caps: lowercase letters set as capitals at 80% of the run size (probe: Calibri/Arial, 16/40pt). */
export const SMALL_CAP_SCALE = 0.8

/**
 * What a paragraph's laid-out runs take straight from their model run: decoration styles, and the
 * text the file holds where another is drawn (capitals, plain spaces for no-break ones, Greek for
 * the letters of the Symbol font). Each of these is length-preserving, so the source is read off by
 * walking the model text alongside the drawn text; whitespace the wrap swallowed is stepped over,
 * and a run that does not line up keeps its drawn text.
 */
function attachRunSource(p: Paragraph, lines: TextLine[], scale: number): void {
  const cursors = new Map<number, number>()
  const sources = new Map<number, string[]>()
  for (const line of lines) {
    const logical = [...line.runs, ...(line.trailingRuns ?? [])].sort(
      (a, b) =>
        (a.logicalOrder ?? Number.MAX_SAFE_INTEGER) - (b.logicalOrder ?? Number.MAX_SAFE_INTEGER),
    )
    for (const g of logical) {
      if (g.isBullet || g.srcRunIdx == null) continue
      const run = p.runs[g.srcRunIdx]
      if (!run) continue
      if (!!run.bold !== g.bold) g.srcBold = !!run.bold
      const sizePt = run.fontSize ?? DEFAULT_SIZE_PT
      if (g.fontSizePx !== ptToPx(sizePt, scale)) g.sizePt = sizePt
      if (run.underline && run.underlineStyle && run.underlineStyle !== 'sng')
        g.underlineStyle = run.underlineStyle
      if (run.underline && run.underlineColor) g.underlineColor = run.underlineColor
      if (run.strike && run.strikeStyle === 'dblStrike') g.strikeDouble = true
      const spc = run.letterSpacing ?? run.letterSpacingInherited
      if (spc) g.letterSpacingPt = spc
      if (run.kern != null) g.kernPt = run.kern
      if (run.eaFont && !run.eaFont.startsWith('+')) g.eaFont = run.eaFont
      if (run.latinFamily && (g.srcFontFamily ?? g.fontFamily) !== run.latinFamily)
        g.latinFont = run.latinFamily
      if (run.lang) g.lang = run.lang
      if (run.noProof) g.noProof = true
      if (run.field) g.field = run.field
      if (run.field && run.fieldId) g.fieldId = run.fieldId
      const cased = run.cap === 'small' || run.cap === 'all' ? run.cap : undefined
      const symbol = SYMBOL_FONT_RE.test(run.fontFamily ?? '')
      if (!cased && !symbol && !run.text.includes('\u00a0')) continue
      const drawn = (c: string): string =>
        symbol ? symbolRunText(c) : c === '\u00a0' ? ' ' : applyCap(c, run.cap)
      let src = sources.get(g.srcRunIdx)
      if (!src) sources.set(g.srcRunIdx, (src = [...run.text]))
      let at = cursors.get(g.srcRunIdx) ?? 0
      let out = ''
      let ok = at >= 0
      for (const ch of g.text) {
        if (!ok) break
        const same = (c: string | undefined) => c !== undefined && drawn(c) === ch
        while (at < src.length && !same(src[at]) && /\s/.test(src[at]!)) at++
        if (same(src[at])) out += src[at++]
        else ok = false
      }
      cursors.set(g.srcRunIdx, ok ? at : -1)
      if (!ok) continue
      if (out !== g.text) g.srcText = out
      if (!cased) continue
      g.cap = cased
      const first = [...out][0]
      if (run.cap === 'small' && first !== undefined && first !== applyCap(first, 'small'))
        g.capLower = true
    }
  }
}
function expandSmallCaps(runs: Paragraph['runs']): Array<{ run: TextRun; srcRun: number }> {
  const out: Array<{ run: TextRun; srcRun: number }> = []
  runs.forEach((run, srcRun) => {
    if (run.cap !== 'small' || run.fontSize == null || !run.text) {
      out.push({ run, srcRun })
      return
    }
    let seg = ''
    let segLower: boolean | undefined
    const flush = () => {
      if (!seg) return
      out.push({
        run: segLower
          ? { ...run, text: seg, fontSize: run.fontSize! * SMALL_CAP_SCALE }
          : { ...run, text: seg },
        srcRun,
      })
      seg = ''
    }
    for (const ch of run.text) {
      const lower = ch !== ch.toUpperCase() && [...ch.toUpperCase()].length === 1
      if (segLower !== undefined && lower !== segLower) flush()
      segLower = lower
      seg += ch
    }
    flush()
  })
  return out
}

function tokenizeParagraph(
  p: Paragraph,
  scale: number,
  fontScale: number,
  /** typesets equations; without it they flow as their one-line reading */
  metrics?: FontMetricsProvider,
  /** the width a display equation breaks into lines at; absent = it never breaks */
  breakWidthPx?: number,
): Token[] {
  const tokens: Token[] = []
  expandSmallCaps(p.runs).forEach(({ run, srcRun }) => {
    const style = runStyle(run, scale, fontScale)
    const eaLang = run.eaLang === 'none' ? undefined : run.eaLang
    // A run has two faces and PowerPoint picks one for every character (faceSlot). `style` is
    // the face the text as a whole resolved to: a:ea when it holds East Asian characters.
    // The Latin characters of such a run draw with its a:latin face: the script hint stays
    // with the CJK glyphs, Latin substitutes as western.
    // Also when both slots name the same missing CJK face: PowerPoint still sets the Latin
    // characters in the Latin default (probe: "Noto Sans KR" Hangul lines' digits are Calibri).
    // Latin-only runs stay whole: their hint is the declared @charset, which does steer them.
    // Halfwidth kana are ea-bucket text for the parser without being EAW-wide.
    // PowerPoint for Windows does so whether or not anything says what script the text is.
    let latinStyle = style
    const eaText = hasWideChar(run.text) || HALFWIDTH_KANA_RE.test(run.text)
    const twoFaces = run.fontScriptHint != null || metrics?.replacesLikeWindows
    if (run.latinFamily || (eaText && twoFaces)) {
      latinStyle = { ...style, fontFamily: run.latinFamily ?? style.fontFamily, latinOnly: true }
      delete latinStyle.substScript
      if (run.latinScriptHint) latinStyle.substScript = run.latinScriptHint
    }
    // Signs of a symbol font among other text
    const symStyle = run.symFamily ? { ...style, fontFamily: run.symFamily } : undefined
    // The symbols of a Latin run that belong to its a:ea face
    let eaStyle = style
    if (run.eaFamily) {
      eaStyle = { ...style, fontFamily: run.eaFamily, ...(eaLang ? { substScript: eaLang } : {}) }
      delete eaStyle.latinOnly
    }
    // One style object for every font that stands in for a face
    const standIns = new Map<RunStyle, Map<string, RunStyle>>()
    const styleOf = (ch: string): RunStyle => {
      const slot = faceSlot(ch, eaLang)
      const own = slot === 'own' ? style : slot === 'ea' ? eaStyle : latinStyle
      if (symStyle && ch >= '\uf000' && ch <= '\uf0ff') return symStyle
      if (ch.length === 1 && ch < '\u00a1') return own
      const standIn = metrics?.standIn?.(ch, own)
      if (standIn) {
        let made = standIns.get(own)
        if (!made) standIns.set(own, (made = new Map()))
        let st = made.get(standIn)
        if (!st) made.set(standIn, (st = { ...own, standIn }))
        return st
      }
      // no such font here: a symbol the Latin face lacks comes from the other one
      return slot === 'latin' &&
        latinStyle !== eaStyle &&
        (ch.codePointAt(0) ?? 0) >= 0x2000 &&
        metrics?.covers?.(ch, latinStyle) === false &&
        metrics.covers(ch, eaStyle)
        ? eaStyle
        : own
    }
    const color = run.color ?? '#000000'
    const underline = !!run.underline
    const spcPt = run.letterSpacing ?? run.letterSpacingInherited
    // the shrink to fit leaves the spacing as it is (probe: 20pt at 92.5% with spc -50 / 100)
    const ls = spcPt ? ptToPx(spcPt, scale) : 0
    // Super/subscript: baseline% of the run's full size (30 = raised 30%, negative = subscript
    // lowered); the glyphs themselves draw at 2/3 (runStyle), so scale the shift back up
    const blShift = run.baseline ? style.fontSizePx * 1.5 * (run.baseline / 100) : 0
    const base = {
      style,
      color,
      underline,
      ls,
      srcRun,
      ...(eaLang ? { eaLang } : {}),
      ...(run.fontFamily ? { srcFont: run.fontFamily } : {}),
      ...(run.hyperlink ? { link: run.hyperlink } : {}),
      ...(run.strike ? { strike: true } : {}),
      ...(run.highlight ? { highlight: run.highlight } : {}),
      ...(run.baseline ? { blPct: run.baseline } : {}),
      ...(blShift ? { blShift } : {}),
      ...(run.outline
        ? {
            outline: {
              color: run.outline.color,
              widthPx: emuToPx(run.outline.widthEmu, scale) * fontScale,
            },
          }
        : {}),
      ...gradientOf(run),
      ...(run.glow
        ? {
            glow: {
              color: run.glow.color,
              blurPx: emuToPx(run.glow.radius, scale) * fontScale,
            },
          }
        : {}),
      ...(run.reflection
        ? {
            reflection: {
              blurPx: emuToPx(run.reflection.blurRad, scale) * fontScale,
              startAlpha: run.reflection.startA,
              endPos: run.reflection.endPos,
              distPx: emuToPx(run.reflection.dist, scale) * fontScale,
            },
          }
        : {}),
      ...(run.shadow?.inner
        ? {
            innerShadow: {
              color: run.shadow.color,
              blurPx: emuToPx(run.shadow.blurRad, scale) * fontScale,
              ...shadowOffset(run.shadow, scale * fontScale),
              inner: true as const,
            },
          }
        : {}),
      // drawn as text an inner shadow is left out: none is closer to it than an outer one
      ...(run.shadow && !run.shadow.inner
        ? {
            shadow: {
              // A translucent fill dims its own shadow (PowerPoint-observed): scale the
              // shadow alpha by the text fill alpha
              color: scaleHexAlpha(run.shadow.color, hexAlpha(run.color)),
              blurPx: emuToPx(run.shadow.blurRad, scale) * fontScale,
              ...shadowOffset(run.shadow, scale * fontScale),
              ...(run.shadow.sx != null ? { scaleX: run.shadow.sx } : {}),
              ...(run.shadow.sy != null ? { scaleY: run.shadow.sy } : {}),
              ...(run.shadow.kxDeg ? { skewXDeg: run.shadow.kxDeg } : {}),
              ...(run.shadow.kyDeg ? { skewYDeg: run.shadow.kyDeg } : {}),
              ...(run.shadow.algn ? { algn: run.shadow.algn } : {}),
            },
          }
        : {}),
    }
    // a run recoloured or resized since it was read is drawn the way it will be saved
    const eqXml =
      run.rawXml &&
      restyledEquationXml(run.rawXml, {
        ...(run.color && !run.colorInherited && !run.colorFollowsTheme
          ? { color: run.color.replace(/^#/, '').slice(0, 6) }
          : {}),
        ...(run.fontSize != null ? { sz: Math.round(run.fontSize * 100) } : {}),
        ...(run.fontSizeImplicit ? { sizeImplicit: true } : {}),
      })
    const eq =
      eqXml && metrics
        ? layoutEquation(
            eqXml,
            equationFontFamily(run.fontFamily),
            style.fontSizePx,
            color,
            metrics,
            breakWidthPx,
          )
        : null
    if (eq) {
      tokens.push({
        style,
        color,
        underline: false,
        ls: 0,
        srcRun,
        ...(run.fontFamily ? { srcFont: run.fontFamily } : {}),
        ...(run.highlight ? { highlight: run.highlight } : {}),
        text: run.text,
        breakable: true,
        isSpace: false,
        wOverride: eq.widthPx,
        eq,
        eqXml: run.rawXml,
      })
      return
    }
    // Text marked Korean moves down by the word, whatever the word is made of
    const byWord = eaLang === 'ko' && !p.latinLnBrk
    let buf = ''
    let bufStyle = style
    const flushWord = () => {
      if (!buf) return
      const wordBase = bufStyle === style ? base : { ...base, style: bufStyle }
      if (WORD_SEG && SEA_RE.test(buf)) {
        // Southeast Asian scripts without spaces: ICU dictionary segmentation; word gaps are break opportunities
        for (const s of WORD_SEG.segment(buf)) {
          tokens.push({ ...wordBase, text: s.segment, breakable: true, isSpace: false })
        }
      } else {
        tokens.push({
          ...wordBase,
          text: buf,
          breakable: false,
          isSpace: false,
          // latinLnBrk="1" lets Latin words split mid-word, except in Korean-tagged runs
          // (there it splits Hangul words instead): "Internationalization characteris|tically"
          ...(p.latinLnBrk && eaLang !== 'ko' ? { midBreak: true } : {}),
        })
      }
      buf = ''
    }
    // Symbol-encoded runs become Unicode before cap/segmentation (cap would uppercase μ→Μ)
    const runText = SYMBOL_FONT_RE.test(style.fontFamily)
      ? symbolRunText(run.text)
      : applyCap(run.text, run.cap)
    // Per grapheme cluster: combining marks / ZWJ emoji always share a token with their base char, never split by wrapping
    for (const ch of graphemes(runText)) {
      const cp = ch.codePointAt(0) ?? 0
      if (ch === '\n' || ch === '\v') {
        flushWord()
        tokens.push({ ...base, text: '\n', breakable: true, isSpace: false, isBreak: true })
      } else if (ch === ' ' || ch === '　') {
        // U+3000 ideographic space wraps like whitespace (PowerPoint swallows it at line ends)
        // U+0020 sets in the a:latin face even between CJK glyphs. Where both slots name one face
        // and it is missing, PowerPoint for Mac keeps the space with the CJK substitute, and
        // PowerPoint for Windows replaces it like a Latin letter
        flushWord()
        const ofLatin =
          ch === ' ' && (metrics?.replacesLikeWindows || latinStyle.fontFamily !== style.fontFamily)
        tokens.push({
          ...(ofLatin ? { ...base, style: latinStyle } : base),
          text: ch,
          breakable: true,
          isSpace: true,
        })
      } else if (ch === '\t') {
        flushWord()
        tokens.push({ ...base, text: ch, breakable: true, isSpace: true, isTab: true })
      } else {
        // NBSP: glues neighbors into one word but draws/measures at plain-space
        // width (fonts like Carlito have no U+00A0 glyph → the missing-glyph
        // fallback would badly over-measure it)
        const text = ch === '\u00a0' ? ' ' : ch
        const st = styleOf(ch)
        if (!byWord && standsAlone(cp)) {
          flushWord()
          tokens.push({ ...base, style: st, text, breakable: true, isSpace: false })
          continue
        }
        if (st !== bufStyle) flushWord()
        bufStyle = st
        buf += text
        // PowerPoint wraps "Cloud–Edge" as "Cloud–" + "Edge", never mid-word
        if (BREAK_AFTER_DASH.has(cp)) flushWord()
      }
    }
    flushWord()
  })
  return tokens
}

/**
 * buAutoNum sequencing (PowerPoint): consecutive numbered paragraphs at one level continue;
 * a deeper sublist neither resets nor advances the outer count, a paragraph at an outer
 * level resets the levels below it, and a text paragraph without numbering restarts its
 * level, as does a change of scheme or a startAt (1 when absent) that differs from the running
 * sequence's — PowerPoint numbers "startAt=7" then a plain buAutoNum as 7., 1. Empty paragraphs
 * show no number and change nothing.
 */
class AutoNumCounter {
  private counts: number[] = []
  private schemes: string[] = []
  private starts: number[] = []

  /** Number of a numbered text paragraph; undefined for anything else (state still advances). */
  next(p: Paragraph, hasText: boolean): number | undefined {
    if (!hasText) return undefined
    const lvl = Number.isFinite(p.level) ? Math.max(0, Math.min(8, Math.trunc(p.level!))) : 0
    const b = p.bullet
    const from = b?.type === 'number' ? lvl + 1 : lvl
    for (let l = from; l < this.counts.length; l++) this.counts[l] = 0
    if (b?.type !== 'number') return undefined
    const scheme = b.numType ?? 'arabicPeriod'
    const start = Math.max(1, b.startAt ?? 1) || 1
    const running = this.counts[lvl] && this.schemes[lvl] === scheme && start === this.starts[lvl]
    const n = running ? this.counts[lvl]! + 1 : start
    if (!running) this.starts[lvl] = start
    this.counts[lvl] = n
    this.schemes[lvl] = scheme
    return n
  }
}

/** Bullet glyph style: buSzPts is absolute (autofit-scaled like text), buSzPct scales the first run. */
function bulletRunStyle(
  base: RunStyle,
  b: Paragraph['bullet'],
  scale: number,
  fontScale: number,
): RunStyle {
  if (b?.sizePt != null) {
    const pt = fontScale !== 1 ? Math.max(1, Math.round(b.sizePt * fontScale)) : b.sizePt
    return { ...base, fontSizePx: ptToPx(pt, scale) }
  }
  if (b?.sizePct != null) return { ...base, fontSizePx: base.fontSizePx * (b.sizePct / 100) }
  return base
}

/**
 * The text of a paragraph's bullet and the style it is drawn in (measured on PowerPoint for
 * Windows). A character takes the font the file names for it; without one, or where that font
 * lacks it, the face the text would set it in. A number is text: it always takes the Latin face.
 */
function bulletGlyph(
  p: Paragraph,
  num: number | undefined,
  scale: number,
  fontScale: number,
  metrics: FontMetricsProvider,
): { text: string; style: RunStyle } {
  const run = p.runs[0]!
  const b = p.bullet
  const base = bulletRunStyle(runStyle(run, scale, fontScale), b, scale, fontScale)
  const chars = b?.type === 'char'
  const symbols = chars ? symbolBulletText(b.font, b.char ?? '') : undefined
  if (symbols) return { text: symbols, style: { ...base, fontFamily: b!.font! } }
  const text = b?.type === 'number' ? formatAutoNum(num ?? 1, b.numType) : (chars && b.char) || '•'
  const ch = graphemes(text)[0] ?? ''
  const eaLang = run.eaLang === 'none' ? undefined : run.eaLang
  const eaText = hasWideChar(run.text) || HALFWIDTH_KANA_RE.test(run.text)
  const { substScript: _hint, ...plain } = base
  const latin: RunStyle = {
    ...plain,
    fontFamily: run.latinFamily ?? base.fontFamily,
    latinOnly: true,
  }
  const eaFace = run.eaFamily ?? (eaText ? base.fontFamily : undefined)
  const ea: RunStyle | undefined = eaFace
    ? { ...base, fontFamily: eaFace, latinOnly: false, ...(eaLang ? { substScript: eaLang } : {}) }
    : undefined
  // a theme reference is only ever written for numbers
  const own =
    chars && b.font && !b.font.startsWith('+') ? { ...latin, fontFamily: b.font } : undefined
  const slot = chars ? faceSlot(ch, eaLang) : 'latin'
  const faces = [own, slot === 'latin' ? latin : ea, ea, latin].filter((f) => f !== undefined)
  return { text, style: faces.find((f) => metrics.covers?.(ch, f) !== false) ?? faces[0]! }
}

const isBulletKind = (t: string | undefined): boolean =>
  t === 'char' || t === 'number' || t === 'blip'

const imageAspectCache = new Map<string, number>()

export const IMAGE_ASPECT_CACHE_MAX = 256

export function imageAspectCacheSize(): number {
  return imageAspectCache.size
}

export function imageAspectCacheKeys(): string[] {
  return [...imageAspectCache.keys()]
}

export function clearImageAspectCache(): void {
  imageAspectCache.clear()
}

/**
 * Width/height ratio of a picture bullet from the image header (PNG/GIF/JPEG); 1 when the
 * format is not recognized. PowerPoint scales the picture to the text height and keeps its
 * aspect, so the reserved advance depends on it.
 */
export function imageAspect(dataUrl: string): number {
  const key = cacheKeyFor(dataUrl)
  const cached = imageAspectCache.get(key)
  if (cached != null) {
    imageAspectCache.delete(key)
    imageAspectCache.set(key, cached)
    return cached
  }
  let ratio = 1
  const comma = dataUrl.indexOf(',')
  if (comma > 0 && /;base64$/i.test(dataUrl.slice(0, comma))) {
    try {
      const bytes = base64Head(dataUrl.slice(comma + 1), 64 * 1024)
      const be32 = (o: number) =>
        ((bytes[o]! << 24) | (bytes[o + 1]! << 16) | (bytes[o + 2]! << 8) | bytes[o + 3]!) >>> 0
      if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes.length >= 24) {
        ratio = be32(16) / be32(20)
      } else if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes.length >= 10) {
        ratio = (bytes[6]! | (bytes[7]! << 8)) / (bytes[8]! | (bytes[9]! << 8))
      } else if (bytes[0] === 0xff && bytes[1] === 0xd8) {
        const size = jpegSize(bytes)
        if (size) ratio = size.w / size.h
      }
    } catch {
      ratio = 1
    }
  }
  if (!Number.isFinite(ratio) || ratio <= 0) ratio = 1
  if (imageAspectCache.size >= IMAGE_ASPECT_CACHE_MAX) {
    const oldest = imageAspectCache.keys().next()
    if (!oldest.done) imageAspectCache.delete(oldest.value)
  }
  imageAspectCache.set(key, ratio)
  return ratio
}

function base64Head(b64: string, maxBytes: number): Uint8Array {
  const chunk = b64.slice(0, Math.ceil((maxBytes * 4) / 3))
  const aligned = chunk.slice(0, chunk.length - (chunk.length % 4))
  if (typeof atob === 'function') {
    const bin = atob(aligned)
    const out = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
    return out
  }
  return new Uint8Array(Buffer.from(aligned, 'base64'))
}

/**
 * Legacy symbol-font bullets (<a:buFont> Wingdings/Webdings): the glyph must be drawn
 * with that font, and ASCII bullet codes normalized into the font's F0xx PUA range
 * (files carry either encoding; the shipped fonts map the PUA). Adobe Symbol bullets
 * (U+F0B7 "•", U+F0A7 "▪") go through the Symbol→Unicode table like Symbol runs do.
 */
const SYMBOL_BULLET_RE = /^(wingdings|webdings)/i
function symbolBulletText(font: string | undefined, char: string): string | undefined {
  if (!font) return undefined
  if (SYMBOL_FONT_RE.test(font)) return symbolRunText(char)
  if (!SYMBOL_BULLET_RE.test(font)) return undefined
  const cp = char.codePointAt(0) ?? 0
  if (cp >= 0xf000 && cp <= 0xf0ff) return char
  return cp >= 0x20 && cp <= 0xff ? String.fromCodePoint(0xf000 + cp) : char
}

/** The line-start and line-end marks of a token's own language. */
const marksOf = (t: Token): LineEndMarks | undefined =>
  t.eaLang ? LINE_END_MARKS[t.eaLang] : undefined

const firstOf = (text: string): string => {
  const cp = text.codePointAt(0)
  return cp === undefined ? '' : String.fromCodePoint(cp)
}
const lastOf = (text: string): string => {
  const low = text.charCodeAt(text.length - 1)
  return low >= 0xdc00 && low <= 0xdfff ? text.slice(-2) : text.slice(-1)
}

/** Whether a line may end between two neighbouring tokens. */
function mayBreakBetween(prev: Token, next: Token, p: Paragraph): boolean {
  // A tab moves to the next line together with the word after it (measured)
  if (next.isTab) return true
  if (prev.isTab) return false
  // whitespace stays on the line it follows
  if (next.isSpace) return false
  const last = lastOf(prev.text)
  // Latin text that may split anywhere (latinLnBrk="1") ends a line at its edges too
  const open =
    prev.isSpace ||
    prev.breakable ||
    next.breakable ||
    !!prev.midBreak ||
    !!next.midBreak ||
    BREAK_AFTER_DASH.has(last.codePointAt(0) ?? 0)
  if (!open || p.eaLnBrk === false) return open
  return !marksOf(next)?.noStart.has(firstOf(next.text)) && !marksOf(prev)?.noEnd.has(last)
}

/** Index after the last token of what stays together from token i on, spaces after it included. */
function wordEnd(tokens: readonly Token[], i: number, p: Paragraph): number {
  let j = i + 1
  while (
    j < tokens.length &&
    !tokens[j]!.isBreak &&
    !mayBreakBetween(tokens[j - 1]!, tokens[j]!, p)
  )
    j++
  return j
}

/** Width the last mark of a token may hang past the right edge: its own advance, or nothing. */
function hangingTailWidth(tok: Token, metrics: FontMetricsProvider): number {
  const last = lastOf(tok.text)
  if (!last || !marksOf(tok)?.hang.has(last)) return 0
  return tokenWidth({ ...tok, text: last, wOverride: undefined }, metrics)
}

/** Southeast Asian scripts without spaces (Thai/Burmese/Khmer/Lao); word boundaries need ICU dictionary segmentation. */
const SEA_RE = /[฀-໿က-႟ក-៿]/
const WORD_SEG: Intl.Segmenter | null =
  typeof Intl !== 'undefined' && 'Segmenter' in Intl
    ? new Intl.Segmenter(undefined, { granularity: 'word' })
    : null

// ── Bidi (UAX#9) ────────────────────────────────────────────────────

/** Strong RTL characters (Hebrew/Arabic + presentation forms) — bidi analysis runs only on a match. */
const RTL_RE = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff]/
let bidiApi: ReturnType<typeof bidiFactory> | null = null

/**
 * Runs UAX#9 over the paragraph token stream: tokens crossing direction levels are
 * split at level boundaries and tagged with their level. Line breaking stays in
 * logical order (UAX#9 requires wrap first, reorder after); visualOrder reorders
 * each line once formed.
 */
function applyBidi(tokens: Token[], baseRtl?: boolean): Token[] {
  const text = tokens.map((t) => t.text).join('')
  // An explicit RTL base still needs analysis for pure-LTR text (neutrals move to the left edge)
  if (!RTL_RE.test(text) && !baseRtl) return tokens
  bidiApi ??= bidiFactory()
  const { levels } = bidiApi.getEmbeddingLevels(
    text,
    baseRtl == null ? undefined : baseRtl ? 'rtl' : 'ltr',
  )
  const out: Token[] = []
  let off = 0
  for (const tok of tokens) {
    const end = off + tok.text.length
    let segStart = off
    for (let i = off + 1; i <= end; i++) {
      if (i === end || levels[i] !== levels[segStart]) {
        out.push({ ...tok, text: text.slice(segStart, i), level: levels[segStart] ?? 0 })
        segStart = i
      }
    }
    off = end
  }
  return out
}

/** UAX#9 L2: reorder line tokens into visual order (from the highest level down to the lowest odd level, reversing contiguous runs per level). */
function visualOrder(toks: Token[]): Token[] {
  let max = 0
  let minOdd = Infinity
  for (const t of toks) {
    const lv = t.level ?? 0
    if (lv > max) max = lv
    if (lv % 2 === 1 && lv < minOdd) minOdd = lv
  }
  if (minOdd === Infinity) return toks
  const arr = [...toks]
  for (let l = max; l >= minOdd; l--) {
    for (let i = 0; i < arr.length;) {
      if ((arr[i]!.level ?? 0) >= l) {
        let j = i
        while (j < arr.length && (arr[j]!.level ?? 0) >= l) j++
        for (let a = i, b = j - 1; a < b; a++, b--) {
          const t = arr[a]!
          arr[a] = arr[b]!
          arr[b] = t
        }
        i = j
      } else {
        i++
      }
    }
  }
  return arr
}

/** Paragraph base direction: explicit a:pPr rtl wins, else the first strong-direction character (used for the default alignment; RTL paragraphs without explicit alignment align right). */
function paraBaseRtl(p: Paragraph): boolean {
  if (p.rtl != null) return p.rtl
  for (const r of p.runs) {
    for (const ch of r.text) {
      if (RTL_RE.test(ch)) return true
      // eslint-disable-next-line no-misleading-character-class -- broad strong-LTR ranges; combining marks inside are irrelevant for a per-char strong-direction probe
      if (/[A-Za-z\u00c0-\u058f\u0900-\ud7ff\uf900-\ufdcf]/.test(ch)) return false
    }
  }
  return false
}

interface LaidLine {
  runs: GlyphRun[]
  height: number
  ascent: number
  /** What the line reaches below its baseline */
  descent: number
  /** Single line height (without lnSpc multiplier/reduction; the basis for spcPct paragraph spacing) */
  singleH: number
  /** Baseline offset minus the line's max ascent (signed): baseline = top + leadAbove + ascent.
   *  Positive when the box is taller than the glyphs (lnSpc>100%), negative when shorter (lnSpc<100%
   *  or fonts whose ascent+descent exceed the 1.2em box). */
  leadAbove?: number
  /** Trailing whitespace was swallowed when wrapping (tells the editor to re-add a space when joining lines) */
  trailingSpace?: boolean
  /** The exact swallowed whitespace (may be U+3000 / tabs; the editor re-adds it verbatim) */
  trailingText?: string
  trailingRuns?: GlyphRun[]
  /** The line ends at a soft-break sentinel; value = the sentinel run's model index */
  softBreakAfter?: number
}

interface TabStop {
  px: number
  align: 'left' | 'center' | 'right' | 'decimal'
}

const TAB_ALIGN: Record<string, TabStop['align']> = { ctr: 'center', r: 'right', dec: 'decimal' }

/**
 * How much of the text after a tab stands left of its stop. A decimal stop takes a number up to
 * its point, and text without a number whole.
 */
function leftOfStop(
  text: readonly Token[],
  align: TabStop['align'],
  metrics: FontMetricsProvider,
): number {
  const width = (toks: readonly Token[]): number =>
    toks.reduce((sum, t) => sum + tokenWidth(t, metrics), 0)
  if (align === 'left') return 0
  if (align === 'center') return width(text) / 2
  const number = align === 'decimal' ? /\d[\d,]*/.exec(text.map((t) => t.text).join('')) : null
  if (!number) return width(text)
  let rest = number.index + number[0].length
  let left = 0
  for (const t of text) {
    if (rest <= 0) break
    left += rest < t.text.length ? width([{ ...t, text: t.text.slice(0, rest) }]) : width([t])
    rest -= t.text.length
  }
  return left
}

/** Wraps a single paragraph → array of lines (coordinates relative to the x origin; y added uniformly later). */
function layoutParagraph(
  p: Paragraph,
  availWidth: number,
  wrap: boolean,
  metrics: FontMetricsProvider,
  scale: number,
  fontScale: number,
  lnSpcRed = 0,
  /** First-line x shift (px): the first-line indent, or the push of a bullet glyph
   *  overflowing the hanging indent. Shrinks (negative: widens) the first line's wrap
   *  budget and offsets its tab cursor by the same amount. */
  firstLineShrinkPx = 0,
  /** Tab geometry: stops + default grid in px measured from the text-frame left inset,
   *  originPx = the line's x offset (marL) in that same space. */
  tabs?: { stops: TabStop[]; defaultPx: number; originPx: number },
): LaidLine[] {
  const plain = applyBidi(
    tokenizeParagraph(
      p,
      scale,
      fontScale,
      metrics,
      wrap ? availWidth - firstLineShrinkPx : undefined,
    ),
    p.rtl,
  ).map((tok, logicalOrder) => ({
    ...substituteStyle(tok, metrics),
    logicalOrder,
  }))
  const tokens = setHangulSpaces(plain, metrics)
  const unitPx = ptToPx(LAYOUT_UNIT_PT, scale)
  const lines: LaidLine[] = []
  let cur: Token[] = []
  let curW = 0
  let lastStop = -1
  const kerns: KernCache = new Map()

  /** `look`: the run that says how high the line is should it hold no text */
  const pushLine = (toks: Token[], look = p.runs[0]) => {
    // Strip trailing whitespace (recorded verbatim: the editor re-adds it when joining wrapped lines back into a paragraph).
    // Text that does not wrap keeps it: PowerPoint counts it in the width a line is aligned by
    // and a box grows to, and underlines it
    let trailingSpace = false
    let trailingText = ''
    // Swallowed whitespace keeps its run's font metrics: PowerPoint sizes the line by a
    // large trailing-space run even though the space itself takes no width
    const swallowed: Token[] = []
    while (wrap && toks.length && toks[toks.length - 1]!.isSpace) {
      const sp = toks.pop()!
      swallowed.unshift(sp)
      trailingText = sp.text + trailingText
      trailingSpace = true
    }
    const trailing = trailingSpace
      ? { trailingSpace, trailingText, trailingRuns: buildLine(swallowed, metrics, p, scale).runs }
      : {}
    if (!toks.length) {
      // An empty line still occupies one line height. A textless run (the marker
      // element-level font ops leave on blank cells/paragraphs) styles the line and is
      // kept as a zero-width glyph run so the editor and ribbon readback see the format.
      const src = p.runs[0]
      const tallest = swallowed.reduce<Token | undefined>(
        (m, t) => (!m || t.style.fontSizePx > m.style.fontSizePx ? t : m),
        undefined,
      )
      const st: RunStyle = tallest
        ? tallest.style
        : look
          ? runStyle(look, scale, fontScale)
          : {
              fontFamily: DEFAULT_FONT,
              fontSizePx: ptToPx(
                fontScale !== 1
                  ? Math.max(1, Math.round(DEFAULT_SIZE_PT * fontScale))
                  : DEFAULT_SIZE_PT,
                scale,
              ),
              bold: false,
              italic: false,
            }
      const m = metrics.metrics(st)
      const box = lineH(p, st.fontSizePx, scale, lnSpcRed)
      const extent = new LineExtent()
      extent.add(m, st.fontSizePx)
      const leadAbove = extent.baseline(box) - m.ascent
      lines.push({
        runs: src
          ? [
              {
                text: '',
                x: 0,
                baselineY: 0,
                fontFamily: st.fontFamily,
                ...(src.fontFamily ? { srcFontFamily: src.fontFamily } : {}),
                fontSizePx: st.fontSizePx,
                color: src.color ?? '#000000',
                bold: st.bold,
                italic: st.italic,
                underline: !!src.underline,
                ...(src.strike ? { strike: true } : {}),
                ...(src.highlight ? { highlight: src.highlight } : {}),
                ...(src.baseline ? { baselinePct: src.baseline } : {}),
                widthPx: 0,
                srcRunIdx: 0,
                ascentPx: m.ascent,
              },
            ]
          : [],
        height: box,
        ...(leadAbove ? { leadAbove } : {}),
        ascent: m.ascent,
        descent: extent.below,
        singleH: extent.single,
        ...trailing,
      })
      return
    }
    lines.push({ ...buildLine(toks, metrics, p, scale, lnSpcRed, kerns, swallowed), ...trailing })
  }

  // The first line loses firstLineShrinkPx to the overflowing bullet glyph. PowerPoint cuts the
  // room down to whole layout units (probe: a kerned line 365.41 units wide needs 366); the hair
  // takes up what adding the widths left over
  const lineAvail = () =>
    (Math.floor(
      (lines.length === 0 ? availWidth - firstLineShrinkPx : availWidth) / unitPx + 1e-3,
    ) +
      1e-3) *
    unitPx
  /** The last tab on the line, while what stands after it still decides how wide it is */
  let openTab: { at: number; room: number; align: TabStop['align'] } | undefined
  const closeTab = () => {
    if (!openTab) return
    const { at, room, align } = openTab
    openTab = undefined
    let end = cur.length
    while (end > at + 1 && cur[end - 1]!.isSpace) end--
    const wide = Math.max(room - leftOfStop(cur.slice(at + 1, end), align, metrics), 0)
    cur[at] = { ...cur[at]!, wOverride: wide }
    curW += wide
  }
  const endLine = (look?: TextRun) => {
    closeTab()
    pushLine(cur, look)
    cur = []
    curW = 0
    lastStop = -1
  }
  /** Sets a tab on the line at its stop; `keep` = no word is being tried out with it. */
  const setTab = (tok: Token, keep: boolean): number => {
    const first = lines.length === 0
    const cursor = tabs!.originPx + (first ? firstLineShrinkPx : 0) + curW
    // Each tab takes the first unused stop at or past the pen (PowerPoint-measured on a ruler
    // with a stop at 0: the first tab of the line consumes it at zero width, the second lands
    // on the next stop); past the last stop, the default grid. The text margin is a stop to a
    // first line that hangs left of it.
    const idx = tabs!.stops.findIndex((s, i) => i > lastStop && s.px >= cursor - 0.5)
    const stated = idx >= 0 ? tabs!.stops[idx]! : undefined
    const grid = (Math.floor(cursor / tabs!.defaultPx + 1e-6) + 1) * tabs!.defaultPx
    const margin = first && cursor < tabs!.originPx - 0.5 ? tabs!.originPx : Infinity
    const byMargin = margin < (stated?.px ?? grid)
    if (keep && stated && !byMargin) lastStop = idx
    const stop = byMargin ? margin : (stated?.px ?? grid)
    const align = byMargin || !stated ? 'left' : stated.align
    if (align === 'left') return Math.max(stop - cursor, 0)
    // Text may only be moved as far as the line goes
    const room = Math.min(stop, tabs!.originPx + availWidth) - cursor
    if (keep) openTab = { at: cur.length, room, align }
    return 0
  }
  const kernAfterCur = (tok: Token) =>
    cur.length ? pairKern(cur[cur.length - 1]!, tok, metrics, kerns) : 0
  // <a:pPr hangingPunct="0"> keeps every mark inside
  const hangOf = (tok: Token) => (p.hangingPunct !== false ? hangingTailWidth(tok, metrics) : 0)
  let endedWithBreak = false
  let wordStop = 0
  let lastOfWord = 0
  for (let i = 0; i < tokens.length; i++) {
    let tok: Token = tokens[i]!
    // <a:br/> forced break: breaks regardless of wrap; record the sentinel run index for editor round-trips
    if (tok.isBreak) {
      // PowerPoint for Windows: a line of nothing but the break is as high as the break's own size
      endLine(p.runs[tok.srcRun])
      lines[lines.length - 1]!.softBreakAfter = tok.srcRun
      endedWithBreak = true
      continue
    }
    endedWithBreak = false
    if (tok.isTab && tabs) {
      closeTab()
      tok.wOverride = setTab(tok, false)
    }
    if (wrap && (!tok.isSpace || tok.isTab) && i >= wordStop) {
      // A word starts here: it goes to the next line whole unless it fits, its last mark
      // hanging. Text that may split anywhere fills the rest of this line instead (below).
      wordStop = wordEnd(tokens, i, p)
      lastOfWord = wordStop - 1
      while (lastOfWord > i && tokens[lastOfWord]!.isSpace) lastOfWord--
      if (cur.length && !tok.midBreak) {
        let need = curW + kernAfterCur(tok) - hangOf(tokens[lastOfWord]!)
        for (let k = i; k <= lastOfWord; k++) {
          need += tokenWidth(tokens[k]!, metrics)
          if (k > i) need += pairKern(tokens[k - 1]!, tokens[k]!, metrics, kerns)
        }
        if (need > lineAvail()) endLine()
      }
    }
    if (tok.isTab && tabs) tok.wOverride = setTab(tok, true)
    if (wrap && !tok.isSpace && !tok.eq) {
      // What is longer than a line is cut where the line is full; its last piece stays open so
      // that the following words continue on that line
      for (;;) {
        const w = tokenWidth(tok, metrics)
        const hang = i === lastOfWord ? hangOf(tok) : 0
        if (curW + kernAfterCur(tok) + w - hang <= lineAvail()) break
        const split = splitToFit(tok, lineAvail() - curW - kernAfterCur(tok), metrics, p)
        if (split) {
          cur.push(split[0])
          tok = split[1]
        } else if (!cur.length) break // a single character wider than the line
        endLine()
      }
    }
    const w = tokenWidth(tok, metrics)
    curW += kernAfterCur(tok) + w
    cur.push(tok)
  }
  closeTab()
  if (cur.length) pushLine(cur)
  // A trailing <a:br/> shows an empty last line (PowerPoint counts it when anchoring), as high as
  // the paragraph mark, or as the break when there is none
  else if (endedWithBreak) pushLine([], p.endMark ?? p.runs.at(-1))
  if (!lines.length) pushLine([])
  return lines
}

/** Width of one character of a token, with what kerning adds after the character before it. */
function pieceWidth(
  tok: Token,
  piece: string,
  prev: string | undefined,
  metrics: FontMetricsProvider,
): number {
  const w = tokenWidth({ ...tok, text: piece }, metrics)
  return prev === undefined || tok.ls ? w : w + typesetKern(prev, piece, tok.style, metrics)
}

/**
 * Splits a token after the last character that fits `room`; null when not even one does.
 * Text that may split anywhere still keeps the marks of its language off the line's ends.
 */
function splitToFit<T extends Token>(
  tok: T,
  room: number,
  metrics: FontMetricsProvider,
  p: Paragraph,
): [T, T] | null {
  const gs = typesetPieces(tok.text) ?? graphemes(tok.text)
  let n = 0
  let w = 0
  for (; n < gs.length - 1; n++) {
    const cw = pieceWidth(tok, gs[n]!, gs[n - 1], metrics)
    if (w + cw > room) break
    w += cw
  }
  const marks = tok.midBreak && p.eaLnBrk !== false ? marksOf(tok) : undefined
  if (marks) {
    if (n < gs.length - 1 && n > 0 && p.hangingPunct !== false && marks.hang.has(gs[n]!)) n++
    while (n > 0 && (marks.noStart.has(gs[n]!) || marks.noEnd.has(gs[n - 1]!))) n--
  }
  if (n === 0) return null
  return [
    { ...tok, text: gs.slice(0, n).join('') },
    { ...tok, text: gs.slice(n).join('') },
  ]
}

function buildLine(
  toks: Token[],
  metrics: FontMetricsProvider,
  p: Paragraph,
  scale: number,
  lnSpcRed = 0,
  kerns: KernCache = new Map(),
  /** Tokens that set the line's metrics without being drawn (swallowed trailing spaces) */
  metricOnly: Token[] = [],
): LaidLine {
  let x = 0
  let ascent = 0
  const extent = new LineExtent()
  for (const tok of metricOnly) {
    const m = metrics.metrics(tok.style)
    ascent = Math.max(ascent, m.ascent)
    extent.add(m, tok.style.fontSizePx)
  }
  const runs: GlyphRun[] = []
  let eqAscent = 0
  let eqDescent = 0
  let prev: Token | undefined
  // Lines with RTL levels are reordered into visual order before laying out x (break in logical order → draw in visual order)
  for (const tok of visualOrder(toks)) {
    const m = metrics.metrics(tok.style)
    ascent = Math.max(ascent, m.ascent)
    extent.add(m, tok.style.fontSizePx)
    const w = tokenWidth(tok, metrics)
    if (prev && !prev.level && !tok.level) x += pairKern(prev, tok, metrics, kerns)
    prev = tok
    runs.push({
      text: tok.text,
      x,
      // "Withheld from the model". The canvas draws the real words, so this rides
      // along as a flag rather than substituting the text. A run that wraps puts
      // the mark on both lines and the model reads a split placeholder — which
      // its own write guard refuses, so the cost of a wrapped span is a refused
      // edit, never a leak.
      ...(tok.style.redact ? { redact: tok.style.redact } : {}),
      baselineY: 0, // filled in later from the line's ascent
      // When a missing font is substituted, draw with the substitute name so drawing and measuring use the same font file
      fontFamily: metrics.displayFamily?.(tok.style, tok.text) ?? tok.style.fontFamily,
      ...(tok.srcFont ? { srcFontFamily: tok.srcFont } : {}),
      fontSizePx: tok.style.fontSizePx,
      color: tok.color,
      bold: tok.style.bold,
      italic: tok.style.italic,
      underline: tok.underline,
      ...(tok.strike ? { strike: true } : {}),
      ...(tok.highlight ? { highlight: tok.highlight } : {}),
      widthPx: w,
      ...(tok.ls ? { letterSpacingPx: tok.ls } : {}),
      ...(setsItsOwnWidth(tok, metrics)
        ? { setWidthPx: typesetWidth(tok.text, tok.style, metrics) }
        : {}),
      ...(tok.style.standIn ? { standIn: tok.style.standIn } : {}),
      ...(drawsUnkerned(tok) ? { kerningOff: true } : {}),
      ...(tok.outline ? { outline: tok.outline } : {}),
      ...(tok.gradient ? { gradient: tok.gradient } : {}),
      ...(tok.glow ? { glow: tok.glow } : {}),
      ...(tok.reflection ? { reflection: tok.reflection } : {}),
      ...(tok.innerShadow ? { innerShadow: tok.innerShadow } : {}),
      ...(tok.shadow ? { shadow: tok.shadow } : {}),
      ...(tok.blShift ? { baselineShiftPx: tok.blShift } : {}),
      ...(tok.blPct ? { baselinePct: tok.blPct } : {}),
      ...(tok.level != null && tok.level % 2 === 1 ? { rtl: true } : {}),
      srcRunIdx: tok.srcRun,
      ...(tok.link ? { link: tok.link } : {}),
      ...(tok.logicalOrder != null ? { logicalOrder: tok.logicalOrder } : {}),
      ascentPx: m.ascent,
      ...(tok.eq
        ? {
            image: tok.eq.image,
            ascentPx: tok.eq.ascentPx,
            equation: { descentPx: tok.eq.descentPx, xml: tok.eqXml ?? '' },
            noProof: true,
          }
        : {}),
    })
    if (tok.eq) {
      eqAscent = Math.max(eqAscent, tok.eq.ascentPx)
      eqDescent = Math.max(eqDescent, tok.eq.descentPx)
    }
    x += w
  }
  const box = lineH(p, extent.sizePx, scale, lnSpcRed)
  const baseline = extent.baseline(box)
  // A line grows to hold an equation taller than its text; exact spacing stays exact
  const grow = p.lineExact == null
  const above = grow ? Math.max(eqAscent - baseline, 0) : 0
  const below = grow ? Math.max(eqDescent - (box - baseline), 0) : 0
  const leadAbove = baseline + above - ascent
  return {
    runs,
    height: box + above + below,
    ...(leadAbove ? { leadAbove } : {}),
    ascent,
    descent: Math.max(extent.below, eqDescent),
    singleH: extent.single,
  }
}

/**
 * PowerPoint's line (Windows, 36 and 60pt, 27 fonts at up to 21 spacings, read off the drawn
 * ink; 0.2pt):
 *   - A single-spaced line is 1.2 × the largest font size, whatever the fonts. spcPct takes that
 *     percentage of it, spcPts replaces it.
 *   - Each font's Windows ascent and descent are stretched or squeezed to fill 1.2em. Over fonts
 *     and sizes that share a line the largest of each count, fitted once more to the line.
 *   - A single-spaced line stands on that descent.
 *   - At any other height a line has a quarter of itself below the baseline, and in fonts that
 *     reach lower than a quarter of a single line that much more. A shorter line does not go
 *     past the descent for it, and a taller one leaves it only once its quarter is larger.
 */
const PPT_SINGLE = 1.2

class LineExtent {
  /** Largest font size on the line (px) */
  sizePx = 0
  private up = 0
  private down = 0

  add(m: FontMetrics, sizePx: number): void {
    const { ascent, descent } = m.win ?? m
    const fit = ascent + descent > 0 ? (PPT_SINGLE * sizePx) / (ascent + descent) : 0
    this.sizePx = Math.max(this.sizePx, sizePx)
    this.up = Math.max(this.up, ascent * fit)
    this.down = Math.max(this.down, descent * fit)
  }

  /** Height of the line at single spacing */
  get single(): number {
    return PPT_SINGLE * this.sizePx
  }

  /** What the line reaches below its baseline */
  get below(): number {
    const both = this.up + this.down
    return both > 0 ? (this.single * this.down) / both : 0
  }

  /** Baseline of a line `box` px tall, from its top */
  baseline(box: number): number {
    const own = this.below
    const quarter = box / 4 + Math.max(0, own - this.single / 4)
    if (box > this.single * 1.0001) return box - (box / 4 > own ? quarter : own)
    return box - Math.min(own, quarter)
  }
}

/** A run's gradient fill as it is drawn. */
function gradientOf(run: TextRun | undefined): Pick<GlyphRun, 'gradient'> {
  if (!run?.gradient) return {}
  const { stops, angle = 5400000, scaled } = run.gradient
  return {
    gradient: {
      stops: stops.map(({ pos, color }) => ({ pos, color })),
      // OOXML gradient angle is 1/60000° clockwise from the +x axis
      angleDeg: angle / 60000,
      ...(scaled ? { scaled: true } : {}),
    },
  }
}

/**
 * The gradients of a line run over all of it, from its first mark to its last whatever those are
 * filled with, and as high as the line is at single spacing (PowerPoint for Windows, measured with
 * 9 fonts and 4 spacings). A line that is broken off starts them again.
 */
function spanLine(runs: GlyphRun[], top: number, h: number): void {
  if (!runs.some((r) => r.gradient)) return
  const left = Math.min(...runs.map((r) => r.x))
  const w = Math.max(...runs.map((r) => r.x + r.widthPx)) - left
  for (const run of runs)
    if (run.gradient)
      run.gradient = { ...run.gradient, box: { x: left - run.x, y: top - run.baselineY, w, h } }
}

function lineH(p: Paragraph, sizePx: number, scale: number, lnSpcRed = 0): number {
  if (p.lineExact != null) return ptToPx(p.lineExact, scale) // exact line spacing is unaffected by autofit spacing reduction
  // the reduction is taken off the percentage itself: 150% less 20% is 130%, not 120%
  return PPT_SINGLE * sizePx * ((p.lineHeight ?? 100) / 100 - lnSpcRed)
}

export interface TextLayoutInput {
  /** The shape turns in space and takes its text along: the letters are wanted as outlines */
  turned?: boolean
  body: TextBody
  boxWidthPx: number
  boxHeightPx: number
  /** What the shape's geometry keeps free of text at each side of the box (px) */
  textRect?: { l: number; t: number; r: number; b: number }
  metrics: FontMetricsProvider
  vp: Viewport
  /** Table cells: PowerPoint drops the first paragraph's space-before and the last
      paragraph's space-after (rows stay at their minimum height regardless of them). */
  trimEdgeSpacing?: boolean
  /** Picture bullets (<a:buBlip>) resolve their image through this, like picture fills */
  media?: MediaResolver
  /** Line-breaking language for runs with no language tag anywhere in their inheritance
      chain. Unset = no East Asian rules, which is what PowerPoint for Mac did with such text
      even under a Korean UI; a host that knows better (e.g. an explicit editing-language
      setting) can pass one. */
  defaultEaLang?: EaLang
}

/** Gives runs with no language tag anywhere the default editing language (same body when none apply). */
function withDefaultEaLang(body: TextBody, ea: EaLang | undefined): TextBody {
  if (!ea || !body.paragraphs.some((p) => p.runs.some((r) => r.eaLang === undefined))) return body
  return {
    ...body,
    paragraphs: body.paragraphs.map((p) => ({
      ...p,
      runs: p.runs.map((r) => (r.eaLang === undefined ? { ...r, eaLang: ea } : r)),
    })),
  }
}

/**
 * bodyPr numCol: distribute a single laid-out line stream into columns. PowerPoint fills
 * a column to the box height, then continues at the top of the next (no balancing); a line
 * never splits across the boundary. Lines are rebased to the column top and shifted right
 * by whole column strides; the last column keeps any overflow.
 */
function flowIntoColumns(
  result: { lines: TextLine[]; contentHeight: number; inkBottom?: number },
  availHeight: number,
  numCol: number,
  stride: number,
): { lines: TextLine[]; contentHeight: number; inkBottom?: number } {
  const out: TextLine[] = []
  let col = 0
  let colTop = 0 // original-stream top of the current column's first line
  let maxBottom = 0
  for (const ln of result.lines) {
    let top = ln.top - colTop
    if (col < numCol - 1 && top > 0 && top + ln.height > availHeight * 1.0001) {
      col += 1
      colTop = ln.top
      top = 0
    }
    const dx = col * stride
    const dy = top - ln.top
    out.push({
      ...ln,
      top,
      runs:
        dx || dy
          ? ln.runs.map((r) => ({ ...r, x: r.x + dx, baselineY: r.baselineY + dy }))
          : ln.runs,
    })
    maxBottom = Math.max(maxBottom, top + ln.height)
  }
  return { lines: out, contentHeight: maxBottom }
}

/** The least height at which the lines fill no more than `numCol` columns (px). */
export function columnsHeight(lines: readonly TextLine[], numCol: number): number {
  const reach = (from: number, to: number): number =>
    lines[to]!.top + lines[to]!.height - lines[from]!.top
  // the first column ends after some line; the lowest end that leaves room for the rest wins
  for (let end = 0; end < lines.length; end++) {
    const height = reach(0, end)
    let columns = 1
    let from = 0
    for (let i = 1; i < lines.length; i++)
      if (reach(from, i) > height * 1.0001) {
        columns++
        from = i
      }
    if (columns <= numCol) return height
  }
  return 0
}

type Sides = { l: number; t: number; r: number; b: number }
const addRect = (a: Sides, b: Sides | undefined): Sides =>
  b ? { l: a.l + b.l, t: a.t + b.t, r: a.r + b.r, b: a.b + b.b } : a

/** What a layout pass knows beyond what is drawn. */
export interface LaidText extends RenderTextLayout {
  /** Room the lines take the way they follow one another (px; across the box for turned text),
   *  the last of them counted to its ink. This is what has to fit the box. */
  stackedPx: number
}

/** Main entry: TextBody → RenderTextLayout, at the autofit ratio the body is stored with. */
export function layoutText(input: TextLayoutInput): LaidText {
  const tagged = withDefaultEaLang(input.body, input.defaultEaLang)
  if (tagged !== input.body) return layoutText({ ...input, body: tagged })
  const { body, boxWidthPx, boxHeightPx, metrics, vp } = input
  const bodyInsets = {
    l: emuToPx(body.insets?.l ?? DEFAULT_INSETS_EMU.l, vp.scale),
    t: emuToPx(body.insets?.t ?? DEFAULT_INSETS_EMU.t, vp.scale),
    r: emuToPx(body.insets?.r ?? DEFAULT_INSETS_EMU.r, vp.scale),
    b: emuToPx(body.insets?.b ?? DEFAULT_INSETS_EMU.b, vp.scale),
  }
  const insets = addRect(bodyInsets, input.textRect)
  const availWidth = Math.max(boxWidthPx - insets.l - insets.r, 1)
  const availHeight = Math.max(boxHeightPx - insets.t - insets.b, 1)
  const wrap = body.wrap !== false

  // every direction reports the centring the body states, whether or not it draws it
  const centred = {
    ...(body.anchorCtr ? { anchorCtr: true as const } : {}),
    ...(input.textRect ? { bodyInsets } : {}),
  }
  if (body.vert === 'wordArtVert' || body.vert === 'wordArtVertRtl')
    return {
      ...centred,
      ...layoutTextStacked(
        body,
        body.vert,
        availWidth,
        availHeight,
        insets,
        wrap,
        metrics,
        vp.scale,
      ),
      autofit: body.autofit ?? 'none',
    }
  if (body.vert) return { ...layoutTextRotated(input, body.vert), ...centred }

  // bodyPr numCol: paragraphs wrap at the column width and fill column after column
  const numCol = body.numCol && body.numCol > 1 ? Math.floor(body.numCol) : 1
  const colGapPx = numCol > 1 ? emuToPx(body.spcCol ?? 0, vp.scale) : 0
  const colWidth =
    numCol > 1 ? Math.max((availWidth - (numCol - 1) * colGapPx) / numCol, 1) : availWidth

  const build = (fontScale: number, lnSpcRed: number) =>
    layoutAll(
      body,
      colWidth,
      // text along a path breaks at paragraph ends only; any other warp bends the broken lines
      wrap && !warpsAlongPath(body.txWarp?.prst),
      metrics,
      vp.scale,
      fontScale,
      lnSpcRed,
      input.trimEdgeSpacing,
      input.media,
    )

  // The stored ratio stands as it is: PowerPoint works it out again only when the box is
  // edited (see fitText), and one that has none opens at full size even where it overflows
  const { fontScale, lnSpcReduction } = storedShrink(body)
  let result = build(fontScale, lnSpcReduction)
  const last = result.lines[result.lines.length - 1]
  const lastInk = (result.inkBottom ?? result.contentHeight) - (last?.top ?? 0)
  if (numCol > 1) result = flowIntoColumns(result, availHeight, numCol, colWidth + colGapPx)
  const stackedPx = (result.lines[result.lines.length - 1]?.top ?? 0) + lastInk

  // Vertical anchor: middle/bottom shift everything down (negative offsets allowed
  // when content is too tall → overflow upward/on both sides),
  // baked straight into line coordinates so the renderer draws as-is.
  const anchor = body.anchor ?? 'top'
  // Anchor against the glyph extent: with explicit lnSpc the line box extends below the
  // ink, and rows/boxes sized to the ink (auto table rows) would otherwise get a negative
  // offset that clips the top. Equal to contentHeight under single spacing.
  const extraH = availHeight - (result.inkBottom ?? result.contentHeight)
  const dy = anchor === 'middle' ? extraH / 2 : anchor === 'bottom' ? extraH : 0
  // bodyPr anchorCtr="1": the whole text block (widest-line bounding box) centers
  // horizontally in the text area; paragraph alignment stays relative within the block.
  let dxCtr = 0
  if (body.anchorCtr && numCol === 1) {
    let minX = Infinity
    let maxX = -Infinity
    for (const ln of result.lines) {
      for (const r of ln.runs) {
        if (!r.text) continue
        if (r.x < minX) minX = r.x
        if (r.x + r.widthPx > maxX) maxX = r.x + r.widthPx
      }
    }
    if (maxX > minX) dxCtr = (availWidth - (maxX - minX)) / 2 - minX
  }
  const lines =
    dy || dxCtr
      ? result.lines.map((ln) => ({
          ...ln,
          top: ln.top + dy,
          runs: ln.runs.map((r) => ({ ...r, x: r.x + dxCtr, baselineY: r.baselineY + dy })),
        }))
      : result.lines

  // WordArt text extrusion: depth projected by the body camera tilt (same screen basis
  // as the scene3d shape pipeline: depth leans (sin lon, -sin lat·cos lon) per unit)
  let extrusion: RenderTextLayout['extrusion']
  if (body.extrusion3d) {
    const e = body.extrusion3d
    const d = emuToPx(e.depthEmu, vp.scale)
    const la = (e.latDeg * Math.PI) / 180
    const lo = (e.lonDeg * Math.PI) / 180
    extrusion = {
      color: e.color,
      dx: -d * Math.sin(lo),
      dy: d * Math.sin(la) * Math.cos(lo),
    }
  }

  const turned = input.turned
    ? ('shape' as const)
    : body.scene3d && isSpatial(body.scene3d)
      ? ('text' as const)
      : undefined
  const art =
    body.txWarp || turned || lines.some((l) => l.runs.some(needsOutlines))
      ? textArt({
          lines,
          // a warp fills all that the geometry leaves the text, whatever the insets
          area: {
            x: 0 - bodyInsets.l,
            y: 0 - bodyInsets.t,
            w: availWidth + bodyInsets.l + bodyInsets.r,
            h: availHeight + bodyInsets.t + bodyInsets.b,
          },
          ...(body.txWarp ? { warp: body.txWarp } : {}),
          turned,
          ptPx: ptToPx(1, vp.scale),
          metrics,
        })
      : null

  return {
    lines,
    insets,
    anchor,
    ...centred,
    fontScale,
    ...(lnSpcReduction ? { lnSpcReduction } : {}),
    contentHeight: result.contentHeight,
    ...(result.inkBottom ? { inkBottom: result.inkBottom } : {}),
    stackedPx,
    ...(numCol > 1 ? { columns: { count: numCol, gapEmu: body.spcCol ?? 0 } } : {}),
    wrap,
    autofit: body.autofit ?? 'none',
    ...(extrusion ? { extrusion } : {}),
    ...(body.txWarp ? { txWarp: body.txWarp } : {}),
    ...(art ? { art } : {}),
    ...(body.flatText ? { flat: true as const } : {}),
    ...(body.scene3d ? { scene3d: body.scene3d } : {}),
  }
}

/** The ratio text is shrunk by to fit its box: <a:normAutofit fontScale lnSpcReduction>, 0..1. */
export interface TextShrink {
  fontScale: number
  lnSpcReduction: number
}

const storedShrink = (body: TextBody): TextShrink =>
  body.autofit === 'shrink'
    ? { fontScale: body.fontScale ?? 1, lnSpcReduction: body.lnSpcReduction ?? 0 }
    : { fontScale: 1, lnSpcReduction: 0 }

/** Every step PowerPoint for Windows takes, in its order: 100%, then on down to 25%. */
const SHRINK_STEPS: Array<[number, number]> = [
  [1, 0],
  [1, 0.1],
  [0.925, 0],
  [0.925, 0.1],
  [0.925, 0.2],
  [0.85, 0.1],
  [0.85, 0.2],
  [0.775, 0.2],
  [0.7, 0.2],
  [0.625, 0.2],
  [0.55, 0.2],
  [0.475, 0.2],
  [0.4, 0.2],
  [0.325, 0.2],
  [0.25, 0.2],
]
/** A title goes one step down and stays there, whether it fits or not. */
const TITLE_SHRINK_STEPS: Array<[number, number]> = [
  [1, 0],
  [0.9, 0],
]

/** The steps text is shrunk by, from its full size down (see fitText). */
export const shrinkSteps = (title = false): TextShrink[] =>
  (title ? TITLE_SHRINK_STEPS : SHRINK_STEPS).map(([fontScale, lnSpcReduction]) => ({
    fontScale,
    lnSpcReduction,
  }))

/**
 * The ratio PowerPoint gives a box that shrinks its text once the box or its text has been
 * edited: the first step at which the text fits, starting at full size each time, so text grows
 * back when there is room again. Blank lines at the end do not count, blank lines at the start do.
 */
export function fitText(input: TextLayoutInput, title = false): TextShrink {
  const steps = shrinkSteps(title)
  for (const { fontScale, lnSpcReduction } of steps) {
    const body: TextBody = { ...input.body, autofit: 'shrink', fontScale, lnSpcReduction }
    if (textFits({ ...input, body })) return { fontScale, lnSpcReduction }
  }
  return steps[steps.length - 1]!
}

/** What adding up the lines may lose to rounding; PowerPoint turns down 0.03pt too much. */
const FIT_SLACK_PT = 0.01

function textFits(input: TextLayoutInput): boolean {
  const { vert } = input.body
  let last = input.body.paragraphs.length
  const blank = (p: Paragraph): boolean => !p.runs.some((r) => r.rawXml || r.text.trim())
  while (last > 0 && blank(input.body.paragraphs[last - 1]!)) last--
  if (last === 0) return true
  const laid = layoutText({
    ...input,
    body: { ...input.body, anchor: 'top', paragraphs: input.body.paragraphs.slice(0, last) },
  })
  const { insets } = laid
  const across = !!vert
  const room = across
    ? input.boxWidthPx - insets.l - insets.r
    : input.boxHeightPx - insets.t - insets.b
  return laid.stackedPx <= room + ptToPx(FIT_SLACK_PT, input.vp.scale)
}

// ── Vertical text (bodyPr vert) ─────────────────────────────────────

/** How far above its baseline the renderer hangs a run (Konva's browser-text approximation). */
const DRAW_ASCENT = 0.8

/**
 * vert / vert270 turn the whole block a quarter, East Asian letters included; eaVert is `vert`
 * with those letters upright again (column-metrics.ts). The text is laid out LEVEL in the box
 * turned the other way (width↔height, insets swapped in rotation-consistent pairs), then every
 * run maps into real box coordinates with a rotate90/rotate270 flag, which the renderer turns
 * its node by. Autofit/wrap/anchor/columns run inside the recursive level pass and stay
 * semantically correct; the anchor axis maps to the direction the lines stack in (top = right
 * edge for vert and eaVert, left edge for vert270, matching PowerPoint).
 */
function layoutTextRotated(input: TextLayoutInput, vert: 'vert' | 'vert270' | 'eaVert'): LaidText {
  const { body, boxWidthPx, boxHeightPx, vp, metrics, textRect: rect } = input
  const ins = {
    l: body.insets?.l ?? DEFAULT_INSETS_EMU.l,
    t: body.insets?.t ?? DEFAULT_INSETS_EMU.t,
    r: body.insets?.r ?? DEFAULT_INSETS_EMU.r,
    b: body.insets?.b ?? DEFAULT_INSETS_EMU.b,
  }
  const h = layoutText({
    ...input,
    ...(vert === 'eaVert' ? { metrics: columnMetrics(metrics) } : {}),
    body: {
      ...body,
      vert: undefined,
      // Swapped so the recursive avail dims equal the real box's cross dims:
      // layout width = boxH - t - b, layout height = boxW - l - r
      insets: { l: ins.t, r: ins.b, t: ins.l, b: ins.r },
    },
    boxWidthPx: boxHeightPx,
    boxHeightPx: boxWidthPx,
    ...(rect ? { textRect: { l: rect.t, r: rect.b, t: rect.l, b: rect.r } } : {}),
  })
  const realInsets = addRect(
    {
      l: emuToPx(ins.l, vp.scale),
      t: emuToPx(ins.t, vp.scale),
      r: emuToPx(ins.r, vp.scale),
      b: emuToPx(ins.b, vp.scale),
    },
    rect,
  )
  // Real content-area dims (glyph coords stay relative to the content-area top-left)
  const wc = Math.max(boxWidthPx - realInsets.l - realInsets.r, 1)
  const hc = Math.max(boxHeightPx - realInsets.t - realInsets.b, 1)
  // Plane map: vert (90° cw) sends layout (u,v) → (wc - v, u); vert270 (90° ccw) sends
  // (u,v) → (v, hc - u). The renderer positions a glyph node at (x, baselineY - 0.8em)
  // and rotates about that origin, so the emitted x/baselineY place the node origin at
  // the mapped glyph-box top-left.
  // An equation's picture hangs from its own ascent, not from the text's 0.8em
  const lift = (r: GlyphRun): number =>
    r.equation ? (r.ascentPx ?? 0) : DRAW_ASCENT * r.fontSizePx
  const reach = (ln: TextLine): number =>
    ln.runs.reduce((end, r) => Math.max(end, r.x + r.widthPx), 0)
  const unitPx = ptToPx(LAYOUT_UNIT_PT, vp.scale)
  let para = -1
  const lines = h.lines.map((ln): TextLine => {
    if (ln.paraStart) para++
    if (vert === 'eaVert') {
      // The consumers read a column as the box it is, not as the level line it was
      const { leadAbove: _lead, ...line } = ln
      const top = ln.runs.reduce((min, r) => Math.min(min, r.x), Infinity)
      return {
        ...line,
        top: ln.runs.length ? top : 0,
        height: ln.runs.length ? reach(ln) - top : 0,
        runs: ln.runs.flatMap((r) => {
          const eaLang = body.paragraphs[para]?.runs[r.srcRunIdx ?? 0]?.eaLang
          const middle = wc - r.baselineY
          return columnRuns(r, {
            middle,
            lift: lift(r),
            metrics,
            unitPx,
            ...(eaLang && eaLang !== 'none' ? { eaLang } : {}),
          })
        }),
      }
    }
    // Line top/height stay in layout (pre-rotation) space; consumers skip them for these two
    return {
      ...ln,
      runs: ln.runs.map((r) =>
        vert === 'vert'
          ? { ...r, x: wc - (r.baselineY - lift(r)), baselineY: r.x + lift(r), rotate90: true }
          : { ...r, x: r.baselineY - lift(r), baselineY: hc - r.x + lift(r), rotate270: true },
      ),
    }
  })
  // contentHeight stays a REAL vertical extent (autofit-resize writes it into the shape
  // height): after rotation that is the pre-rotation layout's horizontal extent. The
  // layout-space inkBottom would likewise measure the wrong axis — drop it.
  const contentHeight = Math.max(0, ...h.lines.map(reach))
  const { inkBottom: _layoutSpaceInk, ...rest } = h
  return { ...rest, lines, levelLines: h.lines, insets: realInsets, vert, contentHeight }
}

/**
 * Stacked text: every letter upright, one on top of another, the columns from left to right
 * (vert="wordArtVert") or, in the same places counted from the other side, from right to left
 * (wordArtVertRtl). Measured on PowerPoint for Windows with 21 faces: a letter takes 7/6 of its
 * face's height, or that height and one and a half times the gap the face leaves between lines
 * where that is more. A column is as wide as its largest letter is high, times the line spacing.
 * Approximations: margins, indents, tabs, justification and super/subscript shifts are skipped.
 */
function layoutTextStacked(
  body: TextBody,
  vert: 'wordArtVert' | 'wordArtVertRtl',
  availWidth: number,
  availHeight: number,
  insets: { l: number; t: number; r: number; b: number },
  wrap: boolean,
  metrics: FontMetricsProvider,
  scale: number,
): LaidText {
  const { fontScale, lnSpcReduction } = storedShrink(body)
  const room = availHeight * 1.0001

  interface Col {
    /** baselineY fixed relative to the column top; x parked at 0 until the columns are placed */
    runs: GlyphRun[]
    usedH: number
    /** Height of its largest letter */
    step: number
    paraStart: boolean
    para: Paragraph
    softBreakAfter?: number
    /** Space-before/after maps to horizontal gaps between columns */
    gapBefore: number
    gapAfter: number
  }
  const cols: Col[] = []
  const autoNum = new AutoNumCounter()
  const cellOf = (style: RunStyle): { step: number; baseline: number } => {
    const m = metrics.metrics(style)
    const { ascent, descent, gap = 0 } = m.win ?? { ascent: m.ascent, descent: m.descent }
    const tall = ascent + descent
    const step = Math.max((tall * 7) / 6, tall + 1.5 * gap)
    return { step, baseline: step - descent }
  }
  const widthOf = (c: Col): number =>
    c.para.lineExact != null
      ? ptToPx(c.para.lineExact, scale)
      : c.step * ((c.para.lineHeight ?? 100) / 100 - lnSpcReduction)

  for (const p of body.paragraphs) {
    const paraCols: Col[] = []
    let cur: GlyphRun[] = []
    let curH = 0
    let tallest = 0

    const finishCol = (soft?: number) => {
      const src = p.runs[0]
      paraCols.push({
        runs: cur,
        usedH: curH,
        step:
          tallest ||
          cellOf(
            src
              ? runStyle(src, scale, fontScale)
              : {
                  fontFamily: DEFAULT_FONT,
                  fontSizePx: ptToPx(Math.max(1, DEFAULT_SIZE_PT * fontScale), scale),
                  bold: false,
                  italic: false,
                },
          ).step,
        paraStart: false,
        para: p,
        ...(soft != null ? { softBreakAfter: soft } : {}),
        gapBefore: 0,
        gapAfter: 0,
      })
      cur = []
      curH = 0
      tallest = 0
    }

    const push = (run: GlyphRun, step: number) => {
      if (wrap && cur.length && run.text !== ' ' && curH + step > room) finishCol()
      cur.push({ ...run, baselineY: curH + run.baselineY })
      curH += step
    }

    const pushCell = (tok: Token, g: string, bullet?: Partial<GlyphRun>) => {
      const { step, baseline } = cellOf(tok.style)
      push(
        {
          text: g,
          x: 0,
          baselineY: baseline,
          fontFamily: metrics.displayFamily?.(tok.style, g) ?? tok.style.fontFamily,
          ...(tok.srcFont ? { srcFontFamily: tok.srcFont } : {}),
          fontSizePx: tok.style.fontSizePx,
          color: tok.color,
          bold: tok.style.bold,
          italic: tok.style.italic,
          underline: tok.underline,
          ...(tok.strike ? { strike: true } : {}),
          ...(tok.highlight ? { highlight: tok.highlight } : {}),
          ...(tok.outline ? { outline: tok.outline } : {}),
          ...(tok.gradient ? { gradient: tok.gradient } : {}),
          ...(tok.glow ? { glow: tok.glow } : {}),
          ...(tok.reflection ? { reflection: tok.reflection } : {}),
          ...(tok.innerShadow ? { innerShadow: tok.innerShadow } : {}),
          ...(tok.shadow ? { shadow: tok.shadow } : {}),
          widthPx: metrics.measure(g, tok.style),
          faceDownPx: uprightLetter(metrics, g, tok.style).down,
          ...(tok.style.standIn ? { standIn: tok.style.standIn } : {}),
          ...(tok.blPct ? { baselinePct: tok.blPct } : {}),
          ...(tok.style.redact ? { redact: tok.style.redact } : {}),
          ...(bullet ?? { srcRunIdx: tok.srcRun, ...(tok.link ? { link: tok.link } : {}) }),
          ascentPx: baseline,
        },
        step + tok.ls,
      )
      tallest = Math.max(tallest, step)
    }

    // An equation is one unit in the column, upright as every letter is: it takes its height
    // down the column, which widens to hold it
    const pushEquation = (tok: Token) => {
      const eq = tok.eq!
      push(
        {
          text: tok.text,
          x: 0,
          baselineY: eq.ascentPx,
          fontFamily: tok.style.fontFamily,
          ...(tok.srcFont ? { srcFontFamily: tok.srcFont } : {}),
          fontSizePx: tok.style.fontSizePx,
          color: tok.color,
          bold: false,
          italic: false,
          underline: false,
          widthPx: eq.widthPx,
          image: eq.image,
          ascentPx: eq.ascentPx,
          equation: { descentPx: eq.descentPx, xml: tok.eqXml ?? '' },
          srcRunIdx: tok.srcRun,
        },
        eq.ascentPx + eq.descentPx,
      )
      tallest = Math.max(tallest, eq.widthPx)
    }

    const hasText = p.runs.some((r) => r.text.trim())
    const bulletType = p.bullet?.type
    const num = autoNum.next(p, hasText)
    if (hasText && isBulletKind(bulletType) && p.runs[0]) {
      // Picture bullets have no vertical-text form: a dot stands in
      const { text: glyph, style } = bulletGlyph(p, num, scale, fontScale, metrics)
      const numbered = bulletType === 'number'
      pushCell(
        {
          text: '',
          style,
          color: p.bullet?.color ?? p.runs[0].color ?? '#000000',
          underline: false,
          ls: 0,
          breakable: false,
          isSpace: false,
          srcRun: 0,
        },
        glyph,
        {
          isBullet: true,
          ...(numbered ? { numType: p.bullet?.numType ?? 'arabicPeriod' } : {}),
          ...(numbered && p.bullet?.startAt != null ? { startAt: p.bullet.startAt } : {}),
        },
      )
    }

    const tokens = tokenizeParagraph(p, scale, fontScale, metrics).map((tok) =>
      substituteStyle(tok, metrics),
    )
    const heightOf = (tok: Token): number =>
      tok.eq
        ? tok.eq.ascentPx + tok.eq.descentPx
        : (cellOf(tok.style).step + tok.ls) * graphemes(tok.text).length
    let wordStop = 0
    for (const [i, tok] of tokens.entries()) {
      if (tok.isBreak) {
        finishCol(tok.srcRun)
        continue
      }
      if (wrap && !tok.isSpace && i >= wordStop) {
        // Words go to the next column whole, as they go to the next line of level text
        wordStop = wordEnd(tokens, i, p)
        const word = tokens.slice(i, wordStop).filter((t) => !t.isSpace)
        if (cur.length && curH + word.reduce((sum, t) => sum + heightOf(t), 0) > room) finishCol()
      }
      if (tok.eq) pushEquation(tok)
      else for (const g of graphemes(tok.text)) pushCell(tok, g)
    }
    if (cur.length || !paraCols.length) finishCol()

    paraCols[0]!.paraStart = true
    const single = paraCols[0]!.step
    paraCols[0]!.gapBefore =
      ptToPx(p.spaceBefore ?? 0, scale) + (p.spaceBeforePct ? single * (p.spaceBeforePct / 100) : 0)
    paraCols[paraCols.length - 1]!.gapAfter =
      ptToPx(p.spaceAfter ?? 0, scale) + (p.spaceAfterPct ? single * (p.spaceAfterPct / 100) : 0)
    cols.push(...paraCols)
  }

  const contentW = cols.reduce((a, c) => a + c.gapBefore + widthOf(c) + c.gapAfter, 0)
  const anchor = body.anchor ?? 'top'
  const extraW = availWidth - contentW
  let xFlow = anchor === 'middle' ? extraW / 2 : anchor === 'bottom' ? extraW : 0
  let contentHeight = 0
  const lines: TextLine[] = cols.map((c) => {
    const { align } = c.para
    const along = xFlow + c.gapBefore + c.step / 2
    const middle = vert === 'wordArtVertRtl' ? availWidth - along : along
    xFlow += c.gapBefore + widthOf(c) + c.gapAfter
    // Paragraph alignment acts down the column: ctr centers, r hugs the bottom (justify treated as left)
    const dy =
      align === 'center'
        ? (availHeight - c.usedH) / 2
        : align === 'right'
          ? availHeight - c.usedH
          : 0
    contentHeight = Math.max(contentHeight, dy + c.usedH)
    return {
      runs: c.runs.map((r) => ({ ...r, x: middle - r.widthPx / 2, baselineY: r.baselineY + dy })),
      top: dy,
      height: c.usedH,
      paraStart: c.paraStart,
      ...(c.softBreakAfter != null ? { softBreakAfter: c.softBreakAfter } : {}),
      ...(align ? { align } : {}),
      ...(paraBaseRtl(c.para) ? { rtl: true } : {}),
    }
  })

  return {
    lines,
    insets,
    anchor,
    fontScale,
    ...(lnSpcReduction ? { lnSpcReduction } : {}),
    contentHeight,
    stackedPx: contentW,
    wrap,
    vert,
  }
}

/** Whether a run's own language is East Asian: its alternate one says nothing about spacing. */
const isEaTagged = (run: TextRun | undefined): boolean =>
  run?.lang ? /^(?:ja|ko|zh)\b/i.test(run.lang) : !!run?.eaLang && run.eaLang !== 'none'

/** Paragraph horizontal alignment → line x offset (center/right; justify treated as left for now). */
function alignOffset(align: Paragraph['align'], availWidth: number, lineWidth: number): number {
  if (align === 'center') return (availWidth - lineWidth) / 2
  if (align === 'right') return availWidth - lineWidth
  return 0
}

function layoutAll(
  body: TextBody,
  availWidth: number,
  wrap: boolean,
  metrics: FontMetricsProvider,
  scale: number,
  fontScale: number,
  lnSpcRed: number,
  trimEdgeSpacing?: boolean,
  media?: MediaResolver,
): { lines: TextLine[]; contentHeight: number; inkBottom?: number } {
  const outLines: TextLine[] = []
  // Glyph-extent bottom (last baseline + descent): PowerPoint sizes auto table rows by ink,
  // not by line-box sum (18pt probe: lnSpc 115% single-line row = 0.7333x box + descent)
  let inkBottom = 0
  let y = 0
  const autoNum = new AutoNumCounter()
  for (const [pIdx, p] of body.paragraphs.entries()) {
    // Indent and bullets (body lines start at marL; the bullet
    // draws at marL+indent, negative indent = hanging indent; without a bullet the
    // first line starts at marL+indent). When no layer of the style chain defines
    // marL, PowerPoint's built-in default indents each level by 0.5" (457200 EMU).
    const marLPx = emuToPx(p.marL ?? (p.level ? p.level * 457200 : 0), scale)
    const indentPx = emuToPx(p.indent ?? 0, scale)
    const hasText = p.runs.some((r) => r.text.trim())
    const bulletType = p.bullet?.type
    const hasBullet = hasText && isBulletKind(bulletType)
    const num = autoNum.next(p, hasText)
    // Picture bullet without a resolvable image (media not loaded) falls back to the dot
    const bulletImage =
      hasBullet && bulletType === 'blip' && p.bullet?.mediaRef
        ? media?.(p.bullet.mediaRef)
        : undefined
    const bullet = hasBullet ? bulletGlyph(p, num, scale, fontScale, metrics) : undefined
    const bulletText = bulletImage ? '' : (bullet?.text ?? '')

    const textX = marLPx
    const marRPx = emuToPx(p.marR ?? 0, scale)
    const avail = Math.max(availWidth - textX - marRPx, 1)
    // RTL base direction mirrors the paragraph box (PowerPoint semantics, probe-measured):
    // marL/indent measure from the RIGHT edge, the bullet glyph hangs on the right, and the
    // default alignment is right. Explicit algn values stay physical (l = left edge).
    const mirror = paraBaseRtl(p)
    // Affects layout only, not written back to TextLine.align (an editor commit would
    // store it as an explicit value)
    const align = p.align ?? (mirror ? ('right' as const) : undefined)
    // Bullet glyph style/advance (drawn on the first line only). PowerPoint reserves
    // the glyph's advance like a tab stop: body text can never start before the glyph
    // ends, even when the glyph is wider than the hanging indent (-indent).
    const bulletSt = bullet?.style
    let bulletW = 0
    let bulletImgH = 0
    if (bulletSt) {
      // Picture bullets stand on the baseline about cap-height tall (PowerPoint sizes them to
      // the text, real decks fit them inside a hanging indent smaller than the em), keeping their aspect
      if (bulletImage) {
        bulletImgH = bulletSt.fontSizePx * 0.75
        bulletW = bulletImgH * imageAspect(bulletImage)
      } else bulletW = typesetWidth(bulletText, bulletSt, metrics)
    }
    const bulletX = Math.max(marLPx + indentPx, 0)
    // Glyph wider than the hanging indent: the first line's text start shifts right by
    // this much, so the first line must also wrap that much earlier
    const bulletOverflowPx = hasBullet ? Math.max(bulletX + bulletW - textX, 0) : 0
    // The first line's x shift: bullet-overflow push, or the first-line indent itself —
    // it consumes (negative: adds) that much of the first line's wrap budget
    // Without a bullet a hanging indent cannot pull the first line left of the inset
    // (PowerPoint's ruler clamps marL+indent at 0; prod deck: marL 0 / indent -0.44in)
    const firstLineDx = hasBullet ? bulletOverflowPx : Math.max(indentPx, -marLPx)
    const laid = layoutParagraph(p, avail, wrap, metrics, scale, fontScale, lnSpcRed, firstLineDx, {
      stops: (p.tabStops ?? [])
        .map((t) => ({ px: emuToPx(t.pos, scale), align: TAB_ALIGN[t.algn ?? ''] ?? 'left' }))
        .sort((a, b) => a.px - b.px),
      defaultPx: Math.max(emuToPx(p.defTabSz ?? 914400, scale), 1),
      originPx: textX,
    })
    // Space before/after: spcPts is absolute pt; spcPct is a percentage of the paragraph's single line height (100 = one line).
    // PowerPoint ignores space-before on a text frame's FIRST paragraph in every body
    // (0047 measured: defaultTextStyle spcBef 50% shifted no first line), not just table cells.
    const singleH = laid[0]?.singleH ?? 0
    if (pIdx !== 0)
      y +=
        ptToPx(p.spaceBefore ?? 0, scale) +
        (p.spaceBeforePct ? singleH * (p.spaceBeforePct / 100) : 0)
    const paraFirstLine = outLines.length
    laid.forEach((ln, li) => {
      const baseline = y + (ln.leadAbove ?? 0) + ln.ascent
      inkBottom = Math.max(inkBottom, baseline + ln.descent)
      const lineWidth = ln.runs.reduce((acc, r) => Math.max(acc, r.x + r.widthPx), 0)
      // Without a bullet the first line adds indent (positive or negative, clamped at the
      // inset); with a bullet the body starts at marL, pushed right when the glyph
      // overflows the hanging indent
      const firstShift = !hasBullet && li === 0 ? firstLineDx : 0
      const bulletShift = li === 0 ? bulletOverflowPx : 0
      // Every line of a justified paragraph fills the width but the last, one that ends at a break
      // (<a:br/>) as well; distributed text fills it on its last line too. Bidi lines open every
      // letter: their pieces are in visual order.
      let lineRuns = ln.runs
      const everyLetter = p.justifyKind === 'dist' || ln.runs.some((r) => r.rtl)
      if (
        align === 'justify' &&
        wrap &&
        (p.justifyKind === 'dist' || li < laid.length - 1) &&
        !ln.runs.some((r) => r.equation)
      ) {
        const extra = avail - firstShift - bulletShift - lineWidth
        lineRuns = justifyLine(
          ln.runs,
          extra,
          (r) => everyLetter || (!p.justifyKind && isEaTagged(p.runs[r.srcRunIdx ?? -1])),
          metrics,
        )
        // With nothing to open, a line stands in the middle: a letter that is distributed over it,
        // an English word before a break
        const alone = p.justifyKind === 'dist' || ln.softBreakAfter != null
        if (alone && lineRuns === ln.runs && extra > 0)
          lineRuns = ln.runs.map((r) => ({ ...r, x: r.x + extra / 2 }))
      }
      // Center/right alignment counts the overflow push so the text stays inside the box,
      // and the first line aligns within its own (indent-shifted) span: a right-aligned
      // hanging indent keeps that line flush right like PowerPoint
      const off = alignOffset(align, avail - firstShift, lineWidth + bulletShift)
      let dx = textX + firstShift + bulletShift + off
      // Mirrored box: the body's right boundary sits marL (+ first-line shifts) from the
      // right edge; every line lives inside [0, rightEdge]. Spread justified lines fill
      // that whole span (the spread width already equals it), unspread ones (paragraph-
      // final, hard breaks) go flush right like PowerPoint.
      const rightEdge = availWidth - textX - firstShift - bulletShift
      const mirrorSpread = mirror && align === 'justify' && lineRuns !== ln.runs
      if (mirror) {
        // Mirrored: marL measures from the right edge, marR from the left
        dx =
          mirrorSpread || align === 'left'
            ? marRPx
            : align === 'center'
              ? marRPx + (rightEdge - marRPx - lineWidth) / 2
              : rightEdge - lineWidth
      }
      const runs = lineRuns.map((r) => ({
        ...r,
        x: r.x + dx,
        baselineY: baseline - (r.baselineShiftPx ?? 0),
      }))
      if (hasBullet && li === 0) {
        const st = bulletSt!
        // Mirrored: the glyph keeps its reserved advance but on the right of the body text
        // (right edge at availWidth - bulletX when the line is flush right); numbered
        // glyphs render with an RTL base so "1." displays as ".1" like PowerPoint
        const bx = mirror
          ? dx + (mirrorSpread ? rightEdge : lineWidth) + (textX + bulletShift - bulletX - bulletW)
          : bulletX + off
        runs.unshift({
          text: bulletText,
          x: bx,
          ...(mirror ? { rtl: true } : {}),
          baselineY: baseline,
          fontFamily: metrics.displayFamily?.(st, bulletText) ?? st.fontFamily,
          fontSizePx: st.fontSizePx,
          color: p.bullet?.color ?? p.runs[0]?.color ?? '#000000',
          bold: st.bold,
          italic: false,
          underline: false,
          widthPx: bulletW,
          isBullet: true,
          ...(bulletType === 'number' ? { numType: p.bullet?.numType ?? 'arabicPeriod' } : {}),
          ...(bulletType === 'number' && p.bullet?.startAt != null
            ? { startAt: p.bullet.startAt }
            : {}),
          ...(bulletImage ? { image: bulletImage } : {}),
          ...(p.bullet?.color ? {} : gradientOf(p.runs[0])),
          ascentPx: bulletImage ? bulletImgH : metrics.metrics(st).ascent,
        })
      }
      spanLine(runs, baseline + ln.descent - ln.singleH, ln.singleH)
      outLines.push({
        runs,
        top: y,
        height: ln.height,
        ...(ln.leadAbove ? { leadAbove: ln.leadAbove } : {}),
        paraStart: li === 0,
        ...(ln.trailingSpace ? { trailingSpace: true } : {}),
        ...(ln.trailingText ? { trailingText: ln.trailingText } : {}),
        ...(ln.trailingRuns ? { trailingRuns: ln.trailingRuns } : {}),
        ...(ln.softBreakAfter != null ? { softBreakAfter: ln.softBreakAfter } : {}),
        ...(p.align ? { align: p.align } : {}),
        ...(paraBaseRtl(p) ? { rtl: true } : {}),
        ...(p.level ? { level: p.level } : {}),
        ...(marLPx ? { marLPx } : {}),
        ...(marRPx ? { marRPx } : {}),
        ...(indentPx ? { indentPx } : {}),
        ...(li === 0 ? { para: paraFormatOf(p) } : {}),
      })
      y += ln.height
    })
    attachRunSource(p, outLines.slice(paraFirstLine), scale)
    if (!(trimEdgeSpacing && pIdx === body.paragraphs.length - 1))
      y +=
        ptToPx(p.spaceAfter ?? 0, scale) + (p.spaceAfterPct ? singleH * (p.spaceAfterPct / 100) : 0)
  }
  return { lines: outLines, contentHeight: y, inkBottom }
}
