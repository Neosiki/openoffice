/**
 * The layout model of a slide infographic: shapes in canvas px, text
 * measured at a type tier, and the conversion of each shape into the body of
 * an `apply_ops` `addElement` op (EMU geometry, paragraphs of runs).
 */
import { contrastRatio, LARGE_TEXT_CONTRAST, mix, READABLE_CONTRAST, readableOn } from './color'
import { wrapSlideText, type MeasureSlideText } from './text'

/** Text sizes in pt of one attempt; every one is at least 14 (decision 0222). */
export interface TypeTier {
  title: number
  label: number
  value: number
  /** Headline numbers of KPI cards and the achievement rate. */
  big: number
  body: number
  note: number
}

/** The smallest size any text of an infographic may have. */
export const MIN_TEXT_PT = 14

/** Largest first; the last tier sets every text at 14pt. */
export const TYPE_TIERS: readonly TypeTier[] = [
  { title: 28, label: 20, value: 24, big: 40, body: 18, note: 14 },
  { title: 24, label: 18, value: 20, big: 32, body: 16, note: 14 },
  { title: 20, label: 16, value: 18, big: 24, body: 14, note: 14 },
  { title: 16, label: 14, value: 16, big: 18, body: 14, note: 14 },
  { title: 14, label: 14, value: 14, big: 14, body: 14, note: 14 },
]

/** Line height as a multiple of the font size; above PowerPoint's single spacing for CJK fonts. */
export const LINE_FACTOR = 1.3
/** Space before every paragraph after the first, in pt. */
export const PARAGRAPH_SPACE_PT = 4

export type Align = 'start' | 'center' | 'end'

export interface Run {
  text: string
  color: string
  bold: boolean
}

export interface Para {
  runs: Run[]
  size: number
  bold: boolean
  font: string
  align: Align
}

/** A shape in canvas px. Lines have a zero width or height. */
export interface Shape {
  kind: string
  x: number
  y: number
  w: number
  h: number
  paras?: Para[]
  fill?: string
  stroke?: { color: string; widthPt: number }
  anchor?: 't' | 'ctr' | 'b'
  /** Text inset on every side, px. */
  inset?: number
  adjustments?: Record<string, number>
}

export interface Block {
  height: number
  shapes: Shape[]
}

/** The content does not fit the width it was given (a column is narrower than one character). */
export class NoRoom extends Error {}

/** What every layout needs: the tier, units, fonts and colors. */
export interface Kit {
  tier: TypeTier
  /** Canvas px per pt: 12700 / emuPerPx. */
  pt: number
  measure: MeasureSlideText
  titleFont: string
  bodyFont: string
  /** Text color readable on the slide background. */
  dark: string
  background: string
  palette: readonly string[]
}

/** The palette color of item `i`, cycling. */
export function accent(kit: Kit, i: number): string {
  return kit.palette[i % kit.palette.length]!
}

/** A light fill made from an accent. */
export function tint(color: string, amount = 0.86): string {
  return mix(color, '#FFFFFF', amount)
}

/** A neutral rule color between the text and the background. */
export function ruleColor(kit: Kit): string {
  return mix(kit.dark, kit.background, 0.65)
}

/**
 * Text color for text set on `fill`: the preferred color when it reads, then
 * the deck's text color, then (a dark deck's light tints) the slide
 * background, else black or white.
 */
export function textOn(kit: Kit, fill: string, preferred = kit.dark): string {
  // readableOn ends in black only when neither the deck text nor white reads;
  // a dark deck's own background is the better dark ink there
  const ink = readableOn(fill, preferred, kit.dark)
  if (ink !== '#000000' || [preferred, kit.dark].includes('#000000')) return ink
  return contrastRatio(fill, kit.background) >= READABLE_CONTRAST ? kit.background : ink
}

/**
 * One text color for bold labels that stand side by side on different fills:
 * of the colors each fill would take, the one that reads best on the fill it
 * suits least. Labels are bold and at least 14pt, so 3:1 is enough (WCAG large
 * text); null when no color reads on all of them.
 */
export function sharedTextOn(kit: Kit, fills: readonly string[]): string | null {
  const worst = (ink: string) => Math.min(...fills.map((fill) => contrastRatio(fill, ink)))
  const best = fills
    .map((fill) => textOn(kit, fill))
    .reduce((a, b) => (worst(b) > worst(a) ? b : a))
  return worst(best) >= LARGE_TEXT_CONTRAST ? best : null
}

export interface ParaStyle {
  size: number
  color: string
  bold?: boolean
  font?: string
  align?: Align
}

/** One paragraph per line of `text`; none for an empty text. */
export function paras(kit: Kit, text: string, style: ParaStyle, prefix?: Run): Para[] {
  if (!text) return []
  return text.split('\n').map((line, i) => ({
    runs: [
      ...(prefix && i === 0 ? [prefix] : []),
      { text: line, color: style.color, bold: style.bold ?? false },
    ],
    size: style.size,
    bold: style.bold ?? false,
    font: style.font ?? kit.bodyFont,
    align: style.align ?? 'start',
  }))
}

