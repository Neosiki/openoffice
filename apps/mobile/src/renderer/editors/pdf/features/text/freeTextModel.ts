// Pure rules of the annotation text box (spec S9, S12, S13): what [Text box] writes on empty
// page area is a FreeText annotation (a `freetext` drawing), not page text. A box typed in this
// session or saved in the file can be reopened to move it, widen it and change its text and
// style; emptying it deletes it. The layout (padding, line height, wrapping) is the PC's
// (apps/pdf/src/renderer/ink/ink-text.ts), which follows the save's writer
// (apps/pdf/src/main/freetext-annot.ts); only the measuring face is the phone's app font.
// No React here; useTextFeature.tsx owns the state and TextPageLayer.tsx draws it.
import { viewToPdf, type PageGeom } from '../../../../../../../pdf/src/renderer/annotations'
import { hexTo255, rgb255ToHex } from '../../../../../../../pdf/src/renderer/color-presets'
import type { LocalDrawing } from '../../../../../../../pdf/src/renderer/DrawLayer'
import type {
  LocalAnnotDelete,
  LocalAnnotMove,
} from '../../../../../../../pdf/src/renderer/edit-state'
import {
  FREETEXT_LINE_HEIGHT,
  FREETEXT_PADDING,
  buildFreeText,
  freeTextBox,
  freeTextBoxWithWidth,
  freeTextLines,
  freeTextViewBox,
  type FreeTextDrawing,
  type TextMeasure,
} from '../../../../../../../pdf/src/renderer/ink/ink-text'
import {
  editTextBoxOps,
  moveTextBoxOps,
  textBoxesOnPage,
  type TextBoxEdit,
  type TextBoxItem,
  type TextBoxStyle,
} from '../../../../../../../pdf/src/renderer/ink/ink-textbox'
import type { SavedFreeTextRead } from '../../../../../../../pdf/src/shared/saved-annots'
import { DEFAULT_TEXT_FONT, fontCss, isTextFontId, type TextFontId } from './textModel'

export {
  FREETEXT_LINE_HEIGHT,
  FREETEXT_PADDING,
  editTextBoxOps,
  freeTextLines,
  freeTextViewBox,
  moveTextBoxOps,
  type FreeTextDrawing,
  type TextBoxEdit,
  type TextBoxItem,
  type TextBoxStyle,
}

/** Narrowest box a width drag leaves, in points (the PC's MIN_TEXT_BOX_WIDTH). */
export const MIN_FREETEXT_WIDTH = 16

/** A new annotation text box, or one reopened (`target`). */
export interface FreeTextDraft {
  readonly kind: 'freetext'
  readonly pageIndex: number
  /** Top-left corner of the box, page view units at 100% (the box stands upright on screen). */
  readonly at: [number, number]
  readonly value: string
  readonly fontSize: number
  /** CSS hex. */
  readonly color: string
  readonly font: TextFontId
  readonly bold: boolean
  /**
   * The box width in points: a reopened box keeps its own, a width drag sets it. Absent on a new
   * box until it is dragged: the box then fits its longest line.
   */
  readonly widthPt?: number
  /** The box being changed; absent for a new one. */
  readonly target?: TextBoxItem
}

export type FreeTextStyle = Pick<FreeTextDraft, 'fontSize' | 'color' | 'font' | 'bold'>

/** CSS hex → the drawing's 0..1 color. */
export const hexToUnitRgb = (hex: string): [number, number, number] => {
  const [r, g, b] = hexTo255(hex)
  return [r / 255, g / 255, b / 255]
}

/** The drawing's 0..1 color → CSS hex. */
export const unitRgbToHex = (c: readonly number[]): string =>
  rgb255ToHex([(c[0] ?? 0) * 255, (c[1] ?? 0) * 255, (c[2] ?? 0) * 255])

/** A new box whose top-left corner is the tap. */
export function freeTextDraftAt(
  pageIndex: number,
  vx: number,
  vy: number,
  style: FreeTextStyle,
): FreeTextDraft {
  return { kind: 'freetext', pageIndex, at: [vx, vy], value: '', ...style }
}

/** Reopen a box as it shows now: its place, width, text and style. */
export function freeTextDraftOf(item: TextBoxItem, geom: PageGeom): FreeTextDraft {
  const box = freeTextViewBox(item.rect, geom)
  return {
    kind: 'freetext',
    pageIndex: item.pageIndex,
    at: [box.x, box.y],
    value: item.text,
    fontSize: item.style.fontSize,
    color: unitRgbToHex(item.style.color),
    font: isTextFontId(item.style.font) ? item.style.font : DEFAULT_TEXT_FONT,
    bold: item.style.bold,
    widthPt: box.widthPt,
    target: item,
  }
}

