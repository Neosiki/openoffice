/**
 * A PDF kept open for its text, one page at a time.
 *
 * pdf2docx's `extractIrDocument` reads a whole document at once, because a
 * running head only shows as one next to other pages. Here each page is read
 * on its own from the open document, with the pages around it looked at just
 * for their edges and letter sizes. The steps for the page itself are the
 * same functions in the same order (extractPage → detectFurniture →
 * analyzePage → planFigures); tests/pdf-flow-engine.test.ts holds the result
 * to the document tree's.
 *
 * Everything here is synchronous PDFium work in the engine worker. The file's
 * bytes stay in the wasm heap while the document is open; closing gives them
 * back to it (the heap itself goes when the worker ends).
 */
import {
  analyzePage,
  detectFurniture,
  PAGE_CONFIDENCE_MIN,
  type FurniturePage,
} from '../../../../../../../../packages/pdf2docx/src/analyze'
import {
  extractPage,
  PdfLoadError,
  type ExtractedPage,
  type PdfiumModule,
} from '../../../../../../../../packages/pdf2docx/src/extract'
import { inReadingOrder } from '../../../../../../../../packages/pdf2docx/src/extract/upside-down'
import { isWrittenDown } from '../../../../../../../../packages/pdf2docx/src/extract/written-down'
import { intersectArea } from '../../../../../../../../packages/pdf2docx/src/geometry'
import type { PdfChar } from '../../../../../../../../packages/pdf2docx/src/ir'
import { scriptOf } from '../../../../../../../../packages/pdf2docx/src/script'
import {
  planFigures,
  type FigurePlan,
} from '../../../../../../../../packages/pdf-structure/src/tree/figures'
import {
  readBookmarks,
  type RawBookmark,
  type TreePdfium,
} from '../../../../../../../../packages/pdf-structure/src/tree/pdfium-doc'
import { PageFrame } from '../../../../../../../../packages/pdf-structure/src/writeback/pdfium'
import type { FlowPage } from '../types'
import { lightPdfium, NO_PICTURE_SCALE } from './lightPdfium'
import { numberedText } from './numberedLines'
import { flowPageOf, type SizeCounts } from './page'
import { OFF_DIRECTION, turnToUpright } from './turnedPages'

/** pages looked at for running heads: this one and its neighbours, so left and right pages both repeat */
const WINDOW_PAGES = 9
/** page edge (points) running heads stand in; pdf2docx looks at the first 96 */
const EDGE_PT = 110
/** every so many letters one has its size read, on a neighbouring page */
const SIZE_SAMPLE = 8
/** neighbouring pages remembered */
const KEPT_EDGES = 32
/** an image over this share of the page is the scan the page's text was recognized from */
const SCAN_COVER = 0.8

/** What a page's neighbours need to know of it */
interface PageEdges {
  furniture: FurniturePage
  sizes: SizeCounts
}

const FPDF_ERR_PASSWORD = 4

export class FlowDocument {
  readonly pageCount: number
  private readonly light: PdfiumModule
  private readonly edges = new Map<number, PageEdges>()
  private bookmarks: RawBookmark[] | null = null

  private constructor(
    private readonly m: PdfiumModule,
    private readonly doc: number,
    private readonly bytesPtr: number,
  ) {
    this.pageCount = m._FPDF_GetPageCount(doc)
    this.light = lightPdfium(m)
  }

  /** Throws pdf2docx's PdfLoadError ('password-required' also for a wrong password) */
  static open(m: PdfiumModule, bytes: Uint8Array, password: string | undefined): FlowDocument {
    const ptr = m._malloc(bytes.length)
    if (!ptr) throw new RangeError('out of memory')
    m.HEAPU8.set(bytes, ptr)
    let doc: number
    if (password === undefined) doc = m._FPDF_LoadMemDocument(ptr, bytes.length, 0)
    else {
      const secret = new TextEncoder().encode(`${password}\0`)
      const at = m._malloc(secret.length)
      m.HEAPU8.set(secret, at)
      doc = m._FPDF_LoadMemDocument(ptr, bytes.length, at)
      m.HEAPU8.fill(0, at, at + secret.length)
      m._free(at)
    }
    if (!doc) {
      const error = m._FPDF_GetLastError()
      m._free(ptr)
      throw new PdfLoadError(error === FPDF_ERR_PASSWORD ? 'password-required' : 'corrupt', error)
    }
    return new FlowDocument(m, doc, ptr)
  }

