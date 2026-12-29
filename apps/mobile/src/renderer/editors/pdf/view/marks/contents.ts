// The table of contents: read from the file with where each entry leads, or taken from the unsaved
// one, as rows for a list. What it takes to write it anew is in contentsEdit.ts.
import type { PDFDocumentProxy } from 'pdfjs-dist'
import type { SavedBookmark } from '../../../../../../../pdf/src/main/bookmarks'
import type { OutlineEntryInput } from '../../../../../../../pdf/src/shared/ipc'
import {
  MAX_OUTLINE_DEPTH,
  type OutlineNode,
} from '../../../../../../../pdf/src/renderer/OutlinePanel'
import { contentsWithout } from '../bookmarks'
import { safeExternalUrl } from '../outline'

export interface ContentsRow {
  readonly key: string
  readonly title: string
  /** 0 for top-level entries. */
  readonly depth: number
  readonly bold: boolean
  readonly italic: boolean
  /** 0-based original page index; null when it leads to none that can be found. */
  readonly pageIndex: number | null
  /** How high on the page, user space; null for its start. */
  readonly top: number | null
  /** An address the entry opens instead. */
  readonly url: string | null
  /** It does something else than lead to a page, even if that is not done here: not to be rewritten. */
  readonly external: boolean
}

type Dest = readonly unknown[]

/** What PDF.js tells of an entry that does something else than lead to a page. */
const OTHER_DEEDS = ['url', 'unsafeUrl', 'action', 'attachment', 'setOCGState'] as const
type OtherDeed = Exclude<(typeof OTHER_DEEDS)[number], 'url'>

/** Outline nodes with their items always there. */
interface FileNode extends Omit<OutlineNode, 'items'>, Partial<Record<OtherDeed, unknown>> {
  readonly title: string
  readonly items: readonly FileNode[]
}

const complete = (nodes: readonly OutlineNode[]): FileNode[] =>
  nodes.map((node) => ({ ...node, items: complete(node.items ?? []) }))

/** The height in an explicit destination, where its kind has one. */
export function destTop(dest: Dest): number | null {
  const kind = (dest[1] as { name?: string } | undefined)?.name
  const value = kind === 'XYZ' ? dest[3] : kind === 'FitH' || kind === 'FitBH' ? dest[2] : null
  return typeof value === 'number' ? value : null
}

type PageFinder = (ref: unknown) => Promise<number | null>
const finders = new WeakMap<PDFDocumentProxy, PageFinder>()

/** Asks the file for each page once: the entries of a chapter lead to the same few. */
function pageFinder(doc: PDFDocumentProxy): PageFinder {
  const known = finders.get(doc)
  if (known) return known
  const pages = new Map<string, Promise<number | null>>()
  const find = (ref: unknown): Promise<number | null> => {
    if (typeof ref === 'number') return Promise.resolve(ref < doc.numPages ? ref : null)
    const key = JSON.stringify(ref)
    let page = pages.get(key)
    if (!page) {
      page = doc.getPageIndex(ref as Parameters<PDFDocumentProxy['getPageIndex']>[0]).then(
        (index) => index,
        () => null,
      )
      pages.set(key, page)
    }
    return page
  }
  finders.set(doc, find)
  return find
}

const files = new WeakMap<PDFDocumentProxy, Promise<FileNode[]>>()

/** The outline as the file has it, once for each open document. */
function fileOutline(doc: PDFDocumentProxy): Promise<FileNode[]> {
  let outline = files.get(doc)
  if (!outline) {
    outline = doc.getOutline().then(
      (nodes) => complete((nodes ?? []) as OutlineNode[]),
      () => [],
    )
    files.set(doc, outline)
  }
  return outline
}

/** The file's contents without the person's own bookmarks, deeper levels than the PC shows left out. */
export async function readContents(
  doc: PDFDocumentProxy,
  saved: readonly Pick<SavedBookmark, 'path' | 'title'>[],
): Promise<ContentsRow[]> {
  const nodes = contentsWithout(await fileOutline(doc), saved)
  const pageOf = pageFinder(doc)
  const rows: Promise<ContentsRow>[] = []
  const place = async (dest: unknown) => {
    const found = typeof dest === 'string' ? await doc.getDestination(dest).catch(() => null) : dest
    if (!Array.isArray(found)) return { pageIndex: null, top: null }
    return { pageIndex: await pageOf(found[0]), top: destTop(found) }
  }
  const walk = (list: readonly FileNode[], depth: number, above: string) => {
    list.forEach((node, i) => {
      const key = `${above}${i}`
      rows.push(
        place(node.dest).then((at) => ({
          key,
          title: node.title,
          depth,
          bold: node.bold === true,
          italic: node.italic === true,
          ...at,
          url: safeExternalUrl(node.url),
          external: OTHER_DEEDS.some((deed) => node[deed] !== undefined && node[deed] !== null),
        })),
      )
      if (depth < MAX_OUTLINE_DEPTH) walk(node.items, depth + 1, `${key}.`)
    })
  }
  walk(nodes, 0, '')
  return Promise.all(rows)
}

/** The contents written anew and not saved yet. */
export function pendingContents(outline: readonly OutlineEntryInput[]): ContentsRow[] {
  const rows: ContentsRow[] = []
  const walk = (list: readonly OutlineEntryInput[], depth: number, above: string) => {
    list.forEach((entry, i) => {
      const key = `${above}${i}`
      rows.push({
        key,
        title: entry.title,
        depth,
        bold: false,
        italic: false,
        pageIndex: entry.nowhere ? null : entry.pageIndex,
        top: entry.top ?? null,
        url: null,
        external: false,
      })
      walk(entry.children ?? [], depth + 1, `${key}.`)
    })
  }
  walk(outline, 0, '')
  return rows
}

/** Where the person reads: a page by its place among those shown, and how far down it (0..1). */
export interface ReadingPlace {
  readonly position: number
  readonly fraction: number
}

/**
 * The entry the reading place is under: of those that begin at or before it the furthest one, and
 * of two that begin together the later, which is the narrower one. -1 before the first.
 */
export function rowAt(
  rows: readonly ContentsRow[],
  at: ReadingPlace,
  /** Where an entry begins; null when it leads nowhere. */
  placeOf: (row: ContentsRow) => ReadingPlace | null,
): number {
  let best = -1
  let from: ReadingPlace = { position: -1, fraction: 0 }
  rows.forEach((row, i) => {
    const begins = placeOf(row)
    if (!begins) return
    const after = (a: ReadingPlace, b: ReadingPlace) =>
      a.position > b.position || (a.position === b.position && a.fraction > b.fraction)
    if (after(begins, at) || after(from, begins)) return
    best = i
    from = begins
  })
  return best
}
