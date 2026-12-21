/**
 * The PC [Annotation text box] (spec S9, S14): typed text saved as a FreeText
 * annotation, apart from [Add text], which still writes page text. The box is laid
 * out upright on the screen; on a rotated page the save turns its appearance to
 * match (freetext-annot.ts).
 */
import { viewToPdf } from '../annotations'
import type { PageGeom } from '../annotations'
import type { DrawingInput, FreeTextFontId } from '../../shared/ipc'

export type FreeTextDrawing = Extract<DrawingInput, { kind: 'freetext' }>

/** Inner padding and line height of the saved appearance (freetext-annot.ts) */
export const FREETEXT_PADDING = 2
export const FREETEXT_LINE_HEIGHT = 1.2

/** Room for the save's own font metrics, which differ a little from the browser's */
const WIDTH_SLACK = 1.08

/**
 * The box (PDF user space) for text whose top-left sits at `at` (view units at 100%),
 * given each line's measured width at `fontSize` points.
 */
export function freeTextBox({
  at,
  lineWidths,
  fontSize,
  geom,
}: {
  at: [number, number]
  lineWidths: readonly number[]
  fontSize: number
  geom: PageGeom
}): [number, number, number, number] {
  const unit = geom.userUnit ?? 1
  const widest = Math.max(fontSize, ...lineWidths)
  const w = (widest * WIDTH_SLACK + FREETEXT_PADDING * 2 + 2) * unit
  const h =
    (Math.max(1, lineWidths.length) * fontSize * FREETEXT_LINE_HEIGHT + FREETEXT_PADDING * 2) *
    unit
  const [ax, ay] = viewToPdf(geom, at[0], at[1])
  const [bx, by] = viewToPdf(geom, at[0] + w, at[1] + h)
  return [Math.min(ax, bx), Math.min(ay, by), Math.max(ax, bx), Math.max(ay, by)]
}

/** The request's text box; null when the text is only whitespace */
export function buildFreeText(d: {
  pageIndex: number
  text: string
  rect: [number, number, number, number]
  fontSize: number
  color: [number, number, number]
  bold: boolean
  font: FreeTextFontId
}): FreeTextDrawing | null {
  const text = d.text.replace(/\r\n?/g, '\n').trimEnd()
  if (text.trim() === '') return null
  return {
    kind: 'freetext',
    pageIndex: d.pageIndex,
    rect: d.rect,
    text,
    fontSize: d.fontSize,
    color: d.color,
    bold: d.bold,
    font: d.font,
  }
}