  close(): void {
    this.m._FPDF_CloseDocument(this.doc)
    this.m._free(this.bytesPtr)
    this.edges.clear()
  }

  page(pageIndex: number): FlowPage {
    const none = (status: FlowPage['status'], reason?: string): FlowPage => ({
      pageIndex,
      status,
      ...(reason ? { reason } : {}),
      blocks: [],
    })
    if (!Number.isInteger(pageIndex) || pageIndex < 0 || pageIndex >= this.pageCount) {
      return none('empty')
    }
    let light = this.light
    let extracted: ExtractedPage
    try {
      extracted = extractPage(light, this.doc, pageIndex, { renderScale: NO_PICTURE_SCALE })
      // a page with a line or two is not called vertical, however it lies
      const reason = extracted.degradedReason
      const turn = !reason || reason === 'vertical-text' ? turnToUpright(extracted.chars) : 0
      if (turn > 0) {
        light = lightPdfium(this.m, turn)
        extracted = extractPage(light, this.doc, pageIndex, { renderScale: NO_PICTURE_SCALE })
        // the running head of a page with a table on its side
        const upright = extracted.chars.filter((c) => Math.abs(c.angle) <= OFF_DIRECTION)
        extracted.chars = inReadingOrder(upright)
      }
    } catch {
      // the page's own object is lost; the pages around it still read
      return none('degraded', 'unreadable')
    }
    keepRecognizedText(extracted)
    if (extracted.scanned) return none('scanned')
    if (extracted.degraded) return none('degraded', extracted.degradedReason)
    // the extraction has asked this of printed letters, not of those recognized in a scan
    const seen = extracted.chars.map((c) => ({ ...c, invisible: false }))
    if (isWrittenDown(seen)) return none('degraded', 'vertical-text')

    this.dropFurniture(extracted)
    const page = analyzePage(extracted, { wordMarks: true })
    const { frame, figures } = this.onPage(pageIndex, (handle) => ({
      frame: new PageFrame(light, handle),
      figures:
        extracted.paths.length > 0
          ? planFigures(light, handle, page, NO_PICTURE_SCALE)
          : ([] as FigurePlan[]),
    }))
    this.bookmarks ??= readBookmarks(this.m as TreePdfium, this.doc)
    const flow = flowPageOf({
      pageIndex,
      page,
      extracted,
      frame,
      figures,
      bookmarks: this.bookmarks,
      sizesAround: this.sizesAround(pageIndex),
    })
    // letters were on the page and none came through: say so rather than show it as blank
    if (extracted.textLost) return none('degraded', 'content-lost')
    if (page.confidence !== undefined && page.confidence < PAGE_CONFIDENCE_MIN) {
      return { ...flow, status: 'degraded', reason: 'low-confidence' }
    }
    return flow
  }

  private onPage<T>(index: number, use: (page: number) => T): T {
    const page = this.m._FPDF_LoadPage(this.doc, index)
    if (!page) throw new Error(`could not load page ${index + 1}`)
    try {
      return use(page)
    } finally {
      this.m._FPDF_ClosePage(page)
    }
  }

  /** the pages judged together with `index`; shifted, not cut, at either end of the document */
  private around(index: number): number[] {
    const count = Math.min(WINDOW_PAGES, this.pageCount)
    const first = Math.max(0, Math.min(index - (count >> 1), this.pageCount - count))
    return Array.from({ length: count }, (_, i) => first + i)
  }

  /** running heads, feet and page numbers leave the page's characters */
  private dropFurniture(extracted: ExtractedPage): void {
    const pages = this.around(extracted.index)
    const { drop } = detectFurniture(
      pages.map((i) => (i === extracted.index ? extracted : this.edgesOf(i).furniture)),
    )
    const gone = drop[pages.indexOf(extracted.index)]!
    if (gone.size === 0) return
    const { chars } = extracted
    const stays = numberedText(
      gone,
      chars,
      pages.flatMap((i) => (i === extracted.index ? [] : [this.edgesOf(i).furniture.chars])),
      this.bodySize(extracted),
    )
    extracted.chars = chars.filter((c) => !gone.has(c) || stays.has(c))
  }

