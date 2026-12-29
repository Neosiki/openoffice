/**
 * A Word document's PDF: the phone's page view, a picture a page, with the text
 * that can be seen on it laid over unseen (decision 0271).
 *
 * The desktop's page view keeps far more in a page than it shows: neighboring
 * pages behind a clip, hidden and covered text, white letters. So nothing is
 * taken from the page as text; a character goes in only when taking it out of
 * the picture changes the picture (textLayer.ts).
 */
import type { Lang } from '@genoffice/i18n'
import { openRasterPdfFile, svgPageToJpeg } from '../../shared/pdfExport'
import { markFromSvg } from '../../shared/textLayer'
import type { DocxParsed } from '../contract'
import { PageFonts } from './pageFonts'
import { openPages } from './pageSource'
import { PageStage } from './pageStage'

export interface DocxPdfInput {
  /** The document as it is now, unsaved edits included; asked only when no pages are shown. */
  readonly parsed: () => Promise<DocxParsed>
  readonly embeddedFonts: DocxParsed['embeddedFonts']
  readonly lang: Lang
  readonly write: (bytes: Uint8Array) => Promise<void>
  readonly onProgress?: (done: number, total: number) => void
}

export interface DocxPdfResult {
  readonly pageCount: number
  /** Elements that are not, or not wholly, in the PDF. */
  readonly lost: number
}

export async function exportDocxPdf(input: DocxPdfInput): Promise<DocxPdfResult> {
  const source = await openPages(input.parsed, input.lang)
  const stage = new PageStage(source.root)
  try {
    const fonts = new PageFonts(input.embeddedFonts)
    const pdf = await openRasterPdfFile(input.write)
    const total = source.pages.length
    let lost = 0
    for (const [index, shown] of source.pages.entries()) {
      const page = await stage.draw(shown)
      lost += page.lost
      await pdf.addPage(
        await svgPageToJpeg(
          page.svg,
          await fonts.cssFor(page.families),
          page.width,
          page.height,
          (glyphs) => markFromSvg(page.svg, glyphs),
        ),
      )
      input.onProgress?.(index + 1, total)
      // Let the screen breathe between pages.
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
    await pdf.finish()
    return { pageCount: total, lost }
  } finally {
    stage.dispose()
    source.dispose()
  }
}
