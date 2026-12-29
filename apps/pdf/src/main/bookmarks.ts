/**
 * Bookmarks the person puts on pages: entries at the end of the file's own outline, marked
 * /GenOfficeBookmark true. Every viewer lists them, and only the marked entries are touched, so
 * the document's contents keep their colors, actions and folded state (`outline` in the save
 * request, by contrast, writes the whole tree anew).
 */
import { PDFArray, PDFBool, PDFDict, PDFHexString, PDFName, PDFNumber, PDFRef } from 'pdf-lib'
import type { PDFDocument, PDFObject } from 'pdf-lib'
import { roundInkCoord } from '../shared/ink-fingerprint'
import { GENOFFICE_INK_KEYS, type BookmarkEdits, type SavedBookmarkRef } from '../shared/ipc'
import { pdfTextOf } from './annot-write'

const BOOKMARK = PDFName.of(GENOFFICE_INK_KEYS.bookmark)
const name = (key: string) => PDFName.of(key)

/** A saved bookmark: `index` counts this app's bookmarks in outline order */
export interface SavedBookmark extends SavedBookmarkRef {
  /** 0-based page it leads to; null when its page is gone */
  pageIndex: number | null
  top: number | null
  /** Where it stands in the outline: a child number for each level down to it */
  path: number[]
}

interface Entry {
  ref: PDFRef
  dict: PDFDict
  parent: PDFDict
  path: number[]
}

export function markBookmark(entry: PDFDict): void {
  entry.set(BOOKMARK, PDFBool.True)
}

function rootOf(doc: PDFDocument): PDFDict | null {
  const root = doc.catalog.lookup(name('Outlines'))
  return root instanceof PDFDict ? root : null
}

/** Marked entries in outline order. A tree that loops is read once round. */
function bookmarksOf(doc: PDFDocument): Entry[] {
  const out: Entry[] = []
  const root = rootOf(doc)
  if (!root) return out
  const seen = new Set<string>()
  const stack: { next: PDFObject | undefined; parent: PDFDict; path: number[] }[] = [
    { next: root.get(name('First')), parent: root, path: [0] },
  ]
  while (stack.length > 0) {
    const at = stack.pop()!
    if (!(at.next instanceof PDFRef) || seen.has(at.next.toString())) continue
    seen.add(at.next.toString())
    const dict = doc.context.lookup(at.next)
    if (!(dict instanceof PDFDict)) continue
    const mark = dict.lookup(BOOKMARK)
    if (mark instanceof PDFBool && mark.asBoolean()) {
      out.push({ ref: at.next, dict, parent: at.parent, path: at.path })
    }
    const after = [...at.path.slice(0, -1), at.path.at(-1)! + 1]
    stack.push({ next: dict.get(name('Next')), parent: at.parent, path: after })
    stack.push({ next: dict.get(name('First')), parent: dict, path: [...at.path, 0] })
  }
  return out
}

const titleOf = (doc: PDFDocument, dict: PDFDict): string =>
  pdfTextOf(doc.context.lookup(dict.get(name('Title')))) ?? ''

export function readBookmarks(doc: PDFDocument): SavedBookmark[] {
  const pageOf = new Map(doc.getPages().map((page, i) => [page.ref.toString(), i]))
  return bookmarksOf(doc).map(({ dict, path }, index) => {
    const dest = dict.lookup(name('Dest'))
    const target = dest instanceof PDFArray ? dest.get(0) : undefined
    const top = dest instanceof PDFArray && dest.size() > 3 ? dest.lookup(3) : undefined
    return {
      index,
      title: titleOf(doc, dict),
      pageIndex: target ? (pageOf.get(target.toString()) ?? null) : null,
      top: top instanceof PDFNumber ? top.asNumber() : null,
      path,
    }
  })
}

