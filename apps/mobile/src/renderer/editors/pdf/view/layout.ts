// Page layout of the PDF view and the render window: pages one below the other, one or two to a
// row, or row beside row, a screen each.
// Pure functions: the viewer feeds them the scroll position, tests feed them numbers.
import { clampScale } from '../../../../../../pdf/src/renderer/view-config'

/** Display size of one page at scale 1 (CSS px, rotation already applied). */
export interface PdfPageSize {
  readonly width: number
  readonly height: number
}

/** Space between pages and around the page column (CSS px). */
export const PDF_PAGE_GAP = 8
export const PDF_SIDE_PAD = 8

/** One page to a row, two, or the first alone (a cover, on the right) and then two. */
export type PdfSpread = 'one' | 'two' | 'cover'
/** Rows one below the other, or beside each other with a screen for each. */
export type PdfFlow = 'down' | 'across'

export interface PdfArrangement {
  readonly spread: PdfSpread
  readonly flow: PdfFlow
}

export const PDF_COLUMN: PdfArrangement = { spread: 'one', flow: 'down' }

/** Pages first to last (shown positions) standing beside each other. */
export interface PdfPageRow {
  readonly first: number
  readonly last: number
  /** Where the row begins and ends in the scroll content, along the flow (CSS px). */
  readonly start: number
  readonly end: number
}

export interface PdfPageLayout {
  readonly scale: number
  readonly flow: PdfFlow
  /** Top and left of each page inside the scroll content (CSS px). */
  readonly tops: readonly number[]
  readonly lefts: readonly number[]
  readonly widths: readonly number[]
  readonly heights: readonly number[]
  readonly rows: readonly PdfPageRow[]
  /** Scroll content size (CSS px). */
  readonly contentWidth: number
  readonly contentHeight: number
}

/** The row a page stands in. */
export const rowOfPage = (index: number, spread: PdfSpread): number =>
  spread === 'one' ? index : Math.floor((index + (spread === 'cover' ? 1 : 0)) / 2)

/** First and last page (shown positions) of the row `index` stands in. */
export function pagesBeside(
  index: number,
  spread: PdfSpread,
  count: number,
): { first: number; last: number } {
  const row = rowOfPage(index, spread)
  let first = index
  let last = index
  while (first > 0 && rowOfPage(first - 1, spread) === row) first--
  while (last < count - 1 && rowOfPage(last + 1, spread) === row) last++
  return { first, last }
}

/** 0 for the left page of a pair, 1 for the right one. */
const sideOfPage = (index: number, spread: PdfSpread): 0 | 1 =>
  spread === 'one' ? 0 : (((index + (spread === 'cover' ? 1 : 0)) % 2) as 0 | 1)

function rowsOf(count: number, spread: PdfSpread): { first: number; last: number }[] {
  const rows: { first: number; last: number }[] = []
  for (let i = 0; i < count; i++) {
    const row = rowOfPage(i, spread)
    if (row === rows.length) rows.push({ first: i, last: i })
    else rows[row] = { first: rows[row]!.first, last: i }
  }
  return rows
}

/** Room on the left and right of the fold, the same for every row: the fold stays in its place. */
function slotWidths(widths: readonly number[], spread: PdfSpread): readonly [number, number] {
  const slots: [number, number] = [0, 0]
  widths.forEach((w, i) => {
    const side = sideOfPage(i, spread)
    slots[side] = Math.max(slots[side], w)
  })
  return slots
}

/** Pages laid out at `scale` in a view of this size, rows centred and the pages in them too. */
export function computePageLayout(
  sizes: readonly PdfPageSize[],
  scale: number,
  viewportWidth: number,
  { spread, flow }: PdfArrangement = PDF_COLUMN,
  viewportHeight = 0,
): PdfPageLayout {
  const widths = sizes.map((size) => Math.floor(size.width * scale))
  const heights = sizes.map((size) => Math.floor(size.height * scale))
  const pairs = spread !== 'one' && sizes.length > 1
  const slots = slotWidths(widths, spread)
  const pairWidth = slots[0] + PDF_PAGE_GAP + slots[1]
  const rowWidth = ({ first }: { first: number }) => (pairs ? pairWidth : (widths[first] ?? 0))
  const plain = rowsOf(sizes.length, spread)
  const rowHeights = plain.map(({ first, last }) => Math.max(heights[first]!, heights[last]!))
  const widest = plain.reduce((max, row) => Math.max(max, rowWidth(row)), 0)
  const tallest = rowHeights.reduce((max, h) => Math.max(max, h), 0)

  const tops: number[] = []
  const lefts: number[] = []
  const rows: PdfPageRow[] = []
  // down: a column at least as wide as the view; across: every row on a screen of its own
  const screen = Math.max(viewportWidth, widest + PDF_SIDE_PAD * 2)
  const strip = Math.max(viewportHeight, tallest + PDF_PAGE_GAP * 2)
  let at = flow === 'down' ? PDF_PAGE_GAP : 0
  plain.forEach((row, r) => {
    const w = rowWidth(row)
    const h = rowHeights[r]!
    const top = flow === 'down' ? at : Math.max(PDF_PAGE_GAP, Math.floor((strip - h) / 2))
    const left = (flow === 'down' ? 0 : at) + Math.max(PDF_SIDE_PAD, Math.floor((screen - w) / 2))
    for (let i = row.first; i <= row.last; i++) {
      tops.push(top + Math.floor((h - heights[i]!) / 2))
      const onRight = sideOfPage(i, spread) === 1
      lefts.push(
        !pairs ? left : onRight ? left + slots[0] + PDF_PAGE_GAP : left + slots[0] - widths[i]!,
      )
    }
    const length = flow === 'down' ? h : screen
    rows.push({ ...row, start: at, end: at + length })
    at += length + (flow === 'down' ? PDF_PAGE_GAP : 0)
  })
  return {
    scale,
    flow,
    tops,
    lefts,
    widths,
    heights,
    rows,
    contentWidth: flow === 'down' ? screen : Math.max(viewportWidth, at),
    contentHeight: flow === 'down' ? at : strip,
  }
}

