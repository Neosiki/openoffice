/**
 * PDFium as pdf2docx's page extraction sees it when only the text is wanted.
 *
 * The extraction also makes the pictures of a page: every image object decoded
 * and stored as PNG, page backgrounds and vector drawings painted. The flow
 * keeps their places and throws the pixels away, so this view of the module
 * hands out tiny stand-ins instead: a page of photos then costs about what a
 * page of text does. The decisions the extraction takes from pixels (is this
 * background white, does a picture over the text let it through) still get
 * real ones, painted small.
 */
import type { PdfiumModule } from '../../../../../../../../packages/pdf2docx/src/extract/pdfium'
import { withAlloc } from '../../../../../../../../packages/pdf2docx/src/extract/pdfium'

/**
 * Pass as the extraction's `renderScale`: its fallback pictures (a scanned
 * page, a drawing) come out one pixel large, and nothing is painted on those.
 */
export const NO_PICTURE_SCALE = 1e-6

/** pixels a bitmap may have before it is painted smaller (checks of small print stay below) */
const MAX_PIXELS = 200_000
/** long side of the real picture an image over the page is judged by */
const JUDGED_SIDE = 64
/** side of the stand-in for every other image: enough that the part a clip leaves is never nothing */
const STAND_IN_SIDE = 64
/** an image over this share of both sides of the page can lie over its text */
const COVERS_PAGE = 0.9
/** fewer characters than this and there is no text an image could lie over (pdf2docx's scan rule) */
const MIN_TEXT_CHARS = 3

/** `turn`: quarter turns clockwise added to every page's own, for a page whose text lies on its side */
export function lightPdfium(m: PdfiumModule, turn = 0): PdfiumModule {
  // reads through to the module, HEAP views replaced on memory growth included
  const light = Object.create(m) as PdfiumModule
  /** bitmaps made smaller than asked: how much */
  const shrunk = new Map<number, number>()
  /** one-pixel bitmaps: never painted */
  const dots = new Set<number>()
  let textChars = 0

  light._FPDFText_CountChars = (textPage) => (textChars = m._FPDFText_CountChars(textPage))

  light._FPDFBitmap_Create = (width, height, alpha) => {
    const by = Math.min(1, Math.sqrt(MAX_PIXELS / (width * height)))
    const bitmap = m._FPDFBitmap_Create(
      Math.max(1, Math.round(width * by)),
      Math.max(1, Math.round(height * by)),
      alpha,
    )
    if (bitmap && by < 1) shrunk.set(bitmap, by)
    if (bitmap && width * height === 1) dots.add(bitmap)
    return bitmap
  }
  light._FPDFBitmap_Destroy = (bitmap) => {
    shrunk.delete(bitmap)
    dots.delete(bitmap)
    m._FPDFBitmap_Destroy(bitmap)
  }
  light._FPDF_RenderPageBitmap = (bitmap, page, x, y, width, height, rotate, flags) => {
    if (dots.has(bitmap)) return
    const by = shrunk.get(bitmap) ?? 1
    const at = (v: number) => Math.round(v * by)
    m._FPDF_RenderPageBitmap(
      bitmap,
      page,
      at(x),
      at(y),
      Math.max(1, at(width)),
      Math.max(1, at(height)),
      (rotate + turn) % 4,
      flags,
    )
  }
  if (turn > 0) light._FPDFPage_GetRotation = (page) => (m._FPDFPage_GetRotation(page) + turn) % 4
  if (turn % 2 === 1) {
    light._FPDF_GetPageWidthF = (page) => m._FPDF_GetPageHeightF(page)
    light._FPDF_GetPageHeightF = (page) => m._FPDF_GetPageWidthF(page)
  }

  const standIn = (): number => {
    const bitmap = m._FPDFBitmap_Create(STAND_IN_SIDE, STAND_IN_SIDE, 0)
    if (bitmap) m._FPDFBitmap_FillRect(bitmap, 0, 0, STAND_IN_SIDE, STAND_IN_SIDE, 0xffffffff)
    return bitmap
  }

  const coversPage = (page: number, obj: number): boolean =>
    withAlloc(m, 16, (p) => {
      if (!m._FPDFPageObj_GetBounds(obj, p, p + 4, p + 8, p + 12)) return false
      const [l, b, r, t] = m.HEAPF32.subarray(p >> 2, (p >> 2) + 4)
      const quarter = m._FPDFPage_GetRotation(page) % 2 === 1
      const w = quarter ? m._FPDF_GetPageHeightF(page) : m._FPDF_GetPageWidthF(page)
      const h = quarter ? m._FPDF_GetPageWidthF(page) : m._FPDF_GetPageHeightF(page)
      return r! - l! >= COVERS_PAGE * w && t! - b! >= COVERS_PAGE * h
    })

  /** the image painted on a bitmap about JUDGED_SIDE long, its transparency kept */
  const judged = (doc: number, page: number, obj: number): number =>
    withAlloc(m, 24, (p) => {
      if (!m._FPDFPageObj_GetMatrix(obj, p)) return standIn()
      const own = Array.from(m.HEAPF32.subarray(p >> 2, (p >> 2) + 6))
      const side = Math.max(Math.hypot(own[0]!, own[1]!), Math.hypot(own[2]!, own[3]!), 1)
      const set = (by: number) => {
        // the bitmap's size follows the matrix; where the image sits does not matter
        for (let i = 0; i < 6; i++) m.HEAPF32[(p >> 2) + i] = own[i]! * (i < 4 ? by : 1)
        m._FPDFPageObj_SetMatrix(obj, p)
      }
      set(Math.min(1, JUDGED_SIDE / side))
      try {
        return m._FPDFImageObj_GetRenderedBitmap(doc, page, obj)
      } finally {
        set(1)
      }
    })

  light._FPDFImageObj_GetRenderedBitmap = (doc, page, obj) =>
    textChars >= MIN_TEXT_CHARS && coversPage(page, obj) ? judged(doc, page, obj) : standIn()
  // no natural size and no encoding named: the stand-in is taken as it is
  light._FPDFImageObj_GetImagePixelSize = () => 0
  light._FPDFImageObj_GetImageFilterCount = () => 0
  return light
}
