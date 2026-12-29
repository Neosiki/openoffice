// Who needs what PDF.js read of a page: its decoded pictures and its drawing list, 35 MB for one
// scanned page. PDF.js keeps them until it is told, so the last user of a page tells it. A page
// can have several (the viewer, the pane beside it, a preview), and one in view is not to be
// read again for each zoom.
import { useCallback, useEffect, useRef } from 'react'
import type { PDFPageProxy } from 'pdfjs-dist'

const users = new WeakMap<PDFPageProxy, number>()

export const pageInUse = (page: PDFPageProxy): boolean => users.has(page)

/** Lets PDF.js forget what it read of a page that nobody uses; one being drawn, once it is done. */
export function forgetPage(page: PDFPageProxy): void {
  if (!pageInUse(page)) page.cleanup?.()
}

/** The page is in use until the returned function is called (more calls do nothing). */
export function holdPage(page: PDFPageProxy): () => void {
  let ended = false
  users.set(page, (users.get(page) ?? 0) + 1)
  return () => {
    if (ended) return
    ended = true
    const left = users.get(page)! - 1
    if (left > 0) users.set(page, left)
    else users.delete(page)
    forgetPage(page)
  }
}

/**
 * For a component that draws page `pageNo` of `doc`: call the returned function with the page once
 * PDF.js gave it. It stays in use, however often it is drawn, while the component shows it.
 */
export function usePageInUse(
  doc: unknown,
  pageNo: number,
  shown = true,
): (page: PDFPageProxy) => void {
  const used = useRef<{ readonly page: PDFPageProxy; readonly end: () => void } | null>(null)
  useEffect(
    () => () => {
      used.current?.end()
      used.current = null
    },
    [doc, pageNo, shown],
  )
  return useCallback((page) => {
    if (used.current?.page === page) return
    used.current?.end()
    used.current = { page, end: holdPage(page) }
  }, [])
}
