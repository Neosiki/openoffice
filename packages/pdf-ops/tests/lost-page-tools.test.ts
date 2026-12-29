/**
 * The tools on a PDF that has lost a page: what is chosen by a page's number
 * happens to that page, not to the next one.
 */
import { PDFDict, PDFDocument, PDFName, PDFString } from 'pdf-lib'
import { describe, expect, it } from 'vitest'
import { lostPagePdf } from '../../pdf2docx/tests/helpers/lost-page'
import {
  executeSplitPlan,
  extractPdfPages,
  inspectPdf,
  mergePagesPdf,
  mergePdfV2Bytes,
  organizePdfBytes,
  readPdfBookmarks,
  removePdfPages,
  runPdfTool,
  runSplitPdfTool,
  type PageEngine,
} from '../src'

const engine = {
  extractPagesBytes: extractPdfPages,
  removePages: removePdfPages,
  mergePagesBytes: mergePagesPdf,
} as unknown as PageEngine

/** four pages, each as many points wide over 600 as its number, with a mark on each */
async function pdfWithout(lost: number[]): Promise<Uint8Array> {
  const doc = await PDFDocument.load(await lostPagePdf({ pages: ['1', '2', '3', '4'], lost: [] }))
  const pages = doc.getPages()
  pages.forEach((page, i) => {
    page.setSize(601 + i, 792)
    page.node.addContentStream(doc.context.register(doc.context.stream(`%${'x'.repeat(11_000)}\n`)))
    const mark = doc.context.obj({ Type: 'Annot', Subtype: 'Square', Rect: [10, 10, 50, 50] })
    page.node.addAnnot(doc.context.register(mark))
  })
  await doc.flush()
  for (const n of lost) doc.context.delete(pages[n - 1]!.ref)
  return doc.save({ useObjectStreams: false })
}

const pagesOf = async ([made]: Uint8Array[]) =>
  (await PDFDocument.load(made!)).getPages().map((page) => ({
    page: page.getWidth() - 600,
    marks: page.node.Annots()?.size() ?? 0,
    drawn: (page.node.Resources()?.lookup(PDFName.of('XObject'), PDFDict).keys().length ?? 0) > 0,
  }))
const numbers = async (made: Uint8Array[]) => (await pagesOf(made)).map((p) => p.page)

describe('tools on a PDF that has lost page 2 of 4', () => {
  it('takes away the empty page that was chosen', async () => {
    const pdf = await pdfWithout([2])
    expect(
      await numbers(await runPdfTool('blankPages', [pdf], { removePages: '3' }, { engine })),
    ).toEqual([1, 4])
    expect(
      await numbers(await runPdfTool('blankPages', [pdf], { removePages: '4' }, { engine })),
    ).toEqual([1, 3])
  })

  it('takes annotations off the pages that were chosen', async () => {
    const made = await runPdfTool(
      'stripAnnots',
      [await pdfWithout([2])],
      { applyPages: '2,3', annotKinds: ['drawings'] },
      { engine },
    )
    expect((await pagesOf(made)).map((p) => [p.page, p.marks])).toEqual([
      [1, 1],
      [3, 0],
      [4, 1],
    ])
  })

  it('lays a background on the page that was chosen, from the page that was chosen', async () => {
    const pdf = await pdfWithout([2])
    const made = await runPdfTool(
      'overlay',
      [pdf, pdf],
      { applyPages: '3', backgroundPage: 4 },
      { engine },
    )
    expect((await pagesOf(made)).map((p) => [p.page, p.drawn])).toEqual([
      [1, false],
      [3, true],
      [4, false],
    ])
    await expect(
      runPdfTool('overlay', [pdf, pdf], { backgroundPage: 2 }, { engine }),
    ).rejects.toThrow('could not load page 2')
  })

  it('turns the order of the pages that are there, and names the lost one', async () => {
    const told: number[][] = []
    const deps = { engine, onLostPages: (pages: number[]) => told.push(pages) }
    expect(await numbers(await runPdfTool('reverse', [await pdfWithout([2])], {}, deps))).toEqual([
      4, 3, 1,
    ])
    await runPdfTool('nup', [await pdfWithout([2])], { perSheet: 2 }, deps)
    expect(told).toEqual([[2], [2]])
  })

  it('has nothing to tell of a sound file', async () => {
    const told: number[][] = []
    const deps = { engine, onLostPages: (pages: number[]) => told.push(pages) }
    const pdf = await pdfWithout([])
    expect(await numbers(await runPdfTool('reverse', [pdf], {}, deps))).toEqual([4, 3, 2, 1])
    await runPdfTool('nup', [pdf], { perSheet: 2 }, deps)
    expect(
      await numbers(await runPdfTool('blankPages', [pdf], { removePages: '2,3' }, deps)),
    ).toEqual([1, 4])
    expect(told).toEqual([])
  })
})

