// @vitest-environment node
/**
 * Paragraphs the analysis leaves in pieces are put together, on real PDFium, and nothing else is;
 * recognized scans as text; and from a place on the page to its words.
 */
import { beforeAll, describe, expect, it } from 'vitest'
import { buildOcrPageData } from '../../pdf/src/renderer/ocr-layer'
import type { PdfiumModule } from '../../../packages/pdf2docx/src/extract'
import type { PageBlock, TextBlock } from '../../../packages/pdf2docx/src/ir'
import {
  buildPdf,
  loadPdfium,
  type PageItem,
  type TextItem,
} from '../../../packages/pdf-structure/tests/helpers/fixtures'
import { flowTexts, rangeBoxes, rangesUnder, type FlowPage } from '../src/renderer/editors/pdf/flow'
import { FlowDocument } from '../src/renderer/editors/pdf/flow/engine/document'
import { raisedNotes } from '../src/renderer/editors/pdf/flow/engine/raisedNotes'
import {
  captionAndRest,
  wholeParagraphs,
} from '../src/renderer/editors/pdf/flow/engine/wholeParagraphs'
import { recognizedFlowPage } from '../src/renderer/editors/pdf/flow/recognized'

let m: PdfiumModule
beforeAll(async () => {
  m = await loadPdfium()
}, 60_000)

async function flowOf(items: PageItem[]): Promise<FlowPage> {
  const doc = FlowDocument.open(m, await buildPdf([items]), undefined)
  try {
    return doc.page(0)
  } finally {
    doc.close()
  }
}
const line = (text: string, y: number, over: Partial<TextItem> = {}): TextItem => ({
  kind: 'text',
  text,
  x: 72,
  y,
  size: 12,
  ...over,
})
const texts = (page: FlowPage) => flowTexts(page).map(({ source }) => source.text)

const FULL =
  'Water that the sun warms turns into vapour, and about eighty six of a hundred parts of'
const REST = 'it come from the sea.'

/** A paragraph as the analysis gives it, one line for each text */
const block = (
  y: number,
  rows: string[],
  over: { x?: number; size?: number; bold?: boolean } = {},
) => {
  const { x = 72, size = 12, bold = false } = over
  const lines = rows.map((text, i) => {
    const baseline = y - i * 2 * size
    const box = { x0: x, y0: baseline - 2, x1: x + text.length * size * 0.5, y1: baseline + size }
    const span = { text, box, fontSize: size, fontFamily: '', bold, italic: false, color: '000000' }
    return {
      spans: [{ ...span, dir: 'ltr', script: 'latin' }],
      box,
      baseline,
      endsWithHyphen: false,
    }
  })
  const box = { x0: x, y0: lines.at(-1)!.box.y0, x1: lines[0]!.box.x1, y1: y + size }
  return { kind: 'text', lines, box, align: 'left', firstLineIndentPt: 0, dir: 'ltr' } as TextBlock
}
const whole = (blocks: PageBlock[], keep: (b: PageBlock) => boolean = () => false) =>
  wholeParagraphs(blocks, keep).map((b) => (b.kind === 'text' ? b.lines.length : b.kind))

