import { PDFDocument, PDFName, PDFNumber } from 'pdf-lib'
import { describe, expect, it } from 'vitest'
import { lostPagePdf } from '../../pdf2docx/tests/helpers/lost-page'
import { extractPdfPages } from '../src/mirror-pages'
import { lostPageNumbers, MissingPageError, pageSeats, pagesThere, seatedPages } from '../src'

const load = async (lost: number[]) =>
  PDFDocument.load(await lostPagePdf({ pages: ['1', '2', '3', '4'], lost }))

describe('the numbers readers give to pages', () => {
  it('count the seat of a lost page', async () => {
    expect(pageSeats(await load([]))).toEqual([0, 1, 2, 3])
    const seats = pageSeats(await load([1, 3]))
    expect(seats).toEqual([null, 0, null, 1])
    expect(lostPageNumbers(seats)).toEqual([1, 3])
    expect(seatedPages(seats, [3, 1])).toEqual([1, 0])
    expect(pagesThere(seats, [0, 1, 2, 3, 9])).toEqual([0, 1])
    expect(() => seatedPages(seats, [1, 2])).toThrow(MissingPageError)
  })

  it.each([
    ['is missing', (doc: PDFDocument) => doc.catalog.Pages().delete(PDFName.of('Count'))],
    [
      'is no number',
      (doc: PDFDocument) => doc.catalog.Pages().set(PDFName.of('Count'), PDFName.of('Four')),
    ],
  ])('do without the count of the page list when it %s', async (_name, spoil) => {
    const doc = await load([2])
    spoil(doc)
    expect(pageSeats(doc)).toEqual([0, null, 1, 2])
    const sound = await load([])
    spoil(sound)
    const bytes = await sound.save({ useObjectStreams: false })
    const out = await PDFDocument.load(await extractPdfPages(bytes, [3, 0]))
    expect(out.getPageCount()).toBe(2)
  })

  it.each([2147483647, 1000000, 10, 5, -4, 0, 4.5])(
    'are of the pages there when none is lost and the page list counts %d',
    async (count) => {
      const doc = await load([])
      doc.catalog.Pages().set(PDFName.of('Count'), PDFNumber.of(count))
      expect(pageSeats(doc)).toEqual([0, 1, 2, 3])
    },
  )

  it.each([2147483647, 0xfffff, 5.5, -4])(
    'do not follow a count of %d past the lost page',
    async (count) => {
      const doc = await load([2])
      doc.catalog.Pages().set(PDFName.of('Count'), PDFNumber.of(count))
      expect(pageSeats(doc)).toEqual([0, null, 1, 2])
    },
  )

  it('end where a list without a type leads back to itself', async () => {
    const doc = await load([])
    const root = doc.catalog.Pages()
    const ref = doc.context.nextRef()
    const pages = root.Kids().asArray()
    doc.context.assign(ref, doc.context.obj({ Kids: [pages[1]!, ref] }))
    root.set(PDFName.of('Kids'), doc.context.obj([pages[0]!, ref, pages[2]!]))
    expect(pageSeats(doc).slice(0, 3)).toEqual([0, null, 1])
  })

  it('count the pages of a branch that is gone', async () => {
    const doc = await load([])
    const root = doc.catalog.Pages()
    const gone = doc.context.nextRef()
    root.set(PDFName.of('Kids'), doc.context.obj([...root.Kids().asArray().slice(0, 2), gone]))
    expect(pageSeats(doc)).toEqual([0, 1, null, null])
  })

  it('are those the phone takes pages out by', async () => {
    const bytes = await lostPagePdf({ pages: ['1', '2', '3', '4'], lost: [2] })
    const words = async (made: Promise<Uint8Array>) =>
      (await PDFDocument.load(await made)).getPages().length
    expect(await words(extractPdfPages(bytes, [2, 3]))).toBe(2)
    await expect(extractPdfPages(bytes, [1])).rejects.toThrow('could not load page 2')
  })
})
