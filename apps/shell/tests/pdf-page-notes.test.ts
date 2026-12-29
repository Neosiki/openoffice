import { describe, expect, it } from 'vitest'
import { pageNotes, withLostPages, type PageNoteText } from '../src/main/pdf-page-notes'
import { runBatchItems } from '../src/main/pdf-tools/batch-orchestrator'
import type { PageResult } from '../../../packages/pdf2docx/src'

const text: PageNoteText = (key, params) => (params ? `${key}(${params.pages})` : key)
const pages = (...status: PageResult['status'][]): PageResult[] =>
  status.map((s, i) => ({ page: i + 1, status: s }))

describe('the notice after an export of the open PDF', () => {
  it('is as it was when no page is lost', () => {
    const notice = { message: 'm', detail: 'd' }
    expect(withLostPages(notice, pages('ok', 'degraded'), text)).toBe(notice)
    expect(withLostPages(null, pages('ok', 'ocr'), text)).toBeNull()
  })

  it('tells lost pages alone, and beside what else there is to tell', () => {
    const results = pages('ok', 'lost', 'degraded', 'lost')
    expect(withLostPages(null, results, text)).toEqual({
      message: 'pdfPagesLostMsg',
      detail: 'pdfPagesLostDetail(2, 4)',
    })
    expect(withLostPages({ message: 'm', detail: 'images: 3' }, results, text)).toEqual({
      message: 'm',
      detail: 'images: 3\n\npdfPagesLostDetail(2, 4)',
    })
  })
})

describe('many lost pages', () => {
  it('are told by their first and last, as at the end of a file cut short', () => {
    const cut = pages('ok', 'lost', 'ok', ...Array<PageResult['status']>(40).fill('lost'))
    expect(withLostPages(null, cut, text)?.detail).toBe('pdfPagesLostDetail(2, 4-43)')
  })
})

describe('the notes on a line of the PDF tools window', () => {
  const doc = (...status: PageResult['status'][]) => ({
    pageResults: pages(...status),
    scannedDocument: false,
  })

  it('are none when every page became text', () => {
    expect(pageNotes('docx', doc('ok', 'ocr'), text)).toEqual([])
    expect(pageNotes('epub', { warnings: [] }, text)).toEqual([])
  })

  it('never call a lost page a picture', () => {
    expect(pageNotes('docx', doc('degraded', 'degraded', 'lost', 'scanned'), text)).toEqual([
      'pdfDocxLocalDegradedDetail(1-2, 4)',
      'pdfPagesLostDetail(3)',
    ])
    expect(pageNotes('xlsx', doc('lost', 'degraded'), text)).toEqual([
      'pdfXlsxLocalSkippedDetail(2)',
      'pdfPagesLostDetail(1)',
    ])
  })

  it('say a whole scan in one sentence, not page by page', () => {
    const scan = { ...doc('scanned', 'scanned', 'lost'), scannedDocument: true }
    expect(pageNotes('pptx', scan, text)).toEqual([
      'pdfPptxLocalScannedDetail',
      'pdfPagesLostDetail(3)',
    ])
  })

  it('come from the warnings of Markdown and EPUB', () => {
    const message = ''
    expect(
      pageNotes(
        'md',
        {
          warnings: [
            { kind: 'pageAsImage', page: 5, reason: 'degraded', message },
            { kind: 'footnoteLinkFailed', page: 6, message },
            { kind: 'pageLost', page: 7, message },
          ],
        },
        text,
      ),
    ).toEqual(['pdfDocxLocalDegradedDetail(5)', 'pdfPagesLostDetail(7)'])
  })

  it('stay with their own file in a batch', async () => {
    const run = await runBatchItems(
      [
        { id: 'a', name: 'a.pdf' },
        { id: 'b', name: 'b.pdf' },
      ],
      async (item) => ({
        status: 'ok',
        outputs: [{ id: item.id, name: `${item.id}.docx`, size: 1 }],
        pageNotes: item.id === 'a' ? ['page 2 is lost'] : [],
      }),
    )
    expect(run.outcomes.map((o) => o.pageNotes)).toEqual([['page 2 is lost'], undefined])
  })
})
