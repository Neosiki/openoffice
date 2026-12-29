/**
 * A page that the page list names but the file does not hold: it alone is
 * left out, it is told, and the pages after it keep their numbers.
 */
import JSZip from 'jszip'
import { PDFDocument } from 'pdf-lib'
import { describe, expect, it } from 'vitest'
import { convertPdfToDocx, convertPdfToPptx, convertPdfToXlsx, PdfLoadError } from '../src'
import { extractOrLost } from '../src/extract/lost-page'
import { extractIrDocument } from '../src/pipeline'
import { lostPagePdf } from './helpers/lost-page'
import { loadPdfium } from './helpers/wasm'

const PAGES = ['First page of the book', 'Second page of the book', 'Third page of the book']

const partsOf = async (bytes: Uint8Array): Promise<JSZip> => JSZip.loadAsync(bytes)
const documentXml = async (docx: Uint8Array): Promise<string> =>
  (await partsOf(docx)).file('word/document.xml')!.async('string')
const breaksIn = (xml: string): number =>
  (xml.match(/<w:pageBreakBefore\b|<w:br w:type="page"/g) ?? []).length

describe('a PDF that has lost one page', () => {
  it('converts the others to Word and says which page is gone', async () => {
    const pdfium = await loadPdfium()
    const pdf = await lostPagePdf({ pages: PAGES, lost: [2] })
    const seen: number[] = []
    const r = await convertPdfToDocx(pdf, { pdfium, onProgress: (page) => seen.push(page) })
    expect(r.pages).toBe(3)
    expect(r.pageResults.map((p) => [p.page, p.status, p.reason])).toEqual([
      [1, 'ok', undefined],
      [2, 'lost', 'page-missing'],
      [3, 'ok', undefined],
    ])
    expect(r.warnings).toContain('page 2: missing from the file, left out')
    expect(r.warnings.join()).not.toContain('image')
    expect(seen).toEqual([1, 2, 3])
    const xml = await documentXml(r.docx)
    expect(xml).toContain('First page')
    expect(xml).toContain('Third page')
    // one break between the two pages that are there, not an empty page as well
    expect(breaksIn(xml)).toBe(1)
  })

  it('does not begin with an empty page when the first one is gone', async () => {
    const pdfium = await loadPdfium()
    const r = await convertPdfToDocx(await lostPagePdf({ pages: PAGES, lost: [1] }), { pdfium })
    const xml = await documentXml(r.docx)
    expect(breaksIn(xml)).toBe(1)
    expect(xml.indexOf('Second page')).toBeLessThan(xml.search(/<w:pageBreakBefore\b|<w:br w:type/))
  })

  it('keeps links on their page, and makes one to the lost page plain text', async () => {
    const pdfium = await loadPdfium()
    const pdf = await lostPagePdf({
      pages: PAGES,
      lost: [2],
      links: [
        { from: 1, to: 3, text: 'See the third page' },
        { from: 1, to: 2, text: 'See the second page' },
        { from: 1, to: 2, text: 'Page two by number', byNumber: true },
      ],
    })
    const xml = await documentXml((await convertPdfToDocx(pdf, { pdfium })).docx)
    const anchors = [...xml.matchAll(/<w:hyperlink [^>]*w:anchor="([^"]+)"/g)].map((m) => m[1])
    const marks = [...xml.matchAll(/<w:bookmarkStart [^>]*w:name="([^"]+)"/g)].map((m) => m[1])
    expect(anchors.length).toBe(1)
    expect(marks).toContain(anchors[0])
    // the mark stands with the third page's text, after the first page's
    expect(xml.indexOf(`w:name="${anchors[0]}"`)).toBeGreaterThan(xml.indexOf('second page'))
    expect(xml).toContain('See the second page')
    expect(xml).toContain('Page two by number')
  })

  it('tells it on a sheet of its own in Excel, and the next sheet keeps its number', async () => {
    const pdfium = await loadPdfium()
    const r = await convertPdfToXlsx(await lostPagePdf({ pages: PAGES, lost: [2] }), { pdfium })
    const zip = await partsOf(r.xlsx)
    const names = [
      ...(await zip.file('xl/workbook.xml')!.async('string')).matchAll(
        /<sheet [^>]*name="([^"]+)"/g,
      ),
    ].map((m) => m[1])
    expect(names).toEqual(['Page 1', 'Page 2', 'Page 3'])
    const sheet = (n: number) => zip.file(`xl/worksheets/sheet${n}.xml`)!.async('string')
    expect(await sheet(2)).toContain('Page 2: missing from the PDF file')
    expect(await sheet(3)).toContain('Third page')
  })

  it('has no page number in the Word footer that the pages there would not have', async () => {
    const pdfium = await loadPdfium()
    const book = async (change: (doc: PDFDocument) => void) => {
      const doc = await PDFDocument.create()
      for (let n = 1; n <= 6; n++) {
        const page = doc.addPage([612, 792])
        page.drawText(`Page ${'one two three four five six'.split(' ')[n - 1]} of the book`, {
          x: 72,
          y: 600,
        })
        page.drawText(`- ${n} -`, { x: 290, y: 30, size: 9 })
      }
      await doc.flush()
      change(doc)
      const { docx } = await convertPdfToDocx(await doc.save({ addDefaultPage: false }), { pdfium })
      const parts = await partsOf(docx)
      const names = Object.keys(parts.files)
        .filter((name) => /footer\d*\.xml$/.test(name))
        .sort()
      const footers = await Promise.all(names.map((name) => parts.file(name)!.async('string')))
      return { footers, body: await documentXml(docx) }
    }
    const lose =
      (...at: number[]) =>
      (doc: PDFDocument) => {
        for (const ref of at.map((i) => doc.getPage(i).ref)) doc.context.delete(ref)
      }
    const cut =
      (...at: number[]) =>
      (doc: PDFDocument) => {
        for (const i of at) doc.removePage(i)
      }
    expect((await book(() => {})).footers.join()).toContain('PAGE')
    for (const at of [2, 0]) {
      const lost = await book(lose(at))
      expect(lost.footers.join()).not.toContain('PAGE')
      expect(lost).toEqual(await book(cut(at)))
    }
    // nothing after the last page to be wrong about
    expect((await book(lose(5))).footers.join()).toContain('PAGE')
  })

  it('makes a slide of every page that is there', async () => {
    const pdfium = await loadPdfium()
    const r = await convertPdfToPptx(await lostPagePdf({ pages: PAGES, lost: [1] }), { pdfium })
    const slides = Object.keys((await partsOf(r.pptx)).files).filter((n) =>
      /^ppt\/slides\/slide\d+\.xml$/.test(n),
    )
    expect(slides.length).toBe(2)
    expect(r.pageResults[0]).toEqual({ page: 1, status: 'lost', reason: 'page-missing' })
  })

  it('leaves the seat of the lost page in the analyzed document', async () => {
    const pdfium = await loadPdfium()
    const { irPages } = extractIrDocument(await lostPagePdf({ pages: PAGES, lost: [2] }), {
      pdfium,
    })
    expect(irPages.map((p) => [p.index, p.lost ?? false, p.blocks.length > 0])).toEqual([
      [0, false, true],
      [1, true, false],
      [2, false, true],
    ])
    expect([irPages[1]!.widthPt, irPages[1]!.heightPt]).toEqual([612, 792])
  })

  it('treats a page the caller calls lost as lost', async () => {
    const pdfium = await loadPdfium()
    const pdf = await lostPagePdf({ pages: PAGES, lost: [] })
    const { pageResults } = extractIrDocument(pdf, { pdfium, lostPages: [2] })
    expect(pageResults.map((p) => p.status)).toEqual(['ok', 'ok', 'lost'])
  })
})

describe('what is not a lost page', () => {
  it('fails as an unreadable file when no page is left', async () => {
    const pdfium = await loadPdfium()
    const pdf = await lostPagePdf({ pages: PAGES, lost: [1, 2, 3] })
    const failed = await convertPdfToDocx(pdf, { pdfium }).catch((e: unknown) => e)
    expect(failed).toBeInstanceOf(PdfLoadError)
    expect((failed as PdfLoadError).code).toBe('corrupt')
  })

  it('keeps a page with nothing on it', async () => {
    const pdfium = await loadPdfium()
    const pdf = await lostPagePdf({ pages: [PAGES[0]!, '', PAGES[2]!], lost: [] })
    const r = await convertPdfToDocx(pdf, { pdfium })
    expect(r.pageResults.map((p) => p.status)).toEqual(['ok', 'ok', 'ok'])
    expect(breaksIn(await documentXml(r.docx))).toBe(2)
  })

  it('lets every other failure through', () => {
    const broken = (): never => {
      throw new Error('memory access out of bounds')
    }
    expect(() => extractOrLost(1, false, broken)).toThrow('memory access out of bounds')
  })
})
