// @vitest-environment node
/**
 * One page's text as the engine worker gives it (flow/engine), on real PDFium:
 * the same blocks as pdf-structure's document tree, every line and letter
 * where the font's own widths put it in the stored page's space, and an honest
 * answer for pages without text to trust.
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  degrees,
  PDFDocument,
  PDFNumber,
  PDFOperator,
  PDFOperatorNames,
  StandardFonts,
  type PDFFont,
  type PDFPage,
} from 'pdf-lib'
import { beforeAll, describe, expect, it } from 'vitest'
import type { PdfiumModule } from '../../../packages/pdf2docx/src/extract'
import {
  buildListPdf,
  buildScannedPdf,
  buildSlideDecorPdf,
  buildTablePdf,
  buildTwoColumnPdf,
  tinyPng,
} from '../../../packages/pdf2docx/tests/helpers/fixtures'
import { extractDocumentTree } from '../../../packages/pdf-structure/src/tree'
import { runsText } from '../../../packages/pdf-structure/src/tree/inline'
import type { TreeBlock } from '../../../packages/pdf-structure/src/tree/types'
import {
  buildPdf,
  loadPdfium,
  para,
  wordLines,
  type PageItem,
  type TextItem,
} from '../../../packages/pdf-structure/tests/helpers/fixtures'
import { missingFontJob } from '../../../packages/print-layout/tests/helpers/missing-font'
import { FlowDocument } from '../src/renderer/editors/pdf/flow/engine/document'
import { rangeBoxes } from '../src/renderer/editors/pdf/flow'
import type { FlowBlock, FlowPage, FlowText } from '../src/renderer/editors/pdf/flow'
import { loadFace, pdfLibFontkit } from '../src/renderer/editors/sheets/pdf/fonts'
import { marksPdf, statisticsPdf } from './helpers/koreanLabels'

let m: PdfiumModule
beforeAll(async () => {
  m = await loadPdfium()
}, 60_000)

/** every page of `bytes`, in the order `order` asks for them */
function flowOf(bytes: Uint8Array, order?: number[]): FlowPage[] {
  const doc = FlowDocument.open(m, bytes, undefined)
  try {
    const pages: FlowPage[] = []
    for (const i of order ?? Array.from({ length: doc.pageCount }, (_, k) => k)) {
      pages[i] = doc.page(i)
    }
    return pages
  } finally {
    doc.close()
  }
}

const textsOf = (page: FlowPage): string[] =>
  page.blocks.flatMap((b) =>
    b.kind === 'image'
      ? []
      : b.kind === 'table'
        ? b.rows.flat().map((c) => `cell:${c.text}`)
        : [`${b.kind}:${b.text}`],
  )

const treeTextsOf = (blocks: TreeBlock[]): string[] =>
  blocks.flatMap((b) =>
    b.kind === 'table'
      ? b.table.cells.map((c) => `cell:${c.paragraphs.map(runsText).join('\n')}`)
      : 'runs' in b && !('figure' in b && b.figure)
        ? [`${b.kind}:${runsText(b.runs).trimEnd()}`]
        : [],
  )

const oneOf = <K extends FlowBlock['kind']>(page: FlowPage, kind: K, at = 0) =>
  page.blocks.filter((b): b is Extract<FlowBlock, { kind: K }> => b.kind === kind)[at]!

/** every text of a page: blocks, cells, captions */
function* flowTextsOf(page: FlowPage): Generator<FlowText> {
  for (const b of page.blocks) {
    if (b.kind === 'table') yield* b.rows.flat()
    else if (b.kind !== 'image') yield b
    if ((b.kind === 'table' || b.kind === 'image') && b.caption) yield b.caption
  }
}

// ── a small book ──

const line = (text: string, y: number, over: Partial<TextItem> = {}): TextItem => ({
  kind: 'text',
  text,
  x: 72,
  y,
  size: 12,
  ...over,
})

const RUNNING_HEAD = 'Water and Weather'
const inBook = (number: number, items: PageItem[]): PageItem[] => [
  line(RUNNING_HEAD, 760, { size: 9 }),
  ...items,
  line(String(number), 36, { x: 300, size: 9 }),
]