/** Left edge of page `index` inside the scroll content. */
export const pageLeft = (layout: PdfPageLayout, index: number): number =>
  layout.lefts[index] ?? PDF_SIDE_PAD

/** The row at `at` along the flow: in the space between two it is the one after it. */
function rowIndexAt(rows: readonly PdfPageRow[], at: number): number {
  // first row that ends beyond `at`
  let lo = 0
  let hi = rows.length - 1
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (rows[mid]!.end <= at) lo = mid + 1
    else hi = mid
  }
  return lo
}

/**
 * First and last page (0-based, inclusive) of the rows that meet [start, start + length) along
 * the flow (from the top, or from the left when the rows stand beside each other); null when
 * there are none.
 */
export function visiblePageRange(
  { rows }: PdfPageLayout,
  start: number,
  length: number,
): { first: number; last: number } | null {
  if (rows.length === 0) return null
  const end = start + Math.max(0, length)
  let first = rowIndexAt(rows, start)
  if (rows[first]!.start >= end && first > 0) first--
  let last = first
  while (last + 1 < rows.length && rows[last + 1]!.start < end) last++
  return { first: rows[first]!.first, last: rows[last]!.last }
}

/** The page under a point of the scroll content, or the nearest one. */
export function pageAt(layout: PdfPageLayout, x: number, y: number): number {
  const range = visiblePageRange(layout, layout.flow === 'down' ? y : x, 1)
  if (!range) return 0
  const away = (i: number) =>
    Math.max(layout.lefts[i]! - x, x - layout.lefts[i]! - layout.widths[i]!, 0)
  let best = range.first
  for (let i = range.first + 1; i <= range.last; i++) if (away(i) < away(best)) best = i
  return best
}

/**
 * Pages that keep a bitmap: the visible ones and one row on each side (`beside` pages).
 * Decided by the visible range only — there is no page-count cap — so every
 * other page releases its canvas.
 */
export function renderWindow(
  range: { first: number; last: number } | null,
  count: number,
  beside = 1,
): { first: number; last: number } | null {
  if (!range || count === 0) return null
  return {
    first: Math.max(0, range.first - beside),
    last: Math.min(count - 1, range.last + beside),
  }
}

export function inWindow(win: { first: number; last: number } | null, index: number): boolean {
  return win !== null && index >= win.first && index <= win.last
}

/**
 * The "current page" of the indicator: the first page of the row at the top third of the view,
 * or, with rows beside each other, of the one that fills most of it.
 */
export function currentPageAt(layout: PdfPageLayout, start: number, length: number): number {
  const at = start + (layout.flow === 'down' ? length / 3 : length / 2)
  return visiblePageRange(layout, at, 1)?.first ?? 0
}

/** Only pages one below the other have the scroll thumb. */
export function canFastScroll(layout: PdfPageLayout, viewportHeight: number): boolean {
  return (
    layout.flow === 'down' &&
    viewportHeight > 0 &&
    layout.tops.length > 1 &&
    layout.contentHeight >= 3 * viewportHeight
  )
}

export function fastScrollFraction(offset: number, range: number): number {
  return range > 0 ? Math.min(1, Math.max(0, offset / range)) : 0
}

export function fastScrollPage(
  layout: PdfPageLayout,
  top: number,
  viewportHeight: number,
  range: number,
): number {
  if (top <= 0 || range <= 0) return 0
  if (top >= range) return Math.max(0, layout.tops.length - 1)
  return currentPageAt(layout, top, viewportHeight)
}

/** Scale at which the widest row fills the viewport width (PC "fit width"). */
export function fitWidthScale(
  sizes: readonly PdfPageSize[],
  viewportWidth: number,
  spread: PdfSpread = 'one',
): number {
  if (sizes.length === 0 || viewportWidth <= 0) return 1
  const widths = sizes.map((s) => s.width)
  if (spread === 'one' || sizes.length === 1)
    return clampScale((viewportWidth - PDF_SIDE_PAD * 2) / Math.max(...widths))
  const [left, right] = slotWidths(widths, spread)
  return clampScale((viewportWidth - PDF_SIDE_PAD * 2 - PDF_PAGE_GAP) / (left + right))
}

/** Scale at which every row shows whole: what a screen for each row starts from. */
export function fitPageScale(
  sizes: readonly PdfPageSize[],
  viewportWidth: number,
  viewportHeight: number,
  spread: PdfSpread = 'one',
): number {
  const byWidth = fitWidthScale(sizes, viewportWidth, spread)
  if (sizes.length === 0 || viewportHeight <= 0) return byWidth
  const tallest = Math.max(...sizes.map((s) => s.height))
  return Math.min(byWidth, clampScale((viewportHeight - PDF_PAGE_GAP * 2) / tallest))
}
