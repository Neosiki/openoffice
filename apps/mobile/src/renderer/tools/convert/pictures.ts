/**
 * PDF pages → one PNG or JPEG each, in the tools worker, drawn as text
 * recognition draws them: with everything written or drawn on the page.
 */
import { PAGE_MISSING } from '../../../../../../packages/pdf2docx/src/extract/lost-page'
import { encodeRgbaPng } from '../../../../../../packages/pdf2docx/src/extract/png'
import type { EnginePdfium } from '../engine/core'
import { computeOcrRenderSize, renderPageRgb } from '../engine/ocr'
import { samplesToRgba, type PictureOps } from '../engine/picture'
import type { ConvertedPage } from '../engine/types'
import { DEFAULT_PICTURE_DPI, JPG_QUALITY } from './choices'
import { koreanFontsOf } from './koreanFonts'

const MIN_DPI = 36
const MAX_DPI = 600
/** long side of a picture at most (the PC's limit) */
const MAX_SIDE = 8192
/** pixels of a picture at most: iOS gives no canvas over 4096 x 4096, and a JPEG is made on one */
const MAX_PIXELS = 4096 * 4096

const within = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value))

export interface PagePicture {
  /** 1-based */
  page: number
  bytes: Uint8Array
}

/**
 * `pages`: 1-based. A page that cannot be drawn has no picture and is
 * 'degraded', one the file does not have is 'lost'. `withDocument` opens the document for a while.
 */
export async function pagesToPictures(
  m: EnginePdfium,
  withDocument: (use: (doc: number) => Promise<void>) => Promise<void>,
  pages: readonly number[],
  options: { format: 'png' | 'jpg'; dpi?: number; quality?: number },
  recode: PictureOps['recode'],
  onProgress?: (done: number, total: number) => void,
): Promise<{ pictures: PagePicture[]; pages: ConvertedPage[] }> {
  const dpi = within(options.dpi || DEFAULT_PICTURE_DPI, MIN_DPI, MAX_DPI)
  const quality = within(options.quality || JPG_QUALITY.medium, 1, 100)
  const pictures: PagePicture[] = []
  const results: ConvertedPage[] = []

  const encode = async ({ rgb, width, height }: Drawn): Promise<Uint8Array> => {
    if (options.format === 'png') {
      const rgba = samplesToRgba(rgb, 3, width * height)
      return encodeRgbaPng(new Uint8Array(rgba.buffer), width, height)
    }
    const made = await recode(
      { kind: 'raw', samples: rgb, width, height, components: 3 },
      { longSide: Math.max(width, height), quality },
    )
    if (!made) throw new Error('this web view made no JPEG')
    return made.jpeg
  }

  const fonts = koreanFontsOf(m)
  while (results.length < pages.length) {
    if (fonts.wanted) await fonts.load()
    await fonts.during(() =>
      withDocument(async (doc) => {
        while (results.length < pages.length) {
          const number = pages[results.length]!
          const page = m._FPDF_LoadPage(doc, number - 1)
          const drawn = page ? draw(m, page, dpi) : null
          if (page) m._FPDF_ClosePage(page)
          if (fonts.wanted) return
          if (drawn) {
            pictures.push({ page: number, bytes: await encode(drawn) })
            const lower = drawn.dpi < dpi ? { dpi: drawn.dpi } : {}
            results.push({ page: number, status: 'ok', ...lower })
          } else if (page) results.push({ page: number, status: 'degraded', reason: 'unreadable' })
          else results.push({ page: number, status: 'lost', reason: PAGE_MISSING })
          onProgress?.(results.length, pages.length)
        }
      }),
    )
  }
  return { pictures, pages: results }
}

interface Drawn {
  rgb: Uint8Array
  width: number
  height: number
  dpi: number
}

function draw(m: EnginePdfium, page: number, dpi: number): Drawn | null {
  const widthPt = m._FPDF_GetPageWidthF(page)
  const heightPt = m._FPDF_GetPageHeightF(page)
  const long = Math.max(widthPt, heightPt)
  const short = Math.max(1, Math.min(widthPt, heightPt))
  const side = Math.min(MAX_SIDE, Math.floor(Math.sqrt((MAX_PIXELS * long) / short)))
  const { width, height } = computeOcrRenderSize(widthPt, heightPt, dpi, side)
  const rgb = renderPageRgb(m, page, width, height)
  if (!rgb) return null
  const made = Math.max(width, height) < side ? dpi : Math.floor((side * 72) / long)
  return { rgb, width, height, dpi: Math.min(dpi, made) }
}
