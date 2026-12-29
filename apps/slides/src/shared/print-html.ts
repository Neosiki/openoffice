/**
 * Print page assembly shared by the main process (hidden print window) and the
 * renderer's print-preview pane, so the preview is pixel-identical to the printout.
 * Pure string building — no Electron or DOM imports.
 */

import type { HandoutPages, NotesPageFrames, NotesPageText } from './ipc'
import { notesPageLayout, pageTextStyle, type Rect } from './notes-page'

export type PrintLayout =
  'full' | 'handout2' | 'handout3' | 'handout4' | 'handout6' | 'handout9' | 'notes'
export type PrintOrientation = 'portrait' | 'landscape'

export interface PrintDocOptions {
  /** One image URL per slide, in print order (data: or blob: URLs) */
  srcs: string[]
  /** Slide aspect ratio (width / height); sets the page size of the 'full' layout */
  ratio: number
  layout: PrintLayout
  /** Per-slide speaker notes for the 'notes' layout (same order as srcs) */
  notes?: string[]
  /** The page of the deck's notes master, which the sheet then follows, and the texts around each slide's notes */
  notesPages?: { frames: NotesPageFrames; texts: NotesPageText[][] }
  /** The header, date, footer and page number the handout master puts on each page */
  handoutPages?: HandoutPages
  /** Paper orientation for handouts/notes pages ('full' pages always follow the slide ratio) */
  orientation?: PrintOrientation
  /** Draw a thin border around full-page slides (handout/notes thumbnails are always framed) */
  frame?: boolean
  /** Preview mode: page gaps/shadows + page-number badges instead of a printable document */
  preview?: boolean
}

/** "1,3,5-8" → 0-based slide indices (1-based input over the whole deck); null = invalid */
export function parsePrintRange(text: string, max: number): number[] | null {
  const out = new Set<number>()
  const tokenRe = /\d+\s*[-–—~～〜]\s*\d+|\d+/g
  const parts = text.match(tokenRe) ?? []
  if (parts.length === 0) return null
  if (text.replace(tokenRe, '').replace(/[,，、;；\s]/g, '') !== '') return null
  for (const part of parts) {
    const m = /^(\d+)\s*[-–—~～〜]\s*(\d+)$|^(\d+)$/.exec(part)
    if (!m) return null
    const a = Number(m[1] ?? m[3])
    const b = Number(m[2] ?? m[3])
    if (a < 1 || b > max || a > b) return null
    for (let i = a; i <= b; i++) out.add(i - 1)
  }
  return [...out].sort((x, y) => x - y)
}

/**
 * Resolve the "current slide" print range. The dialog can outlive deck edits
 * (undo/slide delete), so a stale index yields no selection instead of a
 * crash on slides[current].hidden.
 */
export function currentRangeIndices(current: number, slideCount: number): number[] {
  return Number.isInteger(current) && current >= 0 && current < slideCount ? [current] : []
}

/** Slides on a page: the number in the name of a handout layout */
const slidesPerPage = (layout: PrintLayout): number =>
  layout.startsWith('handout') ? Number(layout.slice(7)) : 1

export const printPageCount = (slideCount: number, layout: PrintLayout): number =>
  Math.ceil(slideCount / slidesPerPage(layout))

/** Columns of a handout; three to a page are one column, with lines to write on beside it */
const handoutColumns = (perPage: number, landscape: boolean): number =>
  ({ 2: landscape ? 2 : 1, 4: 2, 6: landscape ? 3 : 2, 9: 3 })[perPage] ?? 1

/** A4 in inches; slide height for the 'full' layout follows the PDF export (7.5in) */
const A4_W = 8.27
const A4_H = 11.69
const SLIDE_H = 7.5

/**
 * Fallback slide ratio (16:9) when layout state carries a corrupt ratio.
 * Ratios come from slide dimensions that can be zeroed by a failed load or
 * NaN/Infinity from a degenerate transform; emitting those into @page yields
 * NaNin/Infinityin/0in and a broken print. Bounds [0.2, 5] keep real formats
 * (4:3, 16:9, 16:10, portrait variants) exact while clamping absurd values.
 */
export const DEFAULT_PRINT_RATIO = 16 / 9
export const MIN_PRINT_RATIO = 0.2
export const MAX_PRINT_RATIO = 5

