/**
 * The desktop's "current sheet PDF" pages, produced a few at a time.
 *
 * The desktop's `layoutSheetPrint` (apps/sheets/src/renderer/print-html.ts)
 * plans every page of the sheet, and reads the cells of a page and writes its
 * markup only when that page is asked for. The desktop puts all of them into
 * one HTML document, or a few parts for a big sheet, and refuses a print area
 * over 50,000 cells unless it is told otherwise. The phone cannot hold that
 * document, so it asks for one batch of pages, has the desktop's
 * `assemblePrintHtml` put just those together (page numbers count the whole
 * job), and lets them go before the next. Every page's markup is the
 * desktop's; `tests/sheets-pdf-pages.test.ts` compares them.
 */
import type { PrintPage } from '../../../../../../sheets/src/renderer/print-paginate'
import type { EffectivePageSetup } from '../../../../../../sheets/src/renderer/print-settings'
import {
  pcPrintHtml,
  type HeaderFooterPictures,
  type PaperGeometry,
  type PrintVisualSnapshot,
  type PrintWorksheet,
} from './pcPrintModules'

const { assemblePrintHtml, layoutSheetPrint } = pcPrintHtml

export interface PageJobInput {
  readonly worksheet: PrintWorksheet
  readonly setup: EffectivePageSetup
  readonly breaks: { rowBreaks: readonly number[]; colBreaks: readonly number[] } | null
  readonly fileName: string
  readonly sheetName: string
  readonly pictures: HeaderFooterPictures
  /** Pictures, charts and shapes over the cells. */
  readonly visuals: PrintVisualSnapshot
  readonly now: Date
}

/** Pages of a batch, in job order. */
export interface PageBatch {
  readonly pages: readonly PrintPage[]
  /** The desktop's print HTML for these pages only (numbered within the whole job). */
  readonly html: string
}

export interface PageJob {
  readonly pages: readonly PrintPage[]
  /** Content scale (fit-to-page resolved). */
  readonly scale: number
  readonly paper: PaperGeometry
  /** The pages, `batchPages` at a time. */
  batches(batchPages: number): Generator<PageBatch, void, undefined>
}

/** Plans the sheet's pages, without reading any cell value yet. */
export function planPageJob(input: PageJobInput): PageJob {
  const laid = layoutSheetPrint(
    input.worksheet,
    input.setup,
    input.fileName,
    input.sheetName,
    input.pictures,
    input.visuals,
    { breaks: input.breaks, now: input.now },
  )
  const pages = laid.pages.map((record) => record.page)
  return {
    pages,
    scale: laid.scale,
    paper: laid.paper,
    *batches(batchPages) {
      const size = Math.max(1, Math.floor(batchPages))
      for (let first = 0; first < pages.length; first += size) {
        const end = Math.min(pages.length, first + size)
        const { html } = assemblePrintHtml([laid], (jobPage) => jobPage > first && jobPage <= end)
        yield { pages: pages.slice(first, end), html }
      }
    },
  }
}
