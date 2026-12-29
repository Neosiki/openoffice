// The strips of tape the file holds, once its annotations are read. PDF.js would draw them into the
// page's picture, where they cannot be lifted, so they are left out of it and drawn by the tape
// layer; the page previews paint them too. Until they are read the picture covers as the file does.
import { pdfjsAnnotId } from '../../../../../../../../pdf/src/renderer/hidden-annots'
import type { SavedEditableAnnot } from '../../../../../../../../pdf/src/shared/saved-annots'
import type { SavedInkStore } from '../layer/savedInk'

export interface SavedTapes {
  /** By original page index; only pages that have some. */
  readonly byPage: ReadonlyMap<number, readonly SavedEditableAnnot[]>
  /** Their PDF.js ids, for the page pictures. */
  readonly hidden: ReadonlyMap<number, readonly string[]>
}

const NONE: SavedTapes = { byPage: new Map(), hidden: new Map() }
const found = new WeakMap<SavedInkStore, { readonly version: number; readonly tapes: SavedTapes }>()

const isTape = (a: SavedEditableAnnot): boolean => 'tape' in a && a.tape === true

/** The same object until another page is read. */
export function savedTapesOf(store: SavedInkStore, pageCount: number): SavedTapes {
  const version = store.version()
  if (version === 0) return NONE
  const known = found.get(store)
  if (known?.version === version) return known.tapes
  const byPage = new Map<number, readonly SavedEditableAnnot[]>()
  const hidden = new Map<number, readonly string[]>()
  for (let page = 0; page < pageCount; page++) {
    const strips = store.get(page)?.filter(isTape) ?? []
    if (strips.length === 0) continue
    byPage.set(page, strips)
    hidden.set(page, strips.map((a) => pdfjsAnnotId(a.objNum)).sort())
  }
  const tapes = byPage.size > 0 ? { byPage, hidden } : NONE
  found.set(store, { version, tapes })
  return tapes
}