const book = (): Promise<Uint8Array> =>
  buildPdf([
    inBook(1, [
      line('The Water Cycle', 700, { size: 24, bold: true }),
      ...para(wordLines(1, 7), 72, 660),
      line('Evaporation', 540, { size: 16, bold: true }),
      ...para(wordLines(20, 9), 72, 510),
    ]),
    inBook(2, [
      line('Condensation', 700, { size: 16, bold: true }),
      ...para(wordLines(40, 6), 72, 670),
      ...['warm air rises', 'it cools down', 'drops form'].map((t, i) =>
        line(`• ${t}`, 560 - i * 16, { size: 11 }),
      ),
      ...para(wordLines(60, 8), 72, 480),
    ]),
    inBook(3, [
      ...para(wordLines(80, 6), 72, 700),
      { kind: 'image', x: 236, y: 420, width: 140, height: 140 },
      line('Figure 1. A small red square.', 404, { x: 236, size: 10 }),
      ...para(wordLines(90, 6), 72, 340),
    ]),
    inBook(4, [
      line('The purpose of this system', 700),
      line('1', 705, { x: 222, size: 7 }),
      ...para(wordLines(100, 6), 72, 660),
      { kind: 'rule', x1: 64, y1: 200, x2: 208, y2: 200, thickness: 0.5 },
      line('1', 190, { x: 64, size: 7 }),
      line('State the final goal here.', 182, { size: 9 }),
    ]),
  ])

