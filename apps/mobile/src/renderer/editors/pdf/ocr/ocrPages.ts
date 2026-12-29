// What on-device text recognition read from the scanned pages of one open PDF, kept beside its
// document model and never inside it: reading a scan does not change the document. Find, the text
// selection, the text highlighter and the AI lay these pages over the file's own text, as the PC
// lays `ocrPages` over its search index (apps/pdf/src/renderer/App.tsx `getSearchIndex`).
import {
  buildOcrPageData,
  collectOcrBakeInserts,
  type OcrPageData,
} from '../../../../../../pdf/src/renderer/ocr-layer'
import { pdfToView, viewToPdf, type PageGeom } from '../../../../../../pdf/src/renderer/annotations'
import { measurePt } from '../../../../../../pdf/src/renderer/text-wrap'
import type { PageEntry, SearchIndex } from '../../../../../../pdf/src/renderer/search'
import type { PdfOcrLine, TextInsertInput } from '../../../../../../pdf/src/shared/ipc'
import type { NormalizedOcrLine } from '../../../../../../pdf/src/shared/ocr-bake'
import type { TextRun } from '../features/annot/textRuns'

/** One recognized page. */
export interface OcrPage {
  readonly data: OcrPageData
  /** The runs the touch selection picks from, one per word. */
  readonly runs: readonly TextRun[]
  /**
   * The text layer was offered to the file already, and this page did not go in whole (the app's
   * fonts cannot draw every letter): it stays here and is not offered again.
   */
  readonly offered?: boolean
}

export interface OcrPages {
  get(pageIndex: number): OcrPage | undefined
  readonly size: number
  add(pageIndex: number, page: OcrPage): void
  /**
   * The page needs no reading: its text is in the file now, or it was read and is empty. `rot`
   * is how an empty page was turned then: turned another way it may have text after all.
   */
  settle(pageIndex: number, rot?: number): void
  /** Read already, with or without text, as it is turned now. */
  isSettled(pageIndex: number, rot: number): boolean
  /** How a page without text was turned when it was read; undefined for any other page. */
  emptyAt(pageIndex: number): number | undefined
  subscribe(listener: () => void): () => void
  /** Changes with every page added (for `useSyncExternalStore`). */
  version(): number
  /** The document is the one before it, saved: a pass that was under way goes on with this one. */
  continues: boolean
}

interface Store extends OcrPages {
  readonly pages: ReadonlyMap<number, OcrPage>
  has(pageIndex: number): boolean
}

function createOcrPages(): Store {
  const pages = new Map<number, OcrPage>()
  const settled = new Map<number, number | undefined>()
  const listeners = new Set<() => void>()
  let version = 0
  return {
    pages,
    get: (pageIndex) => pages.get(pageIndex),
    get size() {
      return pages.size
    },
    add(pageIndex, page) {
      pages.set(pageIndex, page)
      settled.set(pageIndex, undefined)
      version += 1
      for (const listener of [...listeners]) listener()
    },
    settle: (pageIndex, rot) => void settled.set(pageIndex, rot),
    isSettled: (pageIndex, rot) =>
      settled.has(pageIndex) && (settled.get(pageIndex) ?? rot) === rot,
    emptyAt: (pageIndex) => settled.get(pageIndex),
    has: (pageIndex: number) => settled.has(pageIndex),
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    version: () => version,
    continues: false,
  }
}

const byDocument = new WeakMap<object, Store>()

/** The recognized pages of `model`; a document opened again (after a save) starts with none. */
export function ocrPagesOf(model: object): OcrPages {
  let pages = byDocument.get(model)
  if (!pages) {
    pages = createOcrPages()
    byDocument.set(model, pages)
  }
  return pages
}

/** The file's text index with the recognized pages over it. */
export function indexWithOcr(model: object, index: SearchIndex): SearchIndex {
  const pages = byDocument.get(model)
  if (!pages || pages.size === 0) return index
  return index.map((entry: PageEntry, i) => pages.get(i)?.data.entry ?? entry)
}

/** The runs of a page: the recognized ones where the page was read, else the file's own. */
export function runsWithOcr(
  model: object,
  pageIndex: number,
  runs: readonly TextRun[],
): readonly TextRun[] {
  return byDocument.get(model)?.get(pageIndex)?.runs ?? runs
}

/**
 * The phone's recognizers give one box per line. Words get their share of it by the width their
 * letters usually have, so a hit or a selection sits near its word and not on an even split.
 * A line that stands upright (vertical writing) keeps its one box.
 */