function paraLines(kit: Kit, para: Para, widthPx: number): number {
  const text = para.runs.map((run) => run.text).join('')
  const { lines, fits } = wrapSlideText(text, widthPx / kit.pt, (part) =>
    kit.measure(part, para.size, para.font, para.bold),
  )
  if (!fits) throw new NoRoom(`"${text}" does not fit a ${Math.round(widthPx)}px column`)
  return lines.length
}

/** Height in px of paragraphs set in a column `widthPx` wide. */
export function parasHeight(kit: Kit, list: readonly Para[], widthPx: number): number {
  let height = 0
  list.forEach((para, i) => {
    height += paraLines(kit, para, widthPx) * para.size * LINE_FACTOR * kit.pt
    if (i > 0) height += PARAGRAPH_SPACE_PT * kit.pt
  })
  return height
}

/** A text box (or a text-bearing shape) sized to its text. */
export function textShape(
  kit: Kit,
  x: number,
  y: number,
  w: number,
  list: Para[],
  extra: Partial<Shape> = {},
): Shape {
  const inset = extra.inset ?? 0
  const h = parasHeight(kit, list, w - 2 * inset) + 2 * inset
  return { kind: 'textbox', x, y, w, h, anchor: 't', ...extra, inset, paras: list }
}

/** Moves a shape's top so it fills `height` with its text centered, keeping text boxes their own height. */
export function centeredIn(shape: Shape, top: number, height: number): Shape {
  return { ...shape, y: top + (height - shape.h) / 2 }
}

/** Tries layouts in order: the first no taller than `maxH`, else the lowest; NoRoom when none lays out. */
export function pickLayout(options: ReadonlyArray<() => Block>, maxH: number): Block {
  let best: Block | null = null
  let lastError: unknown = null
  for (const build of options) {
    let block: Block
    try {
      block = build()
    } catch (error) {
      if (!(error instanceof NoRoom)) throw error
      lastError = error
      continue
    }
    if (block.height <= maxH) return block
    if (!best || block.height < best.height) best = block
  }
  if (best) return best
  throw lastError instanceof NoRoom ? lastError : new NoRoom('no layout fits the width')
}

// ---------------------------------------------------------------- op bodies

export interface EmuRect {
  x: number
  y: number
  cx: number
  cy: number
}

export interface InfographicRunBody {
  text: string
  /** pt */
  fontSize: number
  bold: boolean
  color: string
  fontFamily: string
}

export interface InfographicParagraphBody {
  runs: InfographicRunBody[]
  align: 'left' | 'center' | 'right'
  /** Right-to-left base direction, for Arabic and Hebrew decks. */
  rtl?: boolean
  spaceBeforePt?: number
}

/** The body of an `apply_ops` `addElement` op, without `op` and `target`. */
export interface InfographicElementBody {
  kind: string
  offset: EmuRect
  paragraphs?: InfographicParagraphBody[]
  fill?: string
  stroke?: { color: string; widthEmu: number }
  bodyPr?: {
    wrap: 'square'
    anchor: 't' | 'ctr' | 'b'
    insetsEmu: { l: number; t: number; r: number; b: number }
  }
  adjustments?: Record<string, number>
}

const EMU_PER_PT = 12700

function alignOf(align: Align, rtl: boolean): InfographicParagraphBody['align'] {
  if (align === 'center') return 'center'
  return (align === 'start') !== rtl ? 'left' : 'right'
}

export function emuRect(x: number, y: number, w: number, h: number, emuPerPx: number): EmuRect {
  return {
    x: Math.round(x * emuPerPx),
    y: Math.round(y * emuPerPx),
    cx: Math.max(0, Math.round(w * emuPerPx)),
    cy: Math.max(0, Math.round(h * emuPerPx)),
  }
}

export function toElementBody(
  shape: Shape,
  emuPerPx: number,
  rtl: boolean,
): InfographicElementBody {
  const body: InfographicElementBody = {
    kind: shape.kind,
    offset: emuRect(shape.x, shape.y, shape.w, shape.h, emuPerPx),
  }
  if (shape.paras?.length) {
    body.paragraphs = shape.paras.map((para, i) => ({
      runs: para.runs.map((run) => ({
        text: run.text,
        fontSize: para.size,
        bold: run.bold,
        color: run.color,
        fontFamily: para.font,
      })),
      align: alignOf(para.align, rtl),
      ...(rtl ? { rtl: true } : {}),
      ...(i > 0 ? { spaceBeforePt: PARAGRAPH_SPACE_PT } : {}),
    }))
    const inset = Math.round((shape.inset ?? 0) * emuPerPx)
    body.bodyPr = {
      wrap: 'square',
      anchor: shape.anchor ?? 't',
      insetsEmu: { l: inset, t: inset, r: inset, b: inset },
    }
  }
  if (shape.fill) body.fill = shape.fill
  if (shape.stroke)
    body.stroke = {
      color: shape.stroke.color,
      widthEmu: Math.round(shape.stroke.widthPt * EMU_PER_PT),
    }
  if (shape.adjustments) body.adjustments = { ...shape.adjustments }
  return body
}