describe('a page as the document tree has it', () => {
  it('gives the same blocks, whichever page is asked for first', async () => {
    const bytes = await book()
    const { tree } = await extractDocumentTree(bytes, { pdfium: m })
    const want = [1, 2, 3, 4].map((n) => treeTextsOf(tree.blocks.filter((b) => b.page === n)))
    // the tree keeps footnotes apart
    want[3]!.push('paragraph:State the final goal here.')
    expect(flowOf(bytes).map(textsOf)).toEqual(want)
    expect(flowOf(bytes, [3, 0, 2, 1]).map(textsOf)).toEqual(want)
    expect(want.flat().join()).toContain('drops form')
  }, 60_000)

  it.each([
    ['lists', buildListPdf],
    ['a table with a merged cell', buildTablePdf],
    ['two columns', buildTwoColumnPdf],
  ])(
    'gives the same blocks for %s',
    async (_name, build) => {
      const bytes = await build()
      const { tree } = await extractDocumentTree(bytes, { pdfium: m })
      const want = treeTextsOf(tree.blocks)
      expect(want.length).toBeGreaterThan(1)
      expect(flowOf(bytes).flatMap(textsOf)).toEqual(want)
    },
    60_000,
  )

  it('leaves out running heads and page numbers, though it reads one page at a time', async () => {
    const pages = flowOf(await book())
    const all = pages.flatMap(textsOf)
    expect(all.some((t) => t.includes(RUNNING_HEAD))).toBe(false)
    expect(all.some((t) => /:\d$/.test(t))).toBe(false)
    // a line at the top of the only page is its text
    const alone = flowOf(await buildPdf([inBook(1, para(wordLines(1, 7), 72, 660))]))
    expect(textsOf(alone[0]!).some((t) => t.includes(RUNNING_HEAD))).toBe(true)
  }, 60_000)

  it('gives a heading the level its size has, the same on every page', async () => {
    const pages = flowOf(await book())
    const headings = pages.map((p) =>
      p.blocks.flatMap((b) => (b.kind === 'heading' ? [`${b.level} ${b.text}`] : [])),
    )
    expect(headings).toEqual([
      ['1 The Water Cycle', '2 Evaporation'],
      ['2 Condensation'],
      [],
      ['3 The purpose of this system'],
    ])
    const smaller = flowOf(
      await buildPdf([
        [
          line('Clouds', 700, { size: 24, bold: true }),
          line('High clouds', 660, { size: 14, bold: true }),
          ...para(wordLines(1, 9), 72, 630),
        ],
        [line('Low clouds', 660, { size: 14, bold: true }), ...para(wordLines(9, 9), 72, 630)],
      ]),
    )
    expect(oneOf(smaller[0]!, 'heading', 1).level).toBe(2)
    // the only heading of its page is no title
    expect(oneOf(smaller[1]!, 'heading').level).toBe(2)
  }, 60_000)

  it('takes the level of a bookmark', async () => {
    const bytes = await buildPdf(
      [[line('Low clouds', 700, { size: 14, bold: true }), ...para(wordLines(9, 9), 72, 660)]],
      { outline: [{ title: 'Clouds', page: 0, children: [{ title: 'Low clouds', page: 0 }] }] },
    )
    expect(oneOf(flowOf(bytes)[0]!, 'heading').level).toBe(2)
  }, 60_000)

  it('keeps markers, captions, footnotes and cells apart from the text', async () => {
    const pages = flowOf(await book())
    const items = pages[1]!.blocks.filter((b) => b.kind === 'listItem')
    expect(items).toMatchObject([
      { text: 'warm air rises', marker: '•', ordered: false, level: 0 },
      { text: 'it cools down', marker: '•' },
      { text: 'drops form', marker: '•' },
    ])

    const image = oneOf(pages[2]!, 'image')
    expect(image.caption?.text).toBe('Figure 1. A small red square.')
    expect(image.box.map(Math.round)).toEqual([236, 420, 376, 560])
    // reading order: the picture stands between the two paragraphs, and carries no pixels
    expect(pages[2]!.blocks.map((b) => b.kind)).toEqual(['paragraph', 'image', 'paragraph'])
    expect(Object.keys(image).sort()).toEqual(['box', 'caption', 'kind'])

    const [host] = pages[3]!.blocks as FlowText[]
    expect(host!.text).toBe('The purpose of this system')
    expect(host!.notes).toEqual([{ at: host!.text.length, marker: '1' }])
    expect(pages[3]!.blocks.at(-1)).toMatchObject({
      kind: 'paragraph',
      role: 'note',
      marker: '1',
      text: 'State the final goal here.',
    })

    const table = oneOf(flowOf(await buildTablePdf())[0]!, 'table')
    expect(table.colCount).toBe(3)
    expect(table.rows.map((r) => r.map((c) => [c.col, c.colSpan, c.text]))).toEqual([
      [
        [0, 1, 'Name'],
        [1, 1, 'Qty'],
        [2, 1, 'Price'],
      ],
      [
        [0, 1, 'Total'],
        [1, 2, 'wide merged cell'],
      ],
    ])
    expect(table.rows[1]![1]!.box.map(Math.round)).toEqual([200, 620, 456, 660])
  }, 60_000)

  it('covers each text with its lines, in order, and each line with its letters', async () => {
    // a cell of two paragraphs, joined by a line break
    const cells = await buildPdf([
      [
        ...[700, 660, 560].map((y) => ({ kind: 'rule' as const, x1: 72, y1: y, x2: 400, y2: y })),
        ...[72, 200, 400].map((x) => ({ kind: 'rule' as const, x1: x, y1: 560, x2: x, y2: 700 })),
        line('Name', 676, { x: 80, size: 11 }),
        line('Notes', 676, { x: 208, size: 11 }),
        line('Rain', 640, { x: 80, size: 11 }),
        line('It falls.', 640, { x: 208, size: 11 }),
        line('It ends.', 590, { x: 208, size: 11 }),
      ],
    ])
    const documents = [await book(), cells, await buildTwoColumnPdf(), await buildListPdf()]
    const texts = documents.flatMap((d) => flowOf(d).flatMap((p) => [...flowTextsOf(p)]))
    expect(texts.map((t) => t.text)).toContain('It falls.\nIt ends.')
    for (const { text, lines, marks = [], notes = [] } of texts) {
      expect(text).toBe(text.trim())
      let from = 0
      for (const l of lines) {
        expect(text.slice(from, l.start).trim(), text).toBe('')
        expect(l.end).toBeGreaterThan(l.start)
        expect(l.stops, text).toHaveLength(l.end - l.start + 1)
        expect(l.stops).toEqual([...l.stops!].sort((a, b) => a - b))
        expect(l.box[0]).toBeLessThan(l.box[2])
        expect(l.box[1]).toBeLessThan(l.box[3])
        from = l.end
      }
      expect(from).toBe(text.length)
      for (const k of marks) expect(k.end).toBeLessThanOrEqual(text.length)
      for (const n of notes) expect(n.at).toBeLessThanOrEqual(text.length)
    }
  }, 60_000)

  it('marks bold and italic words', async () => {
    const doc = await PDFDocument.create()
    const [plain, bold] = await Promise.all(
      [StandardFonts.Helvetica, StandardFonts.HelveticaBold].map((f) => doc.embedFont(f)),
    )
    const page = doc.addPage([400, 300])
    page.drawText('Water ', { x: 40, y: 200, size: 12, font: plain! })
    const x = 40 + plain!.widthOfTextAtSize('Water ', 12)
    page.drawText('rises', { x, y: 200, size: 12, font: bold! })
    const after = x + bold!.widthOfTextAtSize('rises', 12)
    page.drawText(' as vapour.', { x: after, y: 200, size: 12, font: plain! })
    const block = oneOf(flowOf(await doc.save())[0]!, 'paragraph')
    expect(block.text).toBe('Water rises as vapour.')
    expect(block.marks).toEqual([{ start: 6, end: 12, bold: true }])
  })
})