describe('splitting, merging and organizing a PDF that has lost page 2 of 4', () => {
  const pagesPerPart = (parts: { bytes: Uint8Array }[]) =>
    Promise.all(parts.map((part) => numbers([part.bytes])))

  /** the same with a bookmark on every page, by its object or by its number */
  async function bookmarked(lost: number[], byNumber: boolean): Promise<Uint8Array> {
    const doc = await PDFDocument.load(await pdfWithout([]))
    const pages = doc.getPages()
    const { context } = doc
    const refs = pages.map(() => context.nextRef())
    const root = context.nextRef()
    pages.forEach((page, i) => {
      const item = context.obj({
        Title: PDFString.of(`Part ${i + 1}`),
        Parent: root,
        Dest: [byNumber ? i : page.ref, 'Fit'],
        ...(i + 1 < refs.length ? { Next: refs[i + 1]! } : {}),
      })
      context.assign(refs[i]!, item)
    })
    context.assign(
      root,
      context.obj({ Type: 'Outlines', First: refs[0]!, Last: refs.at(-1)!, Count: refs.length }),
    )
    doc.catalog.set(PDFName.of('Outlines'), root)
    for (const n of lost) context.delete(pages[n - 1]!.ref)
    return doc.save({ useObjectStreams: false })
  }

  it('is counted with the lost page', async () => {
    expect(await inspectPdf(await pdfWithout([2]))).toEqual({ ok: true, pages: 4 })
    expect(await inspectPdf(await pdfWithout([1, 2, 3, 4]))).toMatchObject({ ok: false })
  })

  it('splits by the chosen ranges and makes no file of the lost page alone', async () => {
    const told: number[][] = []
    const split = await runSplitPdfTool(
      await pdfWithout([2]),
      'book.pdf',
      { splitMode: 'ranges', splitRanges: '3;2;1-2;4' },
      { onLostPages: (pages) => told.push(pages) },
    )
    expect(await pagesPerPart(split.parts.map((bytes) => ({ bytes })))).toEqual([[3], [1], [4]])
    expect(split.names).toHaveLength(3)
    expect(told).toEqual([[2]])
    await expect(
      runSplitPdfTool(await pdfWithout([2]), 'book.pdf', {
        splitMode: 'ranges',
        splitRanges: '2',
      }),
    ).rejects.toThrow('could not load page 2')
  })

  it('splits page by page and by size without the lost page', async () => {
    const pdf = await pdfWithout([2])
    const single = await executeSplitPlan(pdf, { mode: 'fixed', kind: 'pagesPerFile', value: 1 })
    expect(await pagesPerPart(single.parts)).toEqual([[1], [3], [4]])
    // one page is over the smallest limit there is
    const small = await executeSplitPlan(pdf, { mode: 'maxSize', maxBytes: 10 * 1024 })
    expect(await pagesPerPart(small.parts)).toEqual([[1], [3], [4]])
    expect(small.oversizedPages).toEqual([1, 3, 4])
    const large = await executeSplitPlan(pdf, { mode: 'maxSize', maxBytes: 1 << 20 })
    expect(await pagesPerPart(large.parts)).toEqual([[1, 3, 4]])
  })

  it.each([false, true])('splits at the bookmarks (named by number: %s)', async (byNumber) => {
    const split = await executeSplitPlan(await bookmarked([2], byNumber), {
      mode: 'bookmarks',
      level: 1,
      includeLeadingPages: true,
    })
    expect(split.parts.filter((p) => p.label === 'Part 3').map((p) => p.pages)).toEqual([[3]])
    expect((await pagesPerPart(split.parts)).flat()).toEqual([1, 3, 4])
  })

  it.each([false, true])(
    'merges the chosen range with its bookmarks (by number: %s)',
    async (byNumber) => {
      const pdf = await bookmarked([2], byNumber)
      const merged = await mergePdfV2Bytes([{ bytes: pdf, name: 'a.pdf', pages: [2, 3] }])
      expect(await numbers([merged.bytes])).toEqual([3, 4])
      const marks = await readPdfBookmarks(merged.bytes)
      expect(marks.map((m) => [m.title, m.page])).toEqual([
        ['a', 1],
        ['Part 3', 1],
        ['Part 4', 2],
      ])
      const tool = await runPdfTool(
        'merge',
        [pdf, pdf],
        { mergeRanges: { x: '3', y: '4' } },
        { engine, inputIds: ['x', 'y'] },
      )
      expect(await numbers(tool)).toEqual([3, 4])
    },
  )

  it('moves the page that was moved, and stops at the lost one', async () => {
    const sources = new Map([['a', await pdfWithout([2])]])
    const at = (sourcePageIndex: number) => ({
      sourceId: 'a',
      sourcePageIndex,
      extraRotation: 0 as const,
    })
    expect(await numbers([await organizePdfBytes(sources, [at(3), at(2)])])).toEqual([4, 3])
    await expect(organizePdfBytes(sources, [at(1)])).rejects.toThrow('could not load page 2')
  })
})
