/**
 * A page that is counted in the document but whose object is not in the file.
 * Every other page can still be converted, so such a page keeps its seat (the
 * numbers of the pages after it do not move) and holds nothing.
 */
import { pageAnchorName, type IrPage, type PageBlock, type Span } from '../ir'
import type { ExtractedPage } from './index'
import { PdfLoadError } from './pdfium'

/** why a lost page is out of the result (`PageResult.reason`, `PageInfo.reason`) */
export const PAGE_MISSING = 'page-missing'

/** PDFium could not open this one page of an open document */
export class PageOpenError extends Error {
  constructor(readonly pageIndex: number) {
    super(`could not load page ${pageIndex + 1}`)
    this.name = 'PageOpenError'
  }
}

/** The page as `extract` reads it, or its empty seat when the file does not have it. */
export function extractOrLost(
  index: number,
  knownLost: boolean,
  extract: () => ExtractedPage,
): ExtractedPage {
  if (knownLost) return emptySeat(index)
  try {
    return extract()
  } catch (err) {
    if (err instanceof PageOpenError) return emptySeat(index)
    throw err
  }
}

function emptySeat(index: number): ExtractedPage {
  return {
    index,
    widthPt: 0,
    heightPt: 0,
    rotation: 0,
    chars: [],
    images: [],
    paths: [],
    // every rule that leaves an unreadable page alone leaves this one alone too
    degraded: true,
    degradedReason: PAGE_MISSING,
    lost: true,
    scanned: false,
    hasStructTree: false,
    vectorRegions: [],
    badUnicodeRatio: 0,
  }
}

/**
 * Lost pages take the size of the page before them (or of the first one that
 * is there): nobody can know their own. A document without any page left is
 * as unreadable as one that does not open.
 */
export function settleLostPages(pages: ExtractedPage[]): void {
  let size = pages.find((p) => !p.lost)
  if (!size) throw new PdfLoadError('corrupt', 0)
  for (const page of pages) {
    if (page.lost) {
      page.widthPt = size.widthPt
      page.heightPt = size.heightPt
    } else size = page
  }
}

/** per page its number once the seats of the lost ones have closed up, as Word counts them; 0 for a lost one */
export function numbersWithoutLost(pages: readonly ExtractedPage[]): number[] {
  let n = 0
  return pages.map((page) => (page.lost ? 0 : ++n))
}

/** what stands in the analyzed document at the seat of a lost page */
export function lostIrPage(seat: ExtractedPage): IrPage {
  return {
    index: seat.index,
    widthPt: seat.widthPt,
    heightPt: seat.heightPt,
    rotation: 0,
    blocks: [],
    degraded: true,
    degradedReason: PAGE_MISSING,
    lost: true,
    scanned: false,
    hasStructTree: false,
  }
}

/**
 * The pages of an output that has no place for a page nobody has (a Word body,
 * a deck): the seats close up, and links follow their page to its new number.
 * A link to a lost page leads nowhere and becomes plain text.
 */
export function withoutLostPages(pages: IrPage[]): IrPage[] {
  if (!pages.some((p) => p.lost)) return pages
  const kept = pages.filter((p) => !p.lost)
  const anchors = new Map<string, string | null>()
  for (const page of pages) {
    const at = kept.indexOf(page)
    anchors.set(`#${pageAnchorName(page.index)}`, at < 0 ? null : `#${pageAnchorName(at)}`)
  }
  const done = new Set<Span>()
  const follow = (block: PageBlock): void => {
    if (block.kind === 'table') {
      for (const row of block.rows) for (const cell of row) cell.blocks.forEach(follow)
    } else if (block.kind === 'text') {
      for (const span of block.lines.flatMap((line) => line.spans)) {
        const to = span.href === undefined ? undefined : anchors.get(span.href)
        if (to === undefined || done.has(span)) continue
        done.add(span)
        if (to === null) delete span.href
        else span.href = to
      }
    }
  }
  return kept.map((page, index) => {
    page.blocks.forEach(follow)
    for (const note of page.footnotes ?? []) note.blocks.forEach(follow)
    return { ...page, index }
  })
}
