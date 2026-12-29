// Where the pages of a document stand in the file that was just saved: pages were deleted, moved
// or added, and whoever looks at one goes on looking at it. Kept by the document that replaces
// the old one, for as long as that lives.
import type { PdfOpenedDocument } from './model'
import type { PdfViewState } from './PdfViewer'

export interface PagesMoved {
  /** The new number of a page (its old original index); of the next one when it is gone. */
  page(old: number): number
  /** The same place in the new file. What it gave once it gives back as it is. */
  view(old: PdfViewState): PdfViewState
}

/**
 * `shown`: the pages as the viewer had them, one below the other; `saved`: the pages of the new
 * file; both by original index (-1: a page from elsewhere). Null when every page has kept its
 * place.
 */
export function pagesMoved(shown: readonly number[], saved: readonly number[]): PagesMoved | null {
  if (shown.length === saved.length && shown.every((page, at) => page === saved[at])) return null
  const now = new Map(saved.map((page, at) => [page, at]))
  const from = (slot: number): { at: number; gone: boolean } => {
    const page = shown[slot]
    const own = page === undefined ? undefined : now.get(page)
    if (own !== undefined) return { at: own, gone: false }
    const next = shown.slice(slot + 1).find((page) => now.has(page))
    const last =
      next ??
      shown
        .slice(0, slot)
        .reverse()
        .find((page) => now.has(page))
    return { at: last === undefined ? 0 : now.get(last)!, gone: true }
  }
  const given = new WeakSet<PdfViewState>()
  return {
    page: (old) => from(Math.max(0, shown.indexOf(old))).at,
    view(old) {
      if (given.has(old)) return old
      const { current, anchorPage, anchorFraction, ...zoom } = old
      const { at, gone } = from(current?.page ?? anchorPage)
      const fraction = gone ? 0 : (current?.fraction ?? anchorFraction)
      const view = { ...zoom, anchorPage: at, anchorFraction: fraction, wentTo: at }
      given.add(view)
      return view
    },
  }
}

const moves = new WeakMap<PdfOpenedDocument, PagesMoved>()

export const setPagesMoved = (next: PdfOpenedDocument, moved: PagesMoved): void =>
  void moves.set(next, moved)

export const pagesMovedTo = (model: PdfOpenedDocument): PagesMoved | undefined => moves.get(model)
