// The saved pen, shape and text-box annotations of the pages in view (spec S12), read from the
// file through the engine worker's `readSavedAnnots` (T9). Only pages someone asks for are read,
// in one batch: the pages in the render window and their neighbours. One store per opened
// document object, so a save's reload (a new document object) reads the written file again.
import { documentReadPassword } from '../../../edit/readPassword'
import type { PdfEngine } from '../../../engine'
import type { PdfOpenedDocument } from '../../../view'
import type { SavedEditableAnnot } from '../../../../../../../../pdf/src/shared/saved-annots'

export interface SavedInkStore {
  /** The page's saved annotations; undefined while not read yet. */
  get(pageIndex: number): readonly SavedEditableAnnot[] | undefined
  /** Read these pages and their neighbours (once; later asks for them do nothing). */
  request(pages: readonly number[]): void
  /** Bumped whenever pages arrive. */
  version(): number
  subscribe(listener: () => void): () => void
}

type ReadSaved = PdfEngine['readSavedAnnots']

const stores = new WeakMap<PdfOpenedDocument, SavedInkStore>()
const NO_SAVED: readonly SavedEditableAnnot[] = []

/** The store of one opened document (created on first use). */
export function savedInkStoreFor(model: PdfOpenedDocument, engine: () => PdfEngine): SavedInkStore {
  let store = stores.get(model)
  if (!store) {
    store = createSavedInkStore(model, (bytes, pages, password) =>
      engine().readSavedAnnots(bytes, pages, password),
    )
    stores.set(model, store)
  }
  return store
}

export function createSavedInkStore(
  model: Pick<PdfOpenedDocument, 'originalBytes' | 'encrypted' | 'password' | 'pages'>,
  read: ReadSaved,
): SavedInkStore {
  const pages = new Map<number, readonly SavedEditableAnnot[]>()
  const asked = new Set<number>()
  const listeners = new Set<() => void>()
  let queued: number[] = []
  let scheduled = false
  let version = 0

  const settle = (list: readonly number[], answer: Map<number, SavedEditableAnnot[]>) => {
    for (const p of list) pages.set(p, answer.get(p) ?? [])
    version += 1
    for (const listener of [...listeners]) listener()
  }

  const flush = () => {
    scheduled = false
    const list = queued.sort((a, b) => a - b)
    queued = []
    if (list.length === 0) return
    void read(model.originalBytes, list, documentReadPassword(model))
      .then((answer) => settle(list, new Map(answer.map((p) => [p.pageIndex, p.annots]))))
      // an unreadable file offers nothing to pick; the pages are not asked again
      .catch(() => settle(list, new Map()))
  }

  return {
    // a page added while editing is not in the file: nothing saved on it
    get: (pageIndex) => (pageIndex >= model.pages.length ? NO_SAVED : pages.get(pageIndex)),
    request(wanted) {
      for (const p of wanted) {
        for (const q of [p - 1, p, p + 1]) {
          if (q < 0 || q >= model.pages.length || asked.has(q)) continue
          asked.add(q)
          queued.push(q)
        }
      }
      if (queued.length === 0 || scheduled) return
      scheduled = true
      // the pages asked during one render come in one read
      queueMicrotask(flush)
    },
    version: () => version,
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}

// ── "other apps' handwriting is redrawn", once per document (spec S12) ──────

const toldRedraw = new WeakSet<object>()

/** True the first time for `doc` (the document's services object): say it now. */
export function takeRedrawNotice(doc: object): boolean {
  if (toldRedraw.has(doc)) return false
  toldRedraw.add(doc)
  return true
}
