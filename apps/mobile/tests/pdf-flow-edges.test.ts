// @vitest-environment node
/**
 * Lines at the edges of a page that look like running heads and are text, and
 * pages that lie on their head (flow/engine/numberedLines.ts, turnedPages.ts),
 * on real PDFium.
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { degrees, PDFDocument, StandardFonts, type PDFPage } from 'pdf-lib'
import { beforeAll, describe, expect, it } from 'vitest'
import type { PdfiumModule } from '../../../packages/pdf2docx/src/extract'
import { inReadingOrder } from '../../../packages/pdf2docx/src/extract/upside-down'
import type { PdfChar } from '../../../packages/pdf2docx/src/ir'
import {
  buildPdf,
  loadPdfium,
  para,
  wordLines,
  type TextItem,
} from '../../../packages/pdf-structure/tests/helpers/fixtures'
import { splitSentences, type FlowParagraph } from '../src/renderer/editors/pdf/flow'
import { FlowDocument } from '../src/renderer/editors/pdf/flow/engine/document'
import { turnToUpright } from '../src/renderer/editors/pdf/flow/engine/turnedPages'
import { loadFace, pdfLibFontkit } from '../src/renderer/editors/sheets/pdf/fonts'

let m: PdfiumModule
beforeAll(async () => {
  m = await loadPdfium()
}, 60_000)

/** the texts of every page */
function textsOf(bytes: Uint8Array): string[][] {
  const doc = FlowDocument.open(m, bytes, undefined)
  try {
    return Array.from({ length: doc.pageCount }, (_, i) =>
      doc.page(i).blocks.map((b) => ('text' in b ? b.text : b.kind)),
    )
  } finally {
    doc.close()
  }
}

const line = (text: string, y: number, over: Partial<TextItem> = {}): TextItem => ({
  kind: 'text',
  text,
  x: 72,
  y,
  size: 10,
  ...over,
})
/** six pages, each with its own text under what `top` gives it */
const pages = (top: (n: number) => TextItem[], y = 660) =>
  buildPdf(
    Array.from({ length: 6 }, (_, i) => [...top(i + 1), ...para(wordLines(i * 31, 9), 72, y)]),
  )

describe('a first line that counts with the pages', () => {
  it('stays when it is a title', async () => {
    for (const title of ['Lesson', 'Page']) {
      const all = textsOf(await pages((n) => [line(`${title} ${n}`, 740, { size: 18 })]))
      expect(all.map(([first]) => first)).toEqual([1, 2, 3, 4, 5, 6].map((n) => `${title} ${n}`))
    }
  }, 60_000)

  it('stays when it is a line of the paragraph under it', async () => {
    const all = textsOf(await pages((n) => [line(`Sheet ${n} tells of the sea`, 743)], 730))
    all.forEach(([first], i) => expect(first).toMatch(new RegExp(`^Sheet ${i + 1} tells`)))
  }, 60_000)

  it('goes when it stands apart in the size of the text, or is a page number', async () => {
    const heads: ((n: number) => TextItem[])[] = [
      (n) => [line(`Water and Weather, sheet ${n}`, 770)],
      // as near as the next line of the text
      (n) => [line(`Page ${n} of 6`, 743)],
      (n) => [line(`- ${n} -`, 760, { size: 18 })],
      (n) => [line(['i', 'ii', 'iii', 'iv', 'v', 'vi'][n - 1]!, 760, { size: 18 })],
    ]
    for (const head of heads) {
      const all = textsOf(await pages(head, 730))
      for (const [i, texts] of all.entries()) {
        expect(texts).toEqual([wordLines(i * 31, 9).join(' ')])
      }
    }
  }, 60_000)

  it('goes when it is the same on other pages, whatever number is in it', async () => {
    const all = textsOf(await pages(() => [line('Class of 2026', 740, { size: 18 })]))
    expect(all.flat().filter((t) => t.includes('2026')).length).toBeLessThan(2)
  }, 60_000)
})