export function normalizePrintRatio(ratio: number): number {
  if (!Number.isFinite(ratio) || ratio <= 0) return DEFAULT_PRINT_RATIO
  return Math.min(Math.max(ratio, MIN_PRINT_RATIO), MAX_PRINT_RATIO)
}

/** One printed page in inches: the @page box of the print document. */
export interface PrintPageSizeIn {
  widthIn: number
  heightIn: number
}

/**
 * Page size of a layout: full slides follow the slide ratio at 7.5in high,
 * handouts and notes are A4 (turned for landscape).
 */
export function printPageSizeIn(
  ratio: number,
  layout: PrintLayout,
  orientation?: PrintOrientation,
): PrintPageSizeIn {
  if (layout === 'full') {
    return {
      widthIn: Math.round(normalizePrintRatio(ratio) * SLIDE_H * 1000) / 1000,
      heightIn: SLIDE_H,
    }
  }
  return orientation === 'landscape'
    ? { widthIn: A4_H, heightIn: A4_W }
    : { widthIn: A4_W, heightIn: A4_H }
}

/** The print document's pages in points, one entry per printed page. */
export function printJobPageSizes(
  slideCount: number,
  ratio: number,
  layout: PrintLayout,
  orientation?: PrintOrientation,
): Array<{ widthPt: number; heightPt: number }> {
  const { widthIn, heightIn } = printPageSizeIn(ratio, layout, orientation)
  const page = { widthPt: widthIn * 72, heightPt: heightIn * 72 }
  return Array.from({ length: printPageCount(slideCount, layout) }, () => ({ ...page }))
}

const EMU_PER_INCH = 914400
const placed = ({ x, y, w, h }: Rect) => `left:${x}in;top:${y}in;width:${w}in;height:${h}in`