// ── places ──

const LINES = ['Warm water rises as vapour.', 'It cools high up in the sky.', 'Drops fall as rain.']
const SIZE = 12
const LEADING = 16

/** width of `text` as drawn: letter by letter, since pdf-lib measures kerning it does not draw */
const widthOf = (font: PDFFont, text: string): number =>
  [...text].reduce((sum, letter) => sum + font.widthOfTextAtSize(letter, SIZE), 0)

/** where each letter of `text` begins, from `from` in the direction `sign`, by the font's widths */
const widthStops = (font: PDFFont, text: string, from: number, sign: number): number[] =>
  Array.from({ length: text.length + 1 }, (_, i) => from + sign * widthOf(font, text.slice(0, i)))

function expectNear(got: readonly number[] | undefined, want: readonly number[]) {
  expect(got?.length).toBe(want.length)
  want.forEach((w, i) =>
    expect(Math.abs(got![i]! - w), `at ${i}: ${got![i]} for ${w}`).toBeLessThan(0.75),
  )
}

/** One paragraph; line k starts at `at(k)` and runs along `turn` (degrees, counter-clockwise) */
async function paragraphPdf(
  pageTurn: number,
  textTurn: number,
  at: (k: number) => [number, number],
): Promise<{ bytes: Uint8Array; font: PDFFont }> {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const page = doc.addPage([400, 500])
  // a page box that does not start at 0,0 (imposed pages), and a smaller one shown of it
  page.setMediaBox(-40, 120, 400, 500)
  page.setCropBox(-30, 135, 380, 470)
  page.setRotation(degrees(pageTurn))
  LINES.forEach((text, k) => {
    const [x, y] = at(k)
    page.drawText(text, { x, y, size: SIZE, font, rotate: degrees(textTurn) })
  })
  return { bytes: await doc.save(), font }
}

