/**
 * Page numbers of a document that has lost some of its pages.
 *
 * A page whose object is not in the file is still counted: the page list has
 * a seat for it, readers show it empty, and the pages after it keep their
 * numbers. pdf-lib passes over such a seat, so its own page 2 is the page a
 * reader calls 3, and an edit meant for one page lands on the next.
 */
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFNumber,
  PDFPageLeaf,
  PDFPageTree,
} from 'pdf-lib'

/** PDFium believes a page list that says it has fewer pages than this, and counts them itself otherwise */
const COUNT_LIMIT = 0xfffff

/** pdf-lib has nothing to give for this page */
export class MissingPageError extends Error {
  constructor(readonly pageIndex: number) {
    super(`could not load page ${pageIndex + 1}`)
    this.name = 'MissingPageError'
  }
}

/**
 * Per page as readers count them, its index in pdf-lib's `getPages()`; null
 * where pdf-lib has no page.
 */
export function pageSeats(doc: PDFDocument): (number | null)[] {
  const seats: (number | null)[] = []
  let at = 0
  const walk = (node: PDFPageTree): void => {
    const kids = node.Kids()
    for (let i = 0; i < kids.size(); i++) {
      const kid = kids.lookup(i)
      if (kid instanceof PDFPageTree) walk(kid)
      else if (kid instanceof PDFPageLeaf) seats.push(at++)
      else for (let n = pagesUnder(kid); n > 0; n--) seats.push(null)
    }
  }
  const root = doc.catalog.Pages()
  walk(root)
  // a whole branch that is gone took more than the one seat of its entry, so
  // the count of the page list tells the rest; where nothing is gone, or no
  // file could have that many pages, the count itself is wrong
  if (seats.includes(null)) {
    const count = root.lookup(PDFName.of('Count'))
    const said = count instanceof PDFNumber ? count.asNumber() : 0
    if (Number.isInteger(said) && said < COUNT_LIMIT) while (seats.length < said) seats.push(null)
  }
  return seats
}

/**
 * The pages under a list that does not say it is one: readers go by its kids
 * and show them, pdf-lib does not reach them. A list is gone through once;
 * whatever is no list has the seat of one page.
 */
function pagesUnder(list: unknown, seen = new Set<unknown>()): number {
  const kids = list instanceof PDFDict ? list.lookup(PDFName.of('Kids')) : undefined
  if (!(kids instanceof PDFArray)) return 1
  if (seen.has(list)) return 0
  seen.add(list)
  let pages = 0
  for (let i = 0; i < kids.size(); i++) pages += pagesUnder(kids.lookup(i), seen)
  return pages
}

/** pdf-lib's indexes of the 0-based pages; throws at one that it does not have */
export function seatedPages(seats: readonly (number | null)[], pages: readonly number[]): number[] {
  return pages.map((page) => {
    const at = seats[page] ?? null
    if (at === null) throw new MissingPageError(page)
    return at
  })
}

/** pdf-lib's indexes of those of the 0-based pages that it has */
export function pagesThere(seats: readonly (number | null)[], pages: readonly number[]): number[] {
  return pages.flatMap((page) => seats[page] ?? [])
}

/** 1-based numbers of the lost pages */
export function lostPageNumbers(seats: readonly (number | null)[]): number[] {
  return seats.flatMap((at, page) => (at === null ? [page + 1] : []))
}
