/** Merge must keep outlines whose destination is a named dest, not only an explicit array. */
import { PDFDocument, PDFName, PDFString } from 'pdf-lib'
import { describe, expect, it } from 'vitest'
import { mergePdfV2Bytes, readPdfBookmarks } from '../src'

async function pdfWithNamedOutline(): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  doc.addPage([200, 200])
  const page2 = doc.addPage([200, 200])
  doc.catalog.set(PDFName.of('Dests'), doc.context.obj({ Chapter2: [page2.ref, 'Fit'] }))
  const outlines = doc.context.obj({ Type: 'Outlines', Count: 1 })
  const outlinesRef = doc.context.register(outlines)
  const item = doc.context.obj({
    Title: PDFString.of('Chapter two'),
    Parent: outlinesRef,
    Dest: PDFString.of('Chapter2'),
  })
  const itemRef = doc.context.register(item)
  outlines.set(PDFName.of('First'), itemRef)
  outlines.set(PDFName.of('Last'), itemRef)
  doc.catalog.set(PDFName.of('Outlines'), outlinesRef)
  return doc.save({ useObjectStreams: false })
}

describe('mergePdfV2Bytes named destinations', () => {
  it('keeps an outline that points at a named destination', async () => {
    const bytes = await pdfWithNamedOutline()
    expect(await readPdfBookmarks(bytes)).toEqual([{ title: 'Chapter two', level: 1, page: 2 }])
    const merged = await mergePdfV2Bytes([{ bytes, name: 'src.pdf' }])
    const marks = await readPdfBookmarks(merged.bytes)
    expect(marks.some((m) => m.title === 'Chapter two' && m.page === 2)).toBe(true)
  })
})