describe('places in the space of the stored page', () => {
  /** turn → start of line k, the direction the text runs in and the one the next line lies in */
  const UPRIGHT: [number, (k: number) => [number, number], 'x' | 'y', 1 | -1][] = [
    [0, (k) => [0, 560 - k * LEADING], 'x', 1],
    [90, (k) => [60 + k * LEADING, 180], 'y', 1],
    [180, (k) => [300, 200 + k * LEADING], 'x', -1],
    [270, (k) => [300 - k * LEADING, 560], 'y', -1],
  ]

  it.each(UPRIGHT)(
    'follows the letters of a page with /Rotate %i that shows them upright',
    async (turn, at, axis, sign) => {
      const { bytes, font } = await paragraphPdf(turn, turn, at)
      const [page] = flowOf(bytes)
      const block = oneOf(page!, 'paragraph')
      expect(block.text).toBe(LINES.join(' '))
      expect(block.lines.map((l) => block.text.slice(l.start, l.end))).toEqual(LINES)
      block.lines.forEach((l, k) => {
        const [x, y] = at(k)
        const along = axis === 'x' ? x : y
        expect(l.axis).toBe(axis)
        const stops = widthStops(font, LINES[k]!, along, sign)
        expectNear(l.stops, stops)
        // the band: from under the baseline to the top of the capitals
        const [x1, y1, x2, y2] = l.box
        const [lo, hi] = axis === 'x' ? [x1, x2] : [y1, y2]
        expectNear([lo, hi], [Math.min(along, stops.at(-1)!), Math.max(along, stops.at(-1)!)])
        const base = axis === 'x' ? y : x
        const [low, high] = axis === 'x' ? [y1, y2] : [x1, x2]
        // 'above' the line is +y, -x, -y, +x for the four turns
        const up = turn === 0 || turn === 270 ? 1 : -1
        const [below, above] = up > 0 ? [base - low, high - base] : [high - base, base - low]
        expect(below).toBeGreaterThan(0.15 * SIZE)
        expect(below).toBeLessThan(0.35 * SIZE)
        expect(above).toBeGreaterThan(0.7 * SIZE)
        expect(above).toBeLessThan(0.95 * SIZE)
      })
    },
    60_000,
  )

  it.each([90, 180, 270])(
    'reads a page whose text lies on its side or head (/Rotate %i over upright text)',
    async (turn) => {
      const at = (k: number): [number, number] => [0, 560 - k * LEADING]
      const { bytes, font } = await paragraphPdf(turn, 0, at)
      const [page] = flowOf(bytes)
      expect(page!.status).toBe('text')
      const block = oneOf(page!, 'paragraph')
      expect(block.text).toBe(LINES.join(' '))
      block.lines.forEach((l, k) => {
        expect(l.axis).toBe('x')
        expectNear(l.stops, widthStops(font, LINES[k]!, 0, 1))
      })
    },
    60_000,
  )

  it('gives a sentence that starts and ends inside lines tight boxes', async () => {
    const { bytes, font } = await paragraphPdf(0, 0, (k) => [0, 560 - k * LEADING])
    const block = oneOf(flowOf(bytes)[0]!, 'paragraph')
    const from = block.text.indexOf('vapour')
    const to = block.text.indexOf('cools') + 'cools'.length
    const boxes = rangeBoxes(block, from, to)
    expect(boxes).toHaveLength(2)
    const before = widthOf(font, 'Warm water rises as ')
    expectNear([boxes[0]![0], boxes[0]![2]], [before, widthOf(font, LINES[0]!)])
    expectNear([boxes[1]![0], boxes[1]![2]], [0, widthOf(font, 'It cools')])
  }, 60_000)

  it('joins Korean lines and keeps the place of every syllable', async () => {
    const doc = await PDFDocument.create()
    doc.registerFontkit(pdfLibFontkit as unknown as Parameters<PDFDocument['registerFontkit']>[0])
    const file = resolve(
      __dirname,
      '../src/renderer/assets/fonts/GenOfficeSansKR-Regular-subset.woff2',
    )
    const face = loadFace(
      { id: 'korean', families: ['korean'], bold: false, url: '' },
      new Uint8Array(readFileSync(file)),
    )
    const font = await doc.embedFont(face.bytes, { subset: true })
    const page = doc.addPage([400, 300])
    const lines = ['바다에서 하늘로 올라간 작은 물방울', '은 구름이 되고 비가 되어 내려온다.']
    lines.forEach((text, k) =>
      page.drawText(text, { x: 40, y: 200 - k * LEADING, size: SIZE, font }),
    )
    const block = oneOf(flowOf(await doc.save())[0]!, 'paragraph')
    // the particle goes back to the word it was cut from
    expect(block.text).toBe('바다에서 하늘로 올라간 작은 물방울은 구름이 되고 비가 되어 내려온다.')
    block.lines.forEach((l, k) => {
      expect(block.text.slice(l.start, l.end)).toBe(lines[k])
      // every syllable of this font is as wide as the letters are large
      expect(l.stops![0]).toBeCloseTo(40, 1)
      ;[...lines[k]!].forEach((letter, i) => {
        if (/[가-힣]/.test(letter)) expect(l.stops![i + 1]! - l.stops![i]!).toBeCloseTo(SIZE, 1)
      })
    })
    expect(flowOf(await doc.save())[0]!.lang).toBe('ko')
  }, 60_000)

  it('places letters of a font the PDF names but does not carry', async () => {
    // 48 points large at 20, 40; every letter as wide as it is large
    const block = oneOf(flowOf(missingFontJob('Batang', 'b9b0c0ba20b9d9b4d9'))[0]!, 'paragraph')
    expect(block.text).toBe('물은 바다')
    expectNear(block.lines[0]!.stops, [20, 68, 116, 164, 212, 260])
    expectNear(block.lines[0]!.box, [20, 40 - 0.2 * 48, 260, 40 + 0.8 * 48])
  }, 60_000)
})