describe('numbers of footnotes in the text', () => {
  /** "word" and a small raised number after it, then more words */
  async function noted(
    before: string,
    marker: string,
    after: string,
    { size = 7, up = 5, next = '' } = {},
  ) {
    const doc = await PDFDocument.create()
    const font = await doc.embedFont(StandardFonts.Helvetica)
    const page = doc.addPage([500, 700])
    let x = 60
    const put = (text: string, em: number, above = 0) => {
      page.drawText(text, { x, y: 500 + above, size: em, font })
      x += font.widthOfTextAtSize(text, em)
    }
    put(before, 12)
    put(marker, size, up)
    put(after, 12)
    if (next) page.drawText(next, { x: 60, y: 486, size: 12, font })
    page.drawText('1) A note.', { x: 60, y: 120, size: 8, font })
    const flow = FlowDocument.open(m, await doc.save(), undefined)
    const [block] = flow.page(0).blocks
    flow.close()
    return block as FlowParagraph
  }

  it('are kept beside it, so that the sentences before and after come apart', async () => {
    const block = await noted('Rivers run to the sea.', '1', ' They pass our town.')
    expect(block.text).toBe('Rivers run to the sea. They pass our town.')
    expect(block.notes).toEqual([{ at: 22, marker: '1' }])
    expect(splitSentences(block.text, 'en')).toHaveLength(2)
    // each letter keeps its place although one stands between them
    expect(block.lines[0]!.stops).toHaveLength(block.text.length + 1)
    const later = block.lines[0]!.stops![23]!
    expect(later - block.lines[0]!.stops![22]!).toBeGreaterThan(5)
  }, 60_000)

  it('are told from powers and formulas', async () => {
    for (const [before, marker, after] of [
      ['A field of 20 m', '2', ' is small.'],
      ['We write x', '3', ' for the cube.'],
      ['Some 10', '6', ' people live there.'],
    ] as const) {
      expect((await noted(before, marker, after)).notes, before).toBeUndefined()
    }
    expect((await noted('The river', '2', ' is long.')).notes).toEqual([{ at: 9, marker: '2' }])
  }, 60_000)

  it('are found in the size browsers give them', async () => {
    const { text, notes } = await noted('The river', '2)', ' is long.', { size: 10, up: 4.8 })
    expect(text).toBe('The river is long.')
    expect(notes).toEqual([{ at: 9, marker: '2)' }])
  }, 60_000)

  it('stand right after the last word of a line', async () => {
    const before = 'All of the water that falls on these mountains ends in one river'
    const { text, notes } = await noted(before, '3', '', { next: 'and with it in the sea.' })
    expect(text).toBe(`${before} and with it in the sea.`)
    expect(notes).toEqual([{ at: before.length, marker: '3' }])
  }, 60_000)
})

describe('a list whose bullets are drawn', () => {
  async function listed(draw: (page: PDFPage) => void) {
    const doc = await PDFDocument.create()
    const font = await doc.embedFont(StandardFonts.Helvetica)
    const page = doc.addPage([500, 700])
    const lines: [string, number][] = [
      ['Rain sinks into the ground.', 60],
      ['Some of it stays there.', 80],
      ['The rest runs into rivers.', 60],
    ]
    lines.forEach(([text, x], i) => page.drawText(text, { x, y: 500 - i * 18, size: 12, font }))
    draw(page)
    const flow = FlowDocument.open(m, await doc.save(), undefined)
    const { blocks } = flow.page(0)
    flow.close()
    return blocks.map((b) =>
      b.kind === 'listItem' ? [b.level, b.marker, b.text] : [b.kind, 'text' in b ? b.text : ''],
    )
  }

  it('has an entry for each, the deeper ones further in', async () => {
    expect(
      await listed((page) => {
        page.drawCircle({ x: 48, y: 504, size: 2 })
        page.drawCircle({ x: 68, y: 486, size: 2, borderWidth: 0.7, opacity: 0 })
        page.drawCircle({ x: 48, y: 468, size: 2 })
        page.drawCircle({ x: 68, y: 200, size: 2 })
      }),
    ).toEqual([
      [0, '•', 'Rain sinks into the ground.'],
      [1, expect.stringMatching(/[•◦]/), 'Some of it stays there.'],
      [0, '•', 'The rest runs into rivers.'],
    ])
  }, 60_000)

  it('is none for marks that stand elsewhere, alone, or are too large', async () => {
    const plain = await listed(() => {})
    for (const draw of [
      (page: PDFPage) => page.drawCircle({ x: 48, y: 504, size: 2 }),
      (page: PDFPage) => [504, 486, 468].forEach((y) => page.drawCircle({ x: 15, y, size: 2 })),
      (page: PDFPage) => [515, 497, 479].forEach((y) => page.drawCircle({ x: 48, y, size: 2 })),
      (page: PDFPage) => [504, 486, 468].forEach((y) => page.drawCircle({ x: 45, y, size: 6 })),
    ]) {
      expect(await listed(draw)).toEqual(plain)
    }
  }, 60_000)
})

