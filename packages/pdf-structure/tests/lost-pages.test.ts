/**
 * The tree of a PDF that has lost pages: numbers stay the reader's, whether
 * the whole document is read or chosen pages of it.
 */
import { PDFDocument, PDFName } from 'pdf-lib'
import { describe, expect, it } from 'vitest'
import { PdfLoadError, withPdfDocument } from '../../pdf2docx/src/extract'
import { lostPagePdf } from '../../pdf2docx/tests/helpers/lost-page'
import { loadPdfium } from '../../pdf2docx/tests/helpers/wasm'
import { pageSeats } from '../../pdf-ops/src/page-seats'
import {
  aiReadPreselectPages,
  extractDocumentTree,
  lostPagesOf,
  treeToStructuredText,
  withEmptySeats,
  type DocumentTree,
} from '../src'

const PAGES = ['First page', 'Second page', 'Third page', 'Fourth page']

const wordsOn = (tree: DocumentTree): [number, string][] =>
  tree.blocks.flatMap((b) =>
    'runs' in b ? [[b.page, b.runs.map((r) => ('text' in r ? r.text : '')).join('')]] : [],
  )

describe('the tree of a PDF that has lost a page', () => {
  it('keeps the numbers and has no blocks at the lost seat', async () => {
    const pdfium = await loadPdfium()
    const pdf = await lostPagePdf({ pages: PAGES, lost: [2] })
    const { tree, fingerprints } = await extractDocumentTree(pdf, { pdfium })
    expect(tree.sourcePageCount).toBe(4)
    expect(tree.pages.map((p) => [p.page, p.status, p.reason])).toEqual([
      [1, 'text', undefined],
      [2, 'lost', 'page-missing'],
      [3, 'text', undefined],
      [4, 'text', undefined],
    ])
    expect(wordsOn(tree)).toEqual([
      [1, 'First page'],
      [3, 'Third page'],
      [4, 'Fourth page'],
    ])
    expect(tree.blocks.filter((b) => b.page === 2).map((b) => b.kind)).toEqual(['pageBreak'])
    expect(tree.warnings).toContain('page 2: missing from the file, left out')
    expect(new Set(fingerprints.map((f) => f.fingerprint)).size).toBe(4)
  })

  it('tells the AI that the page is not in the file', async () => {
    const pdfium = await loadPdfium()
    const { tree } = await extractDocumentTree(await lostPagePdf({ pages: PAGES, lost: [2] }), {
      pdfium,
    })
    const texts = treeToStructuredText(tree)
    expect(texts.map((p) => p.page)).toEqual([1, 2, 3, 4])
    expect(texts[1]!.text).toBe('[page 2 is missing from the PDF file; it has no content]')
    expect(texts[2]!.text).toBe('Third page')
  })

  it('does not offer the lost page to the AI', async () => {
    const pdfium = await loadPdfium()
    const { tree } = await extractDocumentTree(await lostPagePdf({ pages: PAGES, lost: [2] }), {
      pdfium,
    })
    expect(aiReadPreselectPages(tree)).toEqual([])
  })

  it.each([
    [[3], [[3, 'Third page']], []],
    [
      [1, 3],
      [
        [1, 'First page'],
        [3, 'Third page'],
      ],
      [],
    ],
    [[2, 3], [[3, 'Third page']], [2]],
    [
      [1, 2, 4],
      [
        [1, 'First page'],
        [4, 'Fourth page'],
      ],
      [2],
    ],
  ] as [number[], [number, string][], number[]][])(
    'reads the chosen pages %j and no others',
    async (pages, words, lost) => {
      const pdfium = await loadPdfium()
      const pdf = await lostPagePdf({ pages: PAGES, lost: [2] })
      const { tree, fingerprints } = await extractDocumentTree(pdf, { pdfium, pages })
      expect(tree.pages.map((p) => p.page)).toEqual(pages)
      expect(wordsOn(tree)).toEqual(words)
      expect(tree.pages.filter((p) => p.status === 'lost').map((p) => p.page)).toEqual(lost)
      // stored translations are found by these: a chosen page has the print it has in the whole
      const whole = await extractDocumentTree(pdf, { pdfium })
      for (const f of fingerprints) {
        expect(whole.fingerprints.find((w) => w.page === f.page)).toEqual(f)
      }
    },
  )

  it('fails when only lost pages are chosen', async () => {
    const pdfium = await loadPdfium()
    const pdf = await lostPagePdf({ pages: PAGES, lost: [2] })
    await expect(extractDocumentTree(pdf, { pdfium, pages: [2] })).rejects.toThrow(PdfLoadError)
  })
})

