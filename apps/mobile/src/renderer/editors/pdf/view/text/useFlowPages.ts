// The pages of the document's text that are drawn, kept as long as they are.
import { useEffect, useState, useSyncExternalStore } from 'react'
import { openDocumentFlow, type DocumentFlow, type FlowPage } from '../../flow'
import { ocrPagesOf } from '../../ocr/ocrPages'
import type { PdfOpenedDocument } from '../model'

export interface FlowRangeOfPages {
  readonly first: number
  readonly last: number
}

/** The pages of `range`, read as they are needed; a page that is not there yet is undefined. */
export function useFlowPages(
  model: PdfOpenedDocument,
  range: FlowRangeOfPages,
  current: number,
  /** No page is taken yet. */
  held: boolean,
): ReadonlyMap<number, FlowPage | 'failed'> {
  const recognized = ocrPagesOf(model)
  const version = useSyncExternalStore(recognized.subscribe, recognized.version)
  const [flow, setFlow] = useState<DocumentFlow | null>(null)
  const [pages, setPages] = useState<ReadonlyMap<number, FlowPage | 'failed'>>(new Map())
  useEffect(() => {
    const opened = openDocumentFlow(model)
    setFlow(opened)
    setPages(new Map())
    return () => opened.release()
  }, [model])
  const { first, last } = range
  useEffect(() => {
    if (!flow || held) return
    let live = true
    const wanted = Array.from({ length: last - first + 1 }, (_, i) => first + i)
    setPages((old) => {
      const next = new Map<number, FlowPage | 'failed'>()
      for (const i of wanted) {
        const page = flow.peek(i) ?? old.get(i)
        if (page) next.set(i, page)
      }
      const same = next.size === old.size && [...next].every(([i, page]) => old.get(i) === page)
      return same ? old : next
    })
    const put = (i: number, page: FlowPage | 'failed') => {
      if (live) setPages((old) => (old.get(i) === page ? old : new Map(old).set(i, page)))
    }
    // what is asked for last is read first: the page on the screen
    for (const i of wanted.sort((a, b) => Math.abs(b - current) - Math.abs(a - current))) {
      if (flow.peek(i)) continue
      flow.page(i).then(
        (page) => put(i, page),
        () => put(i, 'failed'),
      )
    }
    return () => {
      live = false
    }
    // the page on the screen only orders what the range asks for
  }, [flow, first, last, version, held])
  return pages
}