/** /Count counts the entries shown below a node: one shown entry more or less, up to the root */
function countShown(doc: PDFDocument, from: PDFDict, by: 1 | -1): void {
  const seen = new Set<PDFDict>()
  let node: PDFDict | undefined = from
  while (node && !seen.has(node)) {
    seen.add(node)
    const value = node.lookup(name('Count'))
    const count = value instanceof PDFNumber ? value.asNumber() : 0
    // a folded node holds the number negated, and what changes in it shows nowhere above
    if (count < 0) {
      node.set(name('Count'), PDFNumber.of(count - by))
      return
    }
    node.set(name('Count'), PDFNumber.of(Math.max(0, count + by)))
    const up = node.get(name('Parent'))
    const parent: PDFObject | undefined = up && doc.context.lookup(up)
    node = parent instanceof PDFDict ? parent : undefined
  }
}

function detach(doc: PDFDocument, { dict, parent }: Entry): void {
  const next = dict.get(name('Next'))
  const prev = dict.get(name('Prev'))
  const neighbour = (ref: PDFObject | undefined) => {
    const found = ref && doc.context.lookup(ref)
    return found instanceof PDFDict ? found : null
  }
  const link = (from: PDFDict | null, key: string, to: PDFObject | undefined) => {
    if (!from) return
    if (to) from.set(name(key), to)
    else from.delete(name(key))
  }
  link(neighbour(prev) ?? parent, neighbour(prev) ? 'Next' : 'First', next)
  link(neighbour(next) ?? parent, neighbour(next) ? 'Prev' : 'Last', prev)
  countShown(doc, parent, -1)
}

function append(
  doc: PDFDocument,
  add: { title: string; pageIndex: number; top?: number | null },
): void {
  const page = doc.getPages()[add.pageIndex]!
  let root = rootOf(doc)
  let rootRef = doc.catalog.get(name('Outlines'))
  if (!root || !(rootRef instanceof PDFRef)) {
    root ??= doc.context.obj({ Type: 'Outlines' })
    rootRef = doc.context.register(root)
    doc.catalog.set(name('Outlines'), rootRef)
  }
  const entry = doc.context.obj({
    Title: PDFHexString.fromText(add.title.trim()),
    Parent: rootRef,
    Dest: [
      page.ref,
      name('XYZ'),
      0,
      typeof add.top === 'number' ? roundInkCoord(add.top) : null,
      null,
    ],
  })
  markBookmark(entry)
  const ref = doc.context.register(entry)
  const last = root.get(name('Last'))
  const lastEntry = last && doc.context.lookup(last)
  if (last && lastEntry instanceof PDFDict) {
    lastEntry.set(name('Next'), ref)
    entry.set(name('Prev'), last)
  } else {
    root.set(name('First'), ref)
  }
  root.set(name('Last'), ref)
  countShown(doc, root, 1)
}

/**
 * Removes and renames by place and title (one whose title no longer matches is left alone), then
 * adds. A new bookmark on a page the same save deletes is dropped, as `outline` entries are.
 */
export function applyBookmarkEdits(
  doc: PDFDocument,
  edits: BookmarkEdits,
  deleted: ReadonlySet<number>,
): void {
  const saved = bookmarksOf(doc)
  const find = (ref: SavedBookmarkRef): Entry | undefined => {
    const entry = saved[ref.index]
    return entry && titleOf(doc, entry.dict) === ref.title ? entry : undefined
  }
  // looked up before anything changes: a place counts the bookmarks as saved
  const gone = (edits.remove ?? []).flatMap((ref) => find(ref) ?? [])
  for (const { to, ...ref } of edits.rename ?? []) {
    const title = to.trim()
    if (title) find(ref)?.dict.set(name('Title'), PDFHexString.fromText(title))
  }
  for (const entry of gone) {
    detach(doc, entry)
    // nothing points at it now, and its title must not stay in the file
    doc.context.delete(entry.ref)
  }
  for (const add of edits.add ?? []) {
    if (add.title.trim() === '' || deleted.has(add.pageIndex)) continue
    if (doc.getPages()[add.pageIndex]) append(doc, add)
  }
}