// ── pages without text to trust ──

describe('what a page is', () => {
  const statusOf = (bytes: Uint8Array) =>
    flowOf(bytes).map((p) => (p.reason ? `${p.status} ${p.reason}` : p.status))

  it('says scanned, empty and text apart', async () => {
    expect(statusOf(await buildScannedPdf())).toEqual(['scanned'])
    const doc = await PDFDocument.create()
    doc.addPage([400, 300])
    doc.addPage([400, 300]).drawText('Words here.', { x: 40, y: 200, size: 12 })
    const pages = flowOf(await doc.save())
    expect(pages.map((p) => [p.status, p.blocks.length])).toEqual([
      ['empty', 0],
      ['text', 1],
    ])
  }, 60_000)

  it('does not read letters that run in several directions, or down the page', async () => {
    const doc = await PDFDocument.create()
    const around = doc.addPage([400, 400])
    for (const turn of [0, 90, 180, 270]) {
      around.drawText('Words run this way', { x: 200, y: 200, size: 12, rotate: degrees(turn) })
    }
    writeDown(doc.addPage([400, 400]), await koreanFont(doc))
    expect(statusOf(await doc.save())).toEqual(['degraded vertical-text', 'degraded vertical-text'])
  }, 60_000)

  it.each([
    ['a table of figures', statisticsPdf, '수도권의지역', '1914'],
    ['a sheet of marks', marksPdf, '국어과목', '97'],
  ])(
    'reads %s whose labels are written down',
    async (_name, build, label, figure) => {
      const bytes = await build()
      expect(statusOf(bytes)).toEqual(['text'])
      const text = flowOf(bytes).flatMap(textsOf).join(' ')
      expect(text.replace(/\s/g, '')).toContain(label)
      expect(text).toContain(figure)
    },
    60_000,
  )

  it('keeps the text of a page whose drawings a Word file could not hold', async () => {
    const bytes = await buildSlideDecorPdf()
    const { tree } = await extractDocumentTree(bytes, { pdfium: m })
    // the tree turns such a page into a picture; the flow draws nothing, so nothing is lost
    expect(tree.pages[0]).toMatchObject({ status: 'degraded', reason: 'graphics-lost' })
    const [page] = flowOf(bytes)
    expect(page!.status).toBe('text')
    expect(textsOf(page!).length).toBeGreaterThan(0)
  }, 60_000)

  it('says so when one page is lost, and still reads the others', async () => {
    const doc = await PDFDocument.create()
    for (const text of ['First page.', 'Lost page.', 'Third page.']) {
      doc.addPage([400, 300]).drawText(text, { x: 40, y: 200, size: 12 })
    }
    await doc.flush()
    doc.context.delete(doc.getPage(1).ref)
    const pages = flowOf(await doc.save())
    expect(pages.map((p) => p.status)).toEqual(['text', 'degraded', 'text'])
    expect(pages[1]!.reason).toBe('unreadable')
  }, 60_000)

  it('answers empty for a page the file does not have', async () => {
    const doc = FlowDocument.open(m, await buildListPdf(), undefined)
    expect(doc.page(1)).toEqual({ pageIndex: 1, status: 'empty', blocks: [] })
    expect(doc.page(-1).status).toBe('empty')
    doc.close()
  })
})

// ── recognized text over a scan ──

async function koreanFont(doc: PDFDocument): Promise<PDFFont> {
  doc.registerFontkit(pdfLibFontkit as unknown as Parameters<PDFDocument['registerFontkit']>[0])
  const face = loadFace(
    { id: 'korean', families: ['korean'], bold: false, url: '' },
    new Uint8Array(
      readFileSync(
        resolve(__dirname, '../src/renderer/assets/fonts/GenOfficeSansKR-Regular-subset.woff2'),
      ),
    ),
  )
  return doc.embedFont(face.bytes, { subset: true })
}

/** two columns of letters, each below the last */
function writeDown(page: PDFPage, font: PDFFont): void {
  const columns = ['물은바다에서하늘로올라간다', '구름은비가되어땅으로내린다']
  columns.forEach((text, c) =>
    [...text].forEach((letter, k) =>
      page.drawText(letter, { x: 300 - c * 24, y: 340 - k * 14, size: 12, font }),
    ),
  )
}

