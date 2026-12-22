/**
 * The saved pen, shape and text-box annotations of the pages in view, read from the
 * file on disk through `pdf:saved-annots` (spec S12; T9). The eraser and the
 * "pick and delete" targets use them. Cleared for each new document instance, so a
 * save's reload reads the written file again.
 *
 * A read costs the main process a parse of the whole file, so a page is asked once per
 * document, one request runs at a time, and an answer is kept even when its pages have
 * scrolled out of view. Pages that came and went while a request ran are not asked: the
 * next one takes the pages in view when it starts.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import type { SavedEditableAnnot } from '../../shared/saved-annots'

type ByPage = ReadonlyMap<number, readonly SavedEditableAnnot[]>

const NOTHING: ByPage = new Map()

export function useSavedInk({
  doc,
  path,
  pages,
  password,
  enabled,
}: {
  /** The loaded document instance (a new one after each reload) */
  doc: unknown
  path: string
  /** Original page indexes in view */
  pages: readonly number[]
  /** The session's user password of a protected file */
  password: string | null
  /** Off for read-only documents: nothing to erase or delete there */
  enabled: boolean
}): ByPage {
  const [read, setRead] = useState<{ doc: unknown; byPage: ByPage }>({ doc, byPage: NOTHING })
  /** The pages of `doc` asked so far */
  const asked = useRef<{ doc: unknown; pages: Set<number> }>({ doc, pages: new Set() })
  const reading = useRef(false)
  const alive = useRef(true)
  const wanted = useRef({ doc, path, pages, password, enabled })
  wanted.current = { doc, path, pages, password, enabled }

  const readNext = useCallback(() => {
    const want = wanted.current
    if (asked.current.doc !== want.doc) asked.current = { doc: want.doc, pages: new Set() }
    if (reading.current || !alive.current || !want.enabled || !want.doc || !want.path) return
    const ask = window.pdfApi?.savedAnnots
    if (typeof ask !== 'function') return
    const done = asked.current.pages
    const list = [...new Set(want.pages)].filter((p) => !done.has(p))
    if (list.length === 0) return
    for (const p of list) done.add(p)
    reading.current = true
    void ask({
      path: want.path,
      pages: list,
      ...(want.password !== null ? { password: want.password } : {}),
    })
      // an unreadable file offers nothing to erase; the pages are not asked again
      .catch(() => [])
      .then((answer) => {
        reading.current = false
        if (!alive.current) return
        if (wanted.current.doc === want.doc) {
          setRead((prev) => {
            const next = new Map(prev.doc === want.doc ? prev.byPage : NOTHING)
            for (const p of list) next.set(p, [])
            for (const page of answer) next.set(page.pageIndex, page.annots)
            return { doc: want.doc, byPage: next }
          })
        }
        readNext()
      })
  }, [])

  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])

  const pagesKey = pages.join(',')
  useEffect(readNext, [readNext, doc, path, password, enabled, pagesKey])

  // the annotations of the document before a reload never stand for the new one's
  return read.doc === doc ? read.byPage : NOTHING
}
