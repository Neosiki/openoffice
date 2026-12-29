/** The page of notes and handouts, as its master lays it out: for the Notes Page view and the printout. */
import type { NotesPageFrames, NotesPageText } from './ipc'

const EMU_PER_INCH = 914400

export interface Rect {
  x: number
  y: number
  w: number
  h: number
}

export interface NotesPageLayout {
  /** px (or whatever the room is given in) to an inch of the page */
  scale: number
  w: number
  h: number
  /** the slide, fitted in its place on the page; null when the master has none */
  slide: Rect | null
  notes: Rect | null
}

/** The page fitted into the room there is, with what the master puts on it */
export function notesPageLayout(
  room: { w: number; h: number },
  slideRatio: number,
  { page, slideImage, body }: NotesPageFrames,
): NotesPageLayout {
  const inch = Math.min(room.w / page.cx, room.h / page.cy)
  const place = (b: { x: number; y: number; cx: number; cy: number }): Rect => ({
    x: b.x * inch,
    y: b.y * inch,
    w: b.cx * inch,
    h: b.cy * inch,
  })
  let slide = slideImage ? place(slideImage) : null
  if (slide) {
    const w = Math.min(slide.w, slide.h * slideRatio)
    const h = w / slideRatio
    slide = { x: slide.x + (slide.w - w) / 2, y: slide.y + (slide.h - h) / 2, w, h }
  }
  return {
    scale: inch * EMU_PER_INCH,
    w: page.cx * inch,
    h: page.cy * inch,
    slide,
    notes: body ? place(body) : null,
  }
}

const FLEX = { l: 'flex-start', t: 'flex-start', ctr: 'center', r: 'flex-end', b: 'flex-end' }
const ALIGN = { l: 'left', ctr: 'center', r: 'right' } as const

/** A header, date, footer or page number on its page, in CSS; `scale` is that of the layout */
export function pageTextStyle(
  text: NotesPageText,
  page: { cx: number; cy: number },
  scale: number,
  unit: 'px' | 'in',
) {
  const percent = (part: number, whole: number) => `${Math.round((part / whole) * 1e4) / 100}%`
  return {
    left: percent(text.box.x, page.cx),
    top: percent(text.box.y, page.cy),
    width: percent(text.box.cx, page.cx),
    height: percent(text.box.cy, page.cy),
    fontSize: `${Math.round((text.sizePt / 72) * scale * 1e4) / 1e4}${unit}`,
    justifyContent: FLEX[text.align],
    alignItems: FLEX[text.anchor],
    textAlign: ALIGN[text.align],
  }
}
