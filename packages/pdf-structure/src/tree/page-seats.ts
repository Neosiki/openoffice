/**
 * Copies of chosen pages of a document that has lost some of its pages. How
 * the pages are numbered then is told in pdf-ops/src/page-seats.ts.
 */
import { PDFDocument } from 'pdf-lib'
import { PdfLoadError, withPdfDocument } from '../../../pdf2docx/src/extract/pdfium'
import { subsetWithPdfium, type TreePdfium } from './pdfium-doc'

/** an empty page put at a lost one's seat needs some size; nobody sees it */
const SEAT_SIZE: [number, number] = [612, 792]

/** those of the 0-based pages that PDFium cannot open */
export function lostPagesOf(m: TreePdfium, doc: number, indices: readonly number[]): number[] {
  return indices.filter((index) => {
    const page = m._FPDF_LoadPage(doc, index)
    if (page) m._FPDF_ClosePage(page)
    return !page
  })
}

/** the PDF with an empty page at each of these 0-based places, which count them in */
export async function withEmptySeats(
  pdf: Uint8Array,
  places: readonly number[],
): Promise<Uint8Array> {
  if (places.length === 0) return pdf
  const doc = await PDFDocument.load(pdf, { updateMetadata: false })
  for (const place of [...places].sort((a, b) => a - b)) doc.insertPage(place, SEAT_SIZE)
  return doc.save()
}

export interface ChosenPages {
  bytes: Uint8Array
  /** 0-based pages of `bytes` that hold the seat of a page the file has lost */
  lostPages: number[]
}

/**
 * Chosen 0-based pages of a document pdf-lib cannot copy them from: PDFium
 * copies those that are there, and the lost ones keep their seats. Throws
 * PdfLoadError when all of them are lost.
 */
export async function copyKeepingSeats(
  m: TreePdfium,
  pdf: Uint8Array,
  indices: readonly number[],
  password?: string,
): Promise<ChosenPages> {
  const { lost, copy } = withPdfDocument(
    m,
    pdf,
    (doc) => {
      const gone = lostPagesOf(m, doc, indices)
      if (gone.length === indices.length) throw new PdfLoadError('corrupt', 0)
      const there = indices.filter((i) => !gone.includes(i))
      return { lost: gone, copy: subsetWithPdfium(m, doc, there) }
    },
    password,
  )
  if (!copy) throw new Error('could not copy the selected pages')
  const lostPages = lost.map((i) => indices.indexOf(i))
  return { bytes: await withEmptySeats(copy, lostPages), lostPages }
}
