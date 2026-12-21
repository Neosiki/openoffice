/**
 * The saved pen, shape and text-box annotations of the pages in view, read from the
 * file on disk through `pdf:saved-annots` (spec S12; T9). The eraser and the
 * "pick and delete" targets use them. Cleared for each new document instance, so a
 * save's reload reads the written file again.
 */
import { useEffect, useState } from 'react'
import type { SavedEditableAnnot } from '../../shared/saved-annots'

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
}): ReadonlyMap<number, readonly SavedEditableAnnot[]> {
  const [byPage, setByPage] = useState<Map<number, SavedEditableAnnot[]>>(new Map())

  useEffect(() => {
    setByPage(new Map())
  }, [doc])

  const missing = enabled && doc && path ? pages.filter((p) => !byPage.has(p)) : []
  const missingKey = missing.join(',')

  useEffect(() => {
    if (!missingKey) return
    const read = window.pdfApi?.savedAnnots
    if (typeof read !== 'function') return
    let stale = false
    const asked = missingKey.split(',').map(Number)
    void read({ path, pages: asked, ...(password !== null ? { password } : {}) })
      .then((answer) => {
        if (stale) return
        setByPage((prev) => {
          const next = new Map(prev)
          for (const p of asked) next.set(p, [])
          for (const page of answer) next.set(page.pageIndex, page.annots)
          return next
        })
      })
      .catch(() => {
        // an unreadable file offers nothing to erase; the pages are not asked again
        if (!stale)
          setByPage((prev) => new Map([...prev, ...asked.map((p): [number, []] => [p, []])]))
      })
    return () => {
      stale = true
    }
    // the key names the pages to read; doc/path/password changes reset byPage first
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [missingKey, doc])

  return byPage
}