describe('page seats', () => {
  it('are the pages themselves in a sound document', async () => {
    const doc = await PDFDocument.load(await lostPagePdf({ pages: PAGES, lost: [] }))
    expect(pageSeats(doc)).toEqual([0, 1, 2, 3])
  })

  it('agree with PDFium on what is missing, nested page lists too', async () => {
    const pdfium = await loadPdfium()
    const doc = await PDFDocument.load(await lostPagePdf({ pages: PAGES, lost: [2] }))
    // pages 1-2 move into a list of their own
    const root = doc.catalog.Pages()
    const kids = root.Kids().asArray()
    const branch = doc.context.obj({
      Type: 'Pages',
      Count: 2,
      Kids: kids.slice(0, 2),
      Parent: doc.catalog.get(PDFName.of('Pages')),
    })
    root.set(PDFName.of('Kids'), doc.context.obj([doc.context.register(branch), ...kids.slice(2)]))
    const pdf = await doc.save({ useObjectStreams: false })
    expect(pageSeats(await PDFDocument.load(pdf))).toEqual([0, null, 1, 2])
    expect(withPdfDocument(pdfium, pdf, (d) => lostPagesOf(pdfium, d, [0, 1, 2, 3]))).toEqual([1])
  })

  it('count a page that pdf-lib does not know for a page', async () => {
    const pdfium = await loadPdfium()
    const doc = await PDFDocument.load(await lostPagePdf({ pages: PAGES, lost: [] }))
    doc.getPage(1).node.delete(PDFName.of('Type'))
    const pdf = await doc.save({ useObjectStreams: false })
    expect(pageSeats(await PDFDocument.load(pdf))).toEqual([0, null, 1, 2])
    const { tree } = await extractDocumentTree(pdf, { pdfium, pages: [2, 3] })
    expect(wordsOn(tree)).toEqual([
      [2, 'Second page'],
      [3, 'Third page'],
    ])
  })

  it('are kept for the pages under a list that does not say it is one', async () => {
    const pdfium = await loadPdfium()
    const doc = await PDFDocument.load(await lostPagePdf({ pages: PAGES, lost: [] }))
    // pages 1-2 move into a list within a list
    const root = doc.catalog.Pages()
    const kids = root.Kids().asArray()
    const inner = doc.context.obj({ Count: 2, Kids: kids.slice(0, 2) })
    const branch = doc.context.obj({ Count: 2, Kids: [doc.context.register(inner)] })
    root.set(PDFName.of('Kids'), doc.context.obj([doc.context.register(branch), ...kids.slice(2)]))
    const pdf = await doc.save({ useObjectStreams: false })
    expect(pageSeats(await PDFDocument.load(pdf))).toEqual([null, null, 0, 1])
    for (const page of [1, 2, 3, 4]) {
      const { tree } = await extractDocumentTree(pdf, { pdfium, pages: [page] })
      expect(wordsOn(tree)).toEqual([[page, PAGES[page - 1]]])
    }
  })

  it('are put back empty at the places given', async () => {
    const pdf = await lostPagePdf({ pages: PAGES.slice(0, 2), lost: [] })
    const out = await PDFDocument.load(await withEmptySeats(pdf, [3, 0]))
    expect(out.getPageCount()).toBe(4)
    expect(out.getPages().map((p) => p.node.Contents() !== undefined)).toEqual([
      false,
      true,
      true,
      false,
    ])
    expect(await withEmptySeats(pdf, [])).toBe(pdf)
  })
})