describe('a line that fills a wide column', () => {
  const page = (texts: readonly string[]) =>
    buildPdf([texts.map((text, i) => line(text, 600 - i * 15))])
  const LONG =
    'The river comes down from the hills and goes past the town and the fields until it is'

  it('goes on in the next one, though a short word would have fitted', async () => {
    expect(textsOf(await page([LONG, 'as wide as a lake there.']))).toEqual([
      [`${LONG} as wide as a lake there.`],
    ])
  }, 60_000)
})

describe('a page that lies on its head', () => {
  const SENTENCES = ['3. 앞으로', '물은 돌고 돈다. 쓰고 버린 물도 온다.', '비가 온다.']

  async function korean(turn: number, texts: readonly string[]) {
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
    const page = doc.addPage([400, 500])
    page.setRotation(degrees(turn))
    texts.forEach((text, k) => page.drawText(text, { x: 40, y: 400 - k * 60, size: 12, font }))
    return doc.save()
  }

  it.each([0, 90, 180, 270])(
    'reads its lines from their beginning (/Rotate %i)',
    async (turn) => {
      expect(textsOf(await korean(turn, SENTENCES))).toEqual([SENTENCES])
    },
    60_000,
  )

  it('is read forwards where each letter is drawn by itself, though it has only a few', async () => {
    for (const words of [
      ['Go on', 'Stop'],
      ['Water rises high', 'and falls as rain'],
    ]) {
      const doc = await PDFDocument.create()
      const font = await doc.embedFont(StandardFonts.Helvetica)
      const page = doc.addPage([400, 500])
      page.setRotation(degrees(180))
      words.forEach((text, k) => {
        let x = 40
        for (const letter of text) {
          if (letter !== ' ') page.drawText(letter, { x, y: 400 - k * 60, size: 12, font })
          x += font.widthOfTextAtSize(letter, 12)
        }
      })
      expect(textsOf(await doc.save())).toEqual([words])
    }
  }, 60_000)

  /** Letters 10 wide from x 0 on, standing on y 100, or hanging from it. */
  const letters = (text: string, { angle = 0, hanging = false, from = 0, step = 10 } = {}) =>
    [...text].map((ch, i) => {
      const x = from + i * step
      const y0 = hanging ? 92 : 98
      const box = { x0: x, x1: x + 9, y0, y1: y0 + 10 }
      return {
        text: ch,
        code: ch.codePointAt(0)!,
        box,
        looseBox: box,
        originX: x,
        originY: 100,
        angle,
        fontSize: 10,
        isGenerated: false,
      } as PdfChar
    })

  it('is not a page whose upright letters a mirrored font turns', () => {
    expect(turnToUpright(letters('water', { angle: Math.PI, hanging: true }))).toBe(2)
    expect(turnToUpright(letters('water', { angle: -Math.PI, hanging: true }))).toBe(2)
    expect(turnToUpright(letters('water', { angle: Math.PI }))).toBe(0)
    expect(turnToUpright(letters('water'))).toBe(0)
  })

  it('has only the lines turned round that run backwards, and no others', () => {
    const read = (chars: readonly PdfChar[]) =>
      inReadingOrder(chars)
        .map((c) => c.text)
        .join('')
    expect(read(letters('물이', { from: 50, step: -10 }))).toBe('이물')
    expect(read(letters('물이'))).toBe('물이')
    // a space PDFium put in stays only where there is room for one
    const [far, near, last] = letters('가나다', { from: 70, step: -10 })
    const place = { x0: 40, x1: 49 }
    const wide = {
      ...last!,
      box: { ...last!.box, ...place },
      looseBox: { ...last!.looseBox, ...place },
      originX: 40,
    }
    const space = { ...near!, text: ' ', code: 32, isGenerated: true, fontSize: 1 }
    expect(read([far!, space, near!, space, wide])).toBe('다 나가')
    // Hebrew runs to the left as it should
    expect(read(letters('שלום', { from: 50, step: -10 }))).toBe('שלום')
  })
})