function wordBoxes(line: NormalizedOcrLine, aspect: number): PdfOcrLine['chars'] {
  const { x0, y0, x1, y1 } = line.box
  const words = line.text.trim().split(/\s+/u)
  if (words.length < 2 || (y1 - y0) * aspect > x1 - x0) return undefined
  const widths = words.map((word) => measurePt(word, 100, 'sans-serif'))
  const space = measurePt(' ', 100, 'sans-serif')
  const total = widths.reduce((sum, w) => sum + w, space * (words.length - 1))
  if (!(total > 0)) return undefined
  const unit = (x1 - x0) / total
  const chars: NonNullable<PdfOcrLine['chars']> = []
  let x = x0
  words.forEach((text, i) => {
    // the PC reader's sign of a real space: a box without width
    if (i > 0) chars.push({ text: ' ', box: [x, y0, x, y1] })
    if (i > 0) x += space * unit
    chars.push({ text, box: [x, y0, x + widths[i]! * unit, y1] })
    x += widths[i]! * unit
  })
  return chars
}

/** One run per word; a word reaches up to the next one, so the space between them can be picked. */
function runsOf(data: OcrPageData, geom: PageGeom): TextRun[] {
  const boxes = data.words.map(({ rect }) => {
    const [ax, ay] = pdfToView(geom, rect[0], rect[1])
    const [bx, by] = pdfToView(geom, rect[2], rect[3])
    return {
      left: Math.min(ax, bx),
      right: Math.max(ax, bx),
      top: Math.min(ay, by),
      bottom: Math.max(ay, by),
    }
  })
  return data.words.flatMap(({ text }, i): TextRun[] => {
    const box = boxes[i]!
    const after = data.entry.text[data.entry.items[i]!.end]
    const spaced = after === ' '
    const right = spaced ? Math.max(box.right, boxes[i + 1]?.left ?? box.right) : box.right
    const [x, y] = viewToPdf(geom, box.left, box.bottom)
    const [ex, ey] = viewToPdf(geom, right, box.bottom)
    const [tx, ty] = viewToPdf(geom, box.left, box.top)
    const width = Math.hypot(ex - x, ey - y)
    const height = Math.hypot(tx - x, ty - y)
    if (!(width > 0) || !(height > 0)) return []
    return [
      {
        str: spaced ? `${text} ` : text,
        x,
        y,
        cos: (ex - x) / width,
        sin: (ey - y) / width,
        width,
        height,
        ascent: height,
        ...(after === '\n' ? { hasEOL: true } : {}),
      },
    ]
  })
}

/** Recognized lines (normalized to the shown page) → what the page's text is; null without any. */
export function ocrPageOf(lines: readonly NormalizedOcrLine[], geom: PageGeom): OcrPage | null {
  const upright = (((geom.rot % 360) + 360) % 360) % 180 === 0
  const aspect = upright ? geom.ph / geom.pw : geom.pw / geom.ph
  const data = buildOcrPageData(
    lines.map((line): PdfOcrLine => {
      const chars = wordBoxes(line, aspect)
      return {
        text: line.text,
        confidence: line.confidence ?? 1,
        box: [line.box.x0, line.box.y0, line.box.x1, line.box.y1],
        ...(chars ? { chars } : {}),
      }
    }),
    geom,
  )
  return data ? { data, runs: runsOf(data, geom) } : null
}

/**
 * The invisible text layer a save writes for the recognized pages (PC `collectOcrBakeInserts`).
 * `geomOf` answers null for a page the save leaves out.
 */
export function ocrTextLayer(
  model: object,
  geomOf: (pageIndex: number) => PageGeom | null,
): TextInsertInput[] {
  const pages = byDocument.get(model)
  if (!pages || pages.size === 0) return []
  const data = new Map<number, OcrPageData>()
  for (const [pageIndex, page] of pages.pages) {
    if (!page.offered) data.set(pageIndex, page.data)
  }
  return collectOcrBakeInserts(data, new Map(), (i) => geomOf(i) ?? undefined, new Map())
}

/**
 * After a save: the document opened again from the written bytes keeps what was read. `shown` is
 * the page order the save wrote (new index → old index). Pages whose text layer went in whole
 * have their text in the file; the others stay recognized here.
 */
export function carryOcrPages(
  from: object,
  to: object,
  shown: readonly number[],
  written: { readonly tried: boolean; readonly missing: ReadonlySet<number> },
): void {
  const old = byDocument.get(from)
  const next = ocrPagesOf(to)
  next.continues = true
  if (!old) return
  shown.forEach((oldIndex, newIndex) => {
    if (!old.has(oldIndex)) return
    const page = old.get(oldIndex)
    if (!page || (written.tried && !page.offered && !written.missing.has(oldIndex))) {
      next.settle(newIndex, old.emptyAt(oldIndex))
      return
    }
    next.add(newIndex, written.tried ? { ...page, offered: true } : page)
  })
}