export const freeTextStyleOf = (d: FreeTextDraft): TextBoxStyle => ({
  font: d.font,
  fontSize: d.fontSize,
  bold: d.bold,
  color: hexToUnitRgb(d.color),
})

const measureCtx: { ctx: CanvasRenderingContext2D | null } = { ctx: null }

/**
 * Text width in points for a box style, measured in the phone's app font (the face the save
 * embeds for these ids); a rough guess where there is no 2D canvas.
 */
export function freeTextMeasure(font: TextFontId, bold: boolean, fontSize: number): TextMeasure {
  if (!measureCtx.ctx && typeof document !== 'undefined') {
    try {
      measureCtx.ctx = document.createElement('canvas').getContext('2d')
    } catch {
      measureCtx.ctx = null
    }
  }
  const ctx = measureCtx.ctx
  if (!ctx) return (s) => [...s].length * fontSize * 0.6
  const spec = `${bold ? 'bold ' : ''}${fontSize}px ${fontCss(font) ?? 'sans-serif'}`
  return (s) => {
    ctx.font = spec
    return ctx.measureText(s).width
  }
}

const measureOf = (d: FreeTextDraft): TextMeasure => freeTextMeasure(d.font, d.bold, d.fontSize)

/** The box (PDF user space) the draft commits to. */
export function freeTextRectOf(d: FreeTextDraft, geom: PageGeom): [number, number, number, number] {
  const text = d.value.replace(/\r\n?/g, '\n').trimEnd()
  const measure = measureOf(d)
  if (d.widthPt === undefined)
    return freeTextBox({
      at: d.at,
      lineWidths: text.split('\n').map(measure),
      fontSize: d.fontSize,
      geom,
    })
  return freeTextBoxWithWidth({
    at: d.at,
    width: d.widthPt,
    lineCount: freeTextLines(text, d.widthPt, measure).length,
    fontSize: d.fontSize,
    geom,
  })
}

/** The width in points the draft's box has now (fitted to the text when it has none of its own). */
export function freeTextWidthOf(d: FreeTextDraft, geom: PageGeom): number {
  return d.widthPt ?? freeTextViewBox(freeTextRectOf(d, geom), geom).widthPt
}

/** The `freetext` drawing of a new box; null when it holds only whitespace. */
export function newFreeTextDrawing(d: FreeTextDraft, geom: PageGeom): FreeTextDrawing | null {
  return buildFreeText({
    pageIndex: d.pageIndex,
    text: d.value,
    rect: freeTextRectOf(d, geom),
    fontSize: d.fontSize,
    color: hexToUnitRgb(d.color),
    bold: d.bold,
    font: d.font,
  })
}

const sameStyle = (a: TextBoxStyle, b: TextBoxStyle): boolean =>
  a.font === b.font &&
  a.fontSize === b.fontSize &&
  a.bold === b.bold &&
  a.color.every((v, i) => Math.abs(v - (b.color[i] ?? 0)) < 0.5 / 255)

/** A reopened box whose text, style and width are all as they were. */
export function freeTextDraftUnchanged(d: FreeTextDraft, geom: PageGeom): boolean {
  const target = d.target
  if (!target) return false
  const width = freeTextViewBox(target.rect, geom).widthPt
  return (
    d.value === target.text &&
    sameStyle(freeTextStyleOf(d), target.style) &&
    (d.widthPt === undefined || Math.abs(d.widthPt - width) < 0.01)
  )
}

/** The change a reopened box's draft makes (empty text deletes the box). */
export function freeTextEditOf(d: FreeTextDraft, geom: PageGeom): TextBoxEdit {
  return editTextBoxOps(d.target!, {
    text: d.value,
    rect: freeTextRectOf(d, geom),
    style: freeTextStyleOf(d),
  })
}

/** The text boxes of a page as they show now: pending ones and the saved ones left in place. */
export function freeTextBoxesOn(
  pageIndex: number,
  edits: {
    readonly drawings: readonly LocalDrawing[]
    readonly annotDeletes: readonly LocalAnnotDelete[]
    readonly annotMoves?: readonly LocalAnnotMove[]
  },
  saved: readonly SavedFreeTextRead[],
): TextBoxItem[] {
  return textBoxesOnPage({
    pageIndex,
    drawings: edits.drawings,
    savedAnnots: saved,
    annotDeletes: edits.annotDeletes,
    annotMoves: edits.annotMoves ?? [],
  })
}

/** The PDF-space shift of a drag of (dx, dy) CSS px on a page drawn at `scale` (PC App.tsx). */
export function dragToPdf(geom: PageGeom, scale: number, dx: number, dy: number): [number, number] {
  const [ax, ay] = viewToPdf(geom, 0, 0)
  const [bx, by] = viewToPdf(geom, dx / scale, dy / scale)
  return [bx - ax, by - ay]
}
