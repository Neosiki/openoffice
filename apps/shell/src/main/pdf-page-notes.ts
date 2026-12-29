/**
 * What a conversion of a PDF says about the pages that did not come out as
 * text: kept as a picture, or not in the file at all. One wording for the
 * export dialogs and for the results of the PDF tools window.
 */
import { formatPartPages } from '@genoffice/pdf-ops/split-plan'
import type { PageResult } from '../../../../packages/pdf2docx/src'
import type { MarkdownWarning } from '../../../../packages/pdf-structure/src'
import type { ConvertDocJobValue } from './pdf-structure/protocol'

export type PageNoteText = (
  key:
    | 'pdfPagesLostMsg'
    | 'pdfPagesLostDetail'
    | 'pdfDocxLocalDegradedDetail'
    | 'pdfXlsxLocalSkippedDetail'
    | 'pdfDocxLocalScannedDetail'
    | 'pdfPptxLocalScannedDetail'
    | 'pdfXlsxLocalScannedDetail',
  params?: Record<string, string>,
) => string

export interface PageNotice {
  message: string
  detail: string
}

/** 1, 2, 3, 7 → "1-3, 7": a line of results has little room */
const ranges = (pages: readonly number[]): string => formatPartPages(pages).replaceAll(',', ', ')

const numbersOf = (results: readonly PageResult[], ...status: PageResult['status'][]): number[] =>
  results.filter((r) => status.includes(r.status)).map((r) => r.page)

/** An export's notice with its lost pages told as well; null when there is nothing to tell. */
export function withLostPages(
  notice: PageNotice | null,
  results: readonly PageResult[],
  text: PageNoteText,
): PageNotice | null {
  const lost = numbersOf(results, 'lost')
  if (lost.length === 0) return notice
  const detail = text('pdfPagesLostDetail', { pages: ranges(lost) })
  return notice
    ? { message: notice.message, detail: `${notice.detail}\n\n${detail}` }
    : { message: text('pdfPagesLostMsg'), detail }
}

/** what a job of the tools window that writes another format gives back */
export type ConvertedPages =
  | Pick<ConvertDocJobValue, 'pageResults' | 'scannedDocument'>
  | { warnings?: readonly MarkdownWarning[] }

/** for a tool that writes a PDF without the pages its source has lost */
export const lostPagesOnly = (pages: readonly number[]): ConvertedPages => ({
  warnings: pages.map((page) => ({ kind: 'pageLost', page, message: '' })),
})

/** The same for one line of results: a sentence for each kind of page, none when all became text. */
export function pageNotes(format: string, value: ConvertedPages, text: PageNoteText): string[] {
  let images: number[]
  let lost: number[]
  let allImages: boolean
  if ('pageResults' in value) {
    images = numbersOf(value.pageResults, 'degraded', 'scanned')
    lost = numbersOf(value.pageResults, 'lost')
    allImages = value.scannedDocument
  } else {
    const pagesOf = (kind: MarkdownWarning['kind']): number[] =>
      (value.warnings ?? []).flatMap((w) => (w.kind === kind && 'page' in w ? [w.page] : []))
    images = pagesOf('pageAsImage')
    lost = pagesOf('pageLost')
    allImages = (value.warnings ?? []).some((w) => w.kind === 'allPagesAsImages')
  }
  const notes: string[] = []
  if (allImages) {
    notes.push(
      text(
        format === 'xlsx'
          ? 'pdfXlsxLocalScannedDetail'
          : format === 'pptx'
            ? 'pdfPptxLocalScannedDetail'
            : 'pdfDocxLocalScannedDetail',
      ),
    )
  } else if (images.length > 0) {
    notes.push(
      text(format === 'xlsx' ? 'pdfXlsxLocalSkippedDetail' : 'pdfDocxLocalDegradedDetail', {
        pages: ranges(images),
      }),
    )
  }
  if (lost.length > 0) notes.push(text('pdfPagesLostDetail', { pages: ranges(lost) }))
  return notes
}