describe('paragraphs in pieces', () => {
  it('joins a full line that ends no sentence with the one under it', () => {
    const [joined, ...others] = wholeParagraphs(
      [block(700, [FULL]), block(676, [REST])],
      () => false,
    )
    expect(others).toEqual([])
    expect(joined).toMatchObject({ box: { x0: 72, y0: 674, y1: 712 } })
    expect((joined as TextBlock).lines.map((l) => l.spans[0]!.text)).toEqual([FULL, REST])
    // and the third line after them; an indented first line too
    expect(whole([block(700, [FULL]), block(676, [FULL]), block(652, [REST])])).toEqual([3])
    expect(whole([block(700, [FULL], { x: 96 }), block(676, [REST])])).toEqual([2])
  })

  it('leaves apart what may be the end of a paragraph', () => {
    // the sentence is over
    expect(whole([block(700, [`${FULL.slice(0, -1)}.`]), block(676, [REST])])).toEqual([1, 1])
    // a short line: the author ended it
    const title = block(700, ['A title of a few words'])
    expect(whole([block(760, [FULL]), title, block(676, [REST])])).toEqual([1, 1, 1])
    // other letters
    expect(whole([block(700, [FULL]), block(676, [REST], { size: 9 })])).toEqual([1, 1])
    expect(whole([block(700, [FULL], { bold: true }), block(676, [REST])])).toEqual([1, 1])
    // far below, indented, beside it in the next column
    expect(whole([block(700, [FULL]), block(640, [REST])])).toEqual([1, 1])
    expect(whole([block(700, [FULL]), block(676, [REST], { x: 96 })])).toEqual([1, 1])
    expect(whole([block(100, [FULL]), block(700, [REST], { x: 600 })])).toEqual([1, 1])
    // a list item, and what belongs to a drawing
    const item = { ...block(700, [FULL]), list: { kind: 'bullet', level: 0, marker: '•' } }
    expect(whole([item as TextBlock, block(676, [REST])])).toEqual([1, 1])
    expect(whole([block(700, [FULL]), block(676, [REST])], () => true)).toEqual([1, 1])
  })

  it('takes out a line break after a full line, and leaves the one of a verse', () => {
    const broken = (texts: string[]) => {
      const { lines, ...rest } = block(700, texts)
      const [first, ...others] = lines
      return {
        ...rest,
        lines: [first!, ...others.map((line) => ({ ...line, hardBreakBefore: true }))],
      } as TextBlock
    }
    const breaks = (texts: string[]) =>
      wholeParagraphs([broken(texts)], () => false).flatMap((b) =>
        (b as TextBlock).lines.map((line) => line.hardBreakBefore === true),
      )
    expect(breaks([FULL, REST])).toEqual([false, false])
    expect(breaks(['Rain on the hill', 'and rain on the sea', 'rain'])).toEqual([false, true, true])
    expect(breaks([`${FULL.slice(0, -1)}.`, REST])).toEqual([false, true])
  })

  it('leaves what belongs to a drawing as it is, which knows it by itself', () => {
    const note = block(700, ['The river.'])
    const vertAlign = { kind: 'superscript', basePt: 10 } as const
    const raised = { ...note.lines[0]!.spans[0]!, text: '1', fontSize: 6, vertAlign }
    note.lines[0]!.spans.push({ ...raised, box: { ...raised.box, y0: 704, y1: 710 } })
    const cell = { colSpan: 1, rowSpan: 1, blocks: [block(500, ['A cell'])] }
    const table = { kind: 'table', box: note.box, rows: [[cell]] } as unknown as PageBlock
    const all: PageBlock[] = [note, table]
    expect(raisedNotes(all, () => true).blocks.every((b, i) => b === all[i])).toBe(true)
    const { blocks, markers } = raisedNotes(all, () => false)
    expect([...markers.values()]).toEqual(['1'])
    expect(blocks[0]).not.toBe(note)
    // a table without a note in it
    expect(blocks[1]).toBe(table)
  })

  it('takes a paragraph out of the caption above it', () => {
    const text = 'Figure 4-1 The cycle\nDrops grow and fall. This is rain, snow or hail.'
    const at = text.indexOf('\n')
    const source = {
      text,
      lines: [
        { start: 0, end: at, box: [0, 20, 100, 30], axis: 'x' },
        { start: at + 1, end: text.length, box: [0, 0, 100, 10], axis: 'x' },
      ],
    } as Parameters<typeof captionAndRest>[0]
    const [caption, rest] = captionAndRest(source)
    expect(caption.text).toBe('Figure 4-1 The cycle')
    expect(rest!.text).toBe('Drops grow and fall. This is rain, snow or hail.')
    expect(rest!.lines).toEqual([
      { start: 0, end: rest!.text.length, box: [0, 0, 100, 10], axis: 'x' },
    ])
    // a caption of two lines stays whole
    const two = { ...source, text: 'Figure 4-1 The cycle\nof water on the whole earth' }
    expect(captionAndRest(two)[1]).toBeNull()
  })
})

describe('words under a box', () => {
  it('finds the words a search hit covers, and nothing beside the text', async () => {
    const page = await flowOf([line(FULL, 700), line(REST, 676)])
    const [{ key, source }] = flowTexts(page) as [ReturnType<typeof flowTexts>[number]]
    const start = source.text.indexOf('sea')
    const boxes = rangeBoxes(source, start, start + 3)
    expect(rangesUnder(page, boxes)).toEqual([{ key, start, end: start + 3 }])
    expect(rangesUnder(page, [[72, 100, 200, 112]])).toEqual([])
  })
})

describe('a scan that was read', () => {
  const geom = { pw: 600, ph: 800, rot: 0, x0: 0, y0: 0, userUnit: 1 }
  const read = (rows: [text: string, left: number, top: number, right: number][]) =>
    buildOcrPageData(
      rows.map(([text, left, top, right]) => ({
        text,
        confidence: 1,
        box: [left / 600, 1 - (top + 14) / 800, right / 600, 1 - top / 800] as [
          number,
          number,
          number,
          number,
        ],
      })),
      geom,
    )!

  it('makes paragraphs of its lines, with a place for the words', () => {
    const page = recognizedFlowPage(
      4,
      read([
        ['날씨는 어느 때 어느 곳의 대기 상태이고 기후는', 60, 100, 540],
        ['오랫동안의 평균이다.', 60, 122, 240],
        ['바람은 기압이 높은 곳에서 낮은 곳으로 분다.', 60, 180, 500],
      ]),
    )
    expect(page).toMatchObject({ pageIndex: 4, status: 'text', lang: 'ko' })
    expect(texts(page)).toEqual([
      '날씨는 어느 때 어느 곳의 대기 상태이고 기후는 오랫동안의 평균이다.',
      '바람은 기압이 높은 곳에서 낮은 곳으로 분다.',
    ])
    const { source } = flowTexts(page)[0]!
    const at = source.text.indexOf('평균')
    const [box] = rangeBoxes(source, at, at + 2)
    // the second line: 122 from the top of an 800 page
    expect(box![1]).toBeCloseTo(800 - 136, 0)
    expect(box![3]).toBeCloseTo(800 - 122, 0)
    expect(box![0]).toBeGreaterThan(100)
  })
})