export function buildPrintDocumentHtml(o: PrintDocOptions): string {
  const layout = o.layout
  const isFull = layout === 'full'
  const landscape = !isFull && o.orientation === 'landscape'
  const { widthIn: pageW, heightIn: pageH } = printPageSizeIn(o.ratio, layout, o.orientation)
  const perPage = slidesPerPage(layout)
  const esc = (x: string) =>
    x.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]!)
  const escAttr = (x: string) =>
    x.replace(
      /[&<>"']/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
    )

  /** The master's page, fitted on the paper and centered, with its texts and what else goes on it */
  const sheet = (page: { cx: number; cy: number }, texts: NotesPageText[], content = '') => {
    const scale = Math.min(pageW / page.cx, pageH / page.cy)
    const at = {
      x: (pageW - page.cx * scale) / 2,
      y: (pageH - page.cy * scale) / 2,
      w: page.cx * scale,
      h: page.cy * scale,
    }
    const boxes = texts
      .map((t) => {
        const { fontSize, justifyContent, alignItems, textAlign, ...place } = pageTextStyle(
          t,
          page,
          scale * EMU_PER_INCH,
          'in',
        )
        const css = Object.entries(place).map(([k, v]) => `${k}:${v}`)
        css.push(`font-size:${fontSize}`, `justify-content:${justifyContent}`)
        css.push(`align-items:${alignItems}`, `text-align:${textAlign}`)
        return `<div class="aside" style="${css.join(';')}">${esc(t.text)}</div>`
      })
      .join('')
    return `<div class="sheet" style="${placed(at)}">${content}${boxes}</div>`
  }

  let body: string
  if (isFull) {
    body = o.srcs.map((src) => `<div class="page"><img src="${escAttr(src)}"></div>`).join('')
  } else if (layout === 'notes' && o.notesPages) {
    const { frames, texts } = o.notesPages
    const at = notesPageLayout({ w: pageW, h: pageH }, normalizePrintRatio(o.ratio), frames)
    body = o.srcs
      .map((src, i) => {
        const slide = at.slide
          ? `<img class="placed" src="${escAttr(src)}" style="${placed(at.slide)}">`
          : ''
        const notes = at.notes
          ? `<div class="placed note" style="${placed(at.notes)};font-size:${(12 / 72) * at.scale}in">` +
            `${esc(o.notes?.[i] ?? '')}</div>`
          : ''
        return `<div class="page notes-master">${sheet(frames.page, texts[i] ?? [], slide + notes)}</div>`
      })
      .join('')
  } else if (layout === 'notes') {
    // Notes page: slide on top + notes text below
    body = o.srcs
      .map(
        (src, i) =>
          `<div class="page notes"><img src="${escAttr(src)}">` +
          `<div class="note">${esc(o.notes?.[i] ?? '').replace(/\n/g, '<br>')}</div></div>`,
      )
      .join('')
  } else {
    // Handouts: perPage thumbnails per page (with 3, ruled lines on the right for handwriting)
    const pages: string[] = []
    for (let i = 0; i < o.srcs.length; i += perPage) {
      const cells = o.srcs
        .slice(i, i + perPage)
        .map(
          (src) =>
            `<div class="cell"><img src="${escAttr(src)}">` +
            (perPage === 3 ? '<div class="rules"></div>' : '') +
            '</div>',
        )
        .join('')
      const master = o.handoutPages
      const texts = master?.texts[pages.length]
      pages.push(
        `<div class="page handout h${perPage}">${cells}` +
          `${master && texts?.length ? sheet(master.page, texts) : ''}</div>`,
      )
    }
    body = pages.join('')
  }

  const columns = handoutColumns(perPage, landscape)
  // room for the header and the footer of the handout master
  const handoutPadding = o.handoutPages?.texts.some((t) => t.length) ? '0.7in 0.4in' : '0.4in'
  const frameCss = o.frame && isFull ? '.page > img { border: 1px solid #bbb; }' : ''
  // Preview chrome (never printed): gray gaps, page shadows, PowerPoint-style page badges
  const total = printPageCount(o.srcs.length, layout)
  const previewCss = o.preview
    ? `
body { counter-reset: pg; background: transparent; padding: 18px 0 6px; }
.page { counter-increment: pg; position: relative; margin: 0 auto 8px; background: #fff; box-shadow: 0 1px 5px rgba(0, 0, 0, 0.35); }
.page::after {
  content: counter(pg) ' / ${total}';
  position: absolute; left: 50%; bottom: 3%; transform: translateX(-50%);
  padding: 3px 12px; border-radius: 999px;
  background: rgba(32, 33, 36, 0.65); color: #fff;
  font-size: 10px; white-space: nowrap;
}
`
    : ''

  return `<!doctype html><html><head><meta charset="utf-8"><style>
@page { size: ${pageW}in ${pageH}in; margin: 0; }
html, body { margin: 0; padding: 0; font-family: -apple-system, 'Segoe UI', sans-serif; }
.page { width: ${pageW}in; height: ${pageH}in; overflow: hidden; page-break-after: always; box-sizing: border-box; }
.page:last-of-type { page-break-after: auto; }
.page > img { display: block; width: 100%; height: 100%; }
.page.handout { padding: ${handoutPadding}; position: relative; display: grid; grid-template-columns: repeat(${columns}, minmax(0, 1fr)); grid-template-rows: repeat(${perPage / columns}, minmax(0, 1fr)); gap: 0.24in; }
.page.handout .cell { display: flex; gap: 0.2in; align-items: center; min-width: 0; min-height: 0; }
.page.handout .cell img { border: 1px solid #bbb; object-fit: contain; max-height: 100%; }
.page.handout:not(.h3) .cell img { width: 100%; height: auto; max-height: 100%; }
.page.handout.h3 .cell img { width: 55%; height: auto; }
.page.handout.h3 .rules {
  flex: 1; align-self: stretch;
  background: repeating-linear-gradient(#fff 0 0.28in, #ccc 0.28in calc(0.28in + 1px));
}
.sheet, .placed, .aside { position: absolute; box-sizing: border-box; }
.aside { display: flex; overflow: hidden; padding: 0.05in 0.1in; line-height: 1.2; white-space: pre-wrap; }
.page.notes-master { position: relative; }
.page.notes-master img { border: 1px solid #000; }
.page.notes-master .note { padding: 0.05in 0.1in; line-height: 1.2; white-space: pre-wrap; }
.page.notes { padding: 0.5in; display: flex; flex-direction: column; }
.page.notes img { width: ${landscape ? 'auto' : '100%'}; ${landscape ? 'max-height: 55%; align-self: center;' : 'height: auto;'} border: 1px solid #bbb; }
.page.notes .note { margin-top: 0.3in; font-size: 11pt; line-height: 1.5; white-space: pre-wrap; }
${frameCss}
${previewCss}
</style></head><body>${body}</body></html>`
}