/** `tiles` pictures of the whole page with invisible text over them, as scanning programs save it */
async function searchableScan(tiles: number): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const page = doc.addPage([400, 500])
  const png = await doc.embedPng(tinyPng())
  for (let i = 0; i < tiles; i++) page.drawImage(png, { x: 0, y: 0, width: 400, height: 500 })
  page.pushOperators(PDFOperator.of(PDFOperatorNames.SetTextRenderingMode, [PDFNumber.of(3)]))
  LINES.forEach((text, k) => page.drawText(text, { x: 40, y: 400 - k * LEADING, size: SIZE, font }))
  return doc.save()
}

describe('recognized text over a scan', () => {
  it.each([
    ['one picture', 1],
    ['a stack of pictures', 4],
  ])(
    'is read, and the scan itself is no picture of the text (%s)',
    async (_name, tiles) => {
      const [page] = flowOf(await searchableScan(tiles))
      expect(page!.status).toBe('text')
      expect(textsOf(page!)).toEqual([`paragraph:${LINES.join(' ')}`])
      expect(page!.blocks.some((b) => b.kind === 'image')).toBe(false)
    },
    60_000,
  )

  it.each([
    ['one picture', 1],
    ['a stack of pictures', 4],
  ])(
    'is not read in scraps when it runs down the page (%s)',
    async (_name, tiles) => {
      const doc = await PDFDocument.create()
      const page = doc.addPage([400, 400])
      const png = await doc.embedPng(tinyPng())
      for (let i = 0; i < tiles; i++) page.drawImage(png, { x: 0, y: 0, width: 400, height: 400 })
      page.pushOperators(PDFOperator.of(PDFOperatorNames.SetTextRenderingMode, [PDFNumber.of(3)]))
      writeDown(page, await koreanFont(doc))
      expect(flowOf(await doc.save()).map((p) => p.reason)).toEqual(['vertical-text'])
    },
    60_000,
  )
})

// ── cost ──

describe('the cost of a page', () => {
  it('does not decode the pictures it only gives the place of', async () => {
    const doc = await PDFDocument.create()
    const page = doc.addPage([612, 792])
    const png = await doc.embedPng(tinyPng())
    for (let i = 0; i < 3; i++) {
      page.drawImage(png, { x: 72, y: 100 + i * 200, width: 460, height: 160 })
      page.drawText(`Photo ${i + 1} shows the sea in the morning.`, {
        x: 72,
        y: 80 + i * 200,
        size: 12,
      })
    }
    const bytes = await doc.save()

    // the module with a count of what is painted
    let pixels = 0
    let decoded = 0
    const counted = Object.create(m) as PdfiumModule
    counted._FPDFBitmap_Create = (w, h, alpha) => {
      pixels += w * h
      return m._FPDFBitmap_Create(w, h, alpha)
    }
    counted._FPDFImageObj_GetRenderedBitmap = (d, p, o) => {
      decoded++
      return m._FPDFImageObj_GetRenderedBitmap(d, p, o)
    }
    const flow = FlowDocument.open(counted, bytes, undefined)
    const got = flow.page(0)
    flow.close()
    expect(got.blocks.filter((b) => b.kind === 'image')).toHaveLength(3)
    expect(decoded).toBe(0)
    // the page at 72 dpi alone is half a million
    expect(pixels).toBeLessThan(200_000)
  }, 60_000)

  it('gives the memory of a closed document back', async () => {
    const doc = await PDFDocument.create()
    doc.addPage([400, 300]).drawText('Words here.', { x: 40, y: 200, size: 12 })
    // four megabytes nothing refers to
    doc.context.assign(doc.context.nextRef(), doc.context.stream(new Uint8Array(4_000_000)))
    const bytes = await doc.save({ useObjectStreams: false })
    expect(bytes.length).toBeGreaterThan(4_000_000)
    const once = FlowDocument.open(m, bytes, undefined)
    once.page(0)
    once.close()
    const before = m.HEAPU8.length
    for (let i = 0; i < 40; i++) {
      const again = FlowDocument.open(m, bytes, undefined)
      again.page(0)
      again.close()
    }
    expect(m.HEAPU8.length).toBe(before)
  }, 60_000)
})