  /** the size that most letters have, on this page and around it */
  private bodySize({ index, chars }: ExtractedPage): number {
    const sizes = new Map(this.sizesAround(index))
    for (const c of chars) {
      if (c.code <= 0x20) continue
      const size = Math.round(c.fontSize * 2) / 2
      sizes.set(size, (sizes.get(size) ?? 0) + 1)
    }
    return [...sizes].reduce((best, next) => (next[1] > best[1] ? next : best), [0, 0])[0]
  }

  private sizesAround(index: number): SizeCounts {
    const sizes = new Map<number, number>()
    for (const i of this.around(index)) {
      if (i === index) continue
      for (const [size, n] of this.edgesOf(i).sizes) sizes.set(size, (sizes.get(size) ?? 0) + n)
    }
    return sizes
  }

  private edgesOf(index: number): PageEdges {
    let edges = this.edges.get(index)
    if (edges) this.edges.delete(index)
    else edges = this.readEdges(index)
    // most recently used last
    this.edges.set(index, edges)
    if (this.edges.size > KEPT_EDGES) this.edges.delete(this.edges.keys().next().value!)
    return edges
  }

  /** the characters near the page's top and bottom, and a sample of the letter sizes */
  private readEdges(index: number): PageEdges {
    const { m } = this
    const chars: PdfChar[] = []
    const sizes = new Map<number, number>()
    let heightPt = 0
    try {
      this.onPage(index, (page) => {
        const frame = new PageFrame(m, page)
        heightPt = frame.heightPt
        const text = m._FPDFText_LoadPage(page)
        if (!text) return
        // 4 doubles (box), 2 doubles (origin), 6 floats (matrix)
        const p = m._malloc(72)
        try {
          const scaleOf = (i: number): number => {
            if (!m._FPDFText_GetMatrix(text, i, p + 48)) return 1
            const f = (p + 48) >> 2
            return Math.hypot(m.HEAPF32[f + 2]!, m.HEAPF32[f + 3]!) || 1
          }
          const count = m._FPDFText_CountChars(text)
          for (let i = 0; i < count; i++) {
            if (!m._FPDFText_GetCharBox(text, i, p, p + 8, p + 16, p + 24)) continue
            const d = p >> 3
            const box = frame.rectToDisplay({
              x0: m.HEAPF64[d]!,
              x1: m.HEAPF64[d + 1]!,
              y0: m.HEAPF64[d + 2]!,
              y1: m.HEAPF64[d + 3]!,
            })
            const edge = box.y0 < EDGE_PT || box.y1 > heightPt - EDGE_PT
            const sampled = i % SIZE_SAMPLE === 0
            if (!edge && !sampled) continue
            const code = m._FPDFText_GetUnicode(text, i)
            const fontSize = m._FPDFText_GetFontSize(text, i) * scaleOf(i)
            if (sampled && code > 0x20) {
              const size = Math.round(fontSize * 2) / 2
              sizes.set(size, (sizes.get(size) ?? 0) + SIZE_SAMPLE)
            }
            if (!edge) continue
            m._FPDFText_GetCharOrigin(text, i, p + 32, p + 40)
            const [originX, originY] = frame.toDisplay(m.HEAPF64[d + 4]!, m.HEAPF64[d + 5]!)
            chars.push({
              code,
              text: code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '',
              box,
              looseBox: box,
              originX,
              originY,
              angle: 0,
              fontSize,
              fontWeight: 400,
              fontFamily: '',
              italic: false,
              color: '000000',
              isGenerated: m._FPDFText_IsGenerated(text, i) === 1,
              isHyphen: false,
              script: scriptOf(code),
            })
          }
        } finally {
          m._free(p)
          m._FPDFText_ClosePage(text)
        }
      })
    } catch {
      // a page that cannot be read says nothing about its neighbours
    }
    return { furniture: { index, heightPt, chars }, sizes }
  }
}

/**
 * A scan stored in layers (paper, ink, colour) with recognized text over it
 * counts as a picture for a Word file, where text and picture would print
 * twice. Here the picture stays on the page and its text is what is wanted.
 */
function keepRecognizedText(extracted: ExtractedPage): void {
  if (!extracted.ocrImageKept) return
  extracted.scanned = false
  const page = { x0: 0, y0: 0, x1: extracted.widthPt, y1: extracted.heightPt }
  const area = extracted.widthPt * extracted.heightPt
  extracted.images = extracted.images.filter(
    (image) => intersectArea(image.box, page) < SCAN_COVER * area,
  )
}
