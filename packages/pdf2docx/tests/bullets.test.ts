/**
 * Lists whose bullets are drawn shapes (browser-printed PDFs): the entries
 * become Word list items with their level; everything that only looks like a
 * bullet stays text, and the outputs besides Word do not change.
 */
import { describe, expect, it } from 'vitest'
import type { PDFFont, PDFPage } from 'pdf-lib'
import { parseDocx } from '../../docx-engine/src/index'
import { convertPdfToDocx, extractIrDocument } from '../src'
import { detectLists, drawnDots } from '../src/analyze/bullets'
import type { Line, RawPath, Span, TextBlock } from '../src/ir'
import { scriptOf } from '../src/script'
import { loadPdfium } from './helpers/wasm'

type Draw = (page: PDFPage, font: PDFFont, lib: typeof import('pdf-lib')) => void

async function pdfOf(draw: Draw): Promise<Uint8Array> {
  const lib = await import('pdf-lib')
  const doc = await lib.PDFDocument.create()
  const page = doc.addPage([612, 792])
  draw(page, await doc.embedFont(lib.StandardFonts.Helvetica), lib)
  return doc.save()
}

type Shape = 'disc' | 'ring' | 'square' | 'box'

/** the shape a browser draws before a line at `x`, whose text starts 12pt on */
function bullet(
  page: PDFPage,
  lib: typeof import('pdf-lib'),
  shape: Shape,
  x: number,
  baseline: number,
  color = lib.rgb(0, 0, 0),
): void {
  const y = baseline + 3.5
  if (shape === 'disc') page.drawEllipse({ x: x + 2, y, xScale: 2, yScale: 2, color })
  else if (shape === 'ring')
    page.drawEllipse({ x: x + 2, y, xScale: 2, yScale: 2, borderColor: color, borderWidth: 0.7 })
  else if (shape === 'square') page.drawRectangle({ x, y: y - 2, width: 4, height: 4, color })
  else
    page.drawRectangle({
      x,
      y: y - 2,
      width: 4,
      height: 4,
      borderColor: color,
      borderWidth: 0.7,
    })
}

type Entry = [text: string, shape?: Shape, level?: number]

/** lines 16pt apart; an entry's bullet at 82 + 28 × level, its text 12pt on */
const drawList =
  (entries: Entry[], top = 700): Draw =>
  (page, font, lib) =>
    entries.forEach(([text, shape, level = 0], i) => {
      const y = top - i * 16
      if (shape) bullet(page, lib, shape, 82 + 28 * level, y)
      page.drawText(text, { x: shape ? 94 + 28 * level : 60, y, size: 11, font })
    })

/** every paragraph of the Word document: "level text" for a bullet, "level# text" for a number */
async function wordOf(pdf: Uint8Array): Promise<string[]> {
  const { docx } = await convertPdfToDocx(pdf, { pdfium: await loadPdfium() })
  const { blocks } = await parseDocx(docx)
  return blocks
    .map((b) => {
      const text = (b.runs ?? []).map((r) => r.text).join('')
      if (b.type !== 'listItem') return text
      return `${b.list!.ilvl}${b.list!.kind === 'ordered' ? '#' : ''} ${text}`
    })
    .filter((t) => t !== '')
}

const convert = async (draw: Draw): Promise<string[]> => wordOf(await pdfOf(draw))

/** a line, a paragraph and a bullet as the page analysis gives them */
const lineOf = (text: string, x0: number, x1: number, baseline: number): Line => {
  const box = { x0, x1, y0: baseline - 2, y1: baseline + 9 }
  const span: Span = {
    text,
    box,
    fontFamily: 'F',
    fontSize: 11,
    bold: false,
    italic: false,
    color: '000000',
    dir: 'ltr',
    script: scriptOf(text.codePointAt(3)!),
  }
  return { box, baseline, spans: [span], endsWithHyphen: false }
}
const blockOf = (lines: Line[]): TextBlock => ({
  kind: 'text',
  lines,
  box: { x0: 80, x1: 340, y0: lines.at(-1)!.box.y0, y1: lines[0]!.box.y1 },
  align: 'left',
  firstLineIndentPt: 0,
  dir: 'ltr',
})
const dotAt = (baseline: number) => ({
  box: { x0: 82, x1: 86, y0: baseline + 2, y1: baseline + 6 },
  marker: '•',
  color: '000000',
})

describe('drawn bullets', () => {
  it('makes a Word list of three levels, with nothing left of the shapes', async () => {
    const pdf = await pdfOf(
      drawList([
        ['Water moves from the sea to the sky and back again.'],
        ['Rain', 'disc'],
        ['light rain', 'ring', 1],
        ['drizzle', 'square', 2],
        ['mist', 'square', 2],
        ['heavy rain', 'ring', 1],
        ['Snow', 'disc'],
        ['All of it comes down in the end and runs to the sea.'],
      ]),
    )
    expect(await wordOf(pdf)).toEqual([
      'Water moves from the sea to the sky and back again.',
      '0 Rain',
      '1 light rain',
      '2 drizzle',
      '2 mist',
      '1 heavy rain',
      '0 Snow',
      'All of it comes down in the end and runs to the sea.',
    ])
    const { docx } = await convertPdfToDocx(pdf, { pdfium: await loadPdfium() })
    const { blocks } = await parseDocx(docx)
    expect(blocks.filter((b) => JSON.stringify(b).includes('w:drawing'))).toEqual([])
  })

  it('takes the only entry of a deeper list along', async () => {
    expect(
      await convert(
        drawList([
          ['Rain', 'disc'],
          ['only rain', 'ring', 1],
          ['Snow', 'disc'],
        ]),
      ),
    ).toEqual(['0 Rain', '1 only rain', '0 Snow'])
  })

  it('keeps a wrapped entry whole and a paragraph after the list out of it', async () => {
    const long = [
      'The river rises when the snow of the mountains melts in the first warm days',
      'and it carries sand down to the plain.',
    ]
    expect(
      await convert((page, font, lib) => {
        const put = (text: string, x: number, y: number) =>
          page.drawText(text, { x, y, size: 11, font })
        bullet(page, lib, 'disc', 82, 700)
        put('Rain', 94, 700)
        bullet(page, lib, 'disc', 82, 684)
        long.forEach((t, i) => put(t, 94, 684 - i * 16))
        bullet(page, lib, 'disc', 82, 652)
        put('Snow', 94, 652)
        put('All of it comes down in the end.', 60, 636)
      }),
    ).toEqual(['0 Rain', `0 ${long.join(' ')}`, '0 Snow', 'All of it comes down in the end.'])
  })

  it('goes with written numbers: bullets under them, and numbers under bullets', async () => {
    const numbers: Draw = (page, font, lib) => {
      const put = (text: string, x: number, y: number) =>
        page.drawText(text, { x, y, size: 11, font })
      put('1. Rain', 80, 700)
      bullet(page, lib, 'ring', 110, 684)
      put('light rain', 122, 684)
      bullet(page, lib, 'ring', 110, 668)
      put('heavy rain', 122, 668)
      put('2. Snow', 80, 652)
      put('3. Ice', 80, 636)
    }
    expect(await convert(numbers)).toEqual([
      '0# Rain',
      '1 light rain',
      '1 heavy rain',
      '0# Snow',
      '0# Ice',
    ])
    const inside: Draw = (page, font, lib) => {
      const put = (text: string, x: number, y: number) =>
        page.drawText(text, { x, y, size: 11, font })
      bullet(page, lib, 'disc', 82, 700)
      put('Rain', 94, 700)
      put('1. light rain', 108, 684)
      put('2. heavy rain', 108, 668)
      bullet(page, lib, 'disc', 82, 652)
      put('Snow', 94, 652)
    }
    expect(await convert(inside)).toEqual(['0 Rain', '1# light rain', '1# heavy rain', '0 Snow'])
  })

  it('is no deeper for the numbered notes further out that follow it', async () => {
    const notes =
      (size: number, gap: number): Draw =>
      (page, font, lib) => {
        const put = (text: string, x: number, y: number, s = 11) =>
          page.drawText(text, { x, y, size: s, font })
        bullet(page, lib, 'disc', 100, 700)
        put('Rain', 112, 700)
        bullet(page, lib, 'disc', 100, 684)
        put('Snow', 112, 684)
        put('1) A book on water.', 60, 684 - gap, size)
        put('2) A book on ice.', 60, 684 - gap - 14, size)
      }
    const expected = ['0 Rain', '0 Snow', '0# A book on water.', '0# A book on ice.']
    expect(await convert(notes(11, 16))).toEqual(expected)
    expect(await convert(notes(8, 90))).toEqual(expected)
  })

  it('leaves one dot alone, check boxes, two colours and a dotted rule as they are', async () => {
    const lines =
      (draw: Draw): Draw =>
      (page, font, lib) => {
        ;['Rain falls', 'Snow falls', 'Ice melts'].forEach((t, i) =>
          page.drawText(t, { x: 94, y: 700 - i * 16, size: 11, font }),
        )
        draw(page, font, lib)
      }
    const noList = async (draw: Draw) => {
      const pdf = await pdfOf(lines(draw))
      const { docx } = await convertPdfToDocx(pdf, { pdfium: await loadPdfium() })
      const { blocks } = await parseDocx(docx)
      expect(blocks.filter((b) => b.type === 'listItem')).toEqual([])
    }
    await noList((p, _f, lib) => bullet(p, lib, 'disc', 82, 700))
    await noList((p, _f, lib) => [700, 684, 668].forEach((y) => bullet(p, lib, 'box', 82, y)))
    // the key of a chart
    await noList((p, _f, lib) => {
      bullet(p, lib, 'square', 82, 700, lib.rgb(0.8, 0, 0))
      bullet(p, lib, 'square', 82, 684, lib.rgb(0, 0, 0.8))
      bullet(p, lib, 'square', 82, 668, lib.rgb(0, 0.6, 0))
    })
    // signs between the shapes of a drawing
    const signs = await convert((page, font, lib) => {
      for (const y of [700, 684]) {
        bullet(page, lib, 'disc', 82, y)
        page.drawText('~', { x: 94, y, size: 11, font })
      }
    })
    expect(signs.join(' ')).toBe('~ ~')
    await noList((p, _f, lib) => {
      for (let y = 660; y < 712; y += 8) bullet(p, lib, 'disc', 82, y)
    })
  })

  describe('whose bullets stand at the margin of the text', () => {
    /** lines at the margin, 16pt apart; an entry's bullet at the margin too, its text 12pt on */
    const flush =
      (entries: [text: string, shape?: Shape, gap?: number][]): Draw =>
      (page, font, lib) => {
        let y = 716
        for (const [text, shape, gap = 16] of entries) {
          y -= gap
          if (shape) bullet(page, lib, shape, 82, y)
          page.drawText(text, { x: shape ? 94 : 82, y, size: 11, font })
        }
      }
    const long = 'The river rises in spring when the snow of the mountains melts in the sun'

    it('ends the choices of a question where the next question starts', async () => {
      // the last choice is as long as a wrapped line
      const choices = ['90 degrees', '100 degrees', `at 100 degrees, as ${long.toLowerCase()}`]
      const test = [1, 2, 3].flatMap((n): [string, Shape?][] => [
        [`${n}. When does water boil?`],
        ...choices.map((c): [string, Shape] => [c, 'disc']),
      ])
      const question = ['0# When does water boil?', ...choices.map((c) => `0 ${c}`)]
      expect(await convert(flush(test))).toEqual([...question, ...question, ...question])
    })

    it('ends an entry before a heading and before the text after the list', async () => {
      expect(
        await convert(
          flush([['Rain', 'disc'], ['Snow', 'disc'], ['Seas'], ['Salt', 'disc'], [`${long}.`]]),
        ),
      ).toEqual(['0 Rain', '0 Snow', 'Seas', '0 Salt', `${long}.`])
      // no long line on the page tells how far the lines could go
      expect(
        await convert(
          flush([['Water'], ['Melting snow', 'disc'], ['Melted ice', 'disc'], ['Seas']]),
        ),
      ).toEqual(['Water', '0 Melting snow', '0 Melted ice', 'Seas'])
    })

    it('knows a narrow list by the lines of its text that end where the entry does', async () => {
      const narrow: [string, Shape?, number?][] = [
        ['The river rises in the', 'disc', 40],
        ['spring when all of the'],
        ['snow in the hills has'],
        ['melted.'],
        ['Rain', 'disc'],
      ]
      expect(await convert(flush([[`${long}.`], ...narrow]))).toEqual([
        `${long}.`,
        '0 The river rises in the spring when all of the snow in the hills has melted.',
        '0 Rain',
      ])
    })

    it('keeps the wrapped lines of an entry that start under its bullet', async () => {
      const entries: [string, Shape?][] = [
        [long, 'disc'],
        [long],
        ['runs to the sea.'],
        ['Snow', 'disc'],
        ['It ends here.'],
      ]
      expect(await convert(flush(entries))).toEqual([
        `0 ${long} ${long} runs to the sea.`,
        '0 Snow',
        'It ends here.',
      ])
    })
  })

  it('keeps the break inside an entry when its paragraph has longer lines', () => {
    const lines = [
      lineOf('Rain', 94, 120, 700),
      { ...lineOf('a short note', 94, 160, 684), hardBreakBefore: true },
      {
        ...lineOf('the sea takes in all the water that the rivers', 94, 330, 668),
        hardBreakBefore: true,
      },
      { ...lineOf('bring to it', 94, 150, 652), hardBreakBefore: true },
      lineOf('Snow', 94, 125, 636),
    ]
    const [entry] = detectLists([blockOf(lines)], [700, 636].map(dotAt), { next: 1 })
    expect(entry!.list).toMatchObject({ kind: 'bullet', level: 0 })
    // the last line is a wrapped one: its first word had no room above
    expect(entry!.lines.map((l) => l.hardBreakBefore === true)).toEqual([false, true, true, false])
  })

  it('takes the only entry of its colour along where colours tell a state', async () => {
    const states =
      (gap: number): Draw =>
      (page, font, lib) => {
        const [green, amber, red] = [lib.rgb(0, 0.6, 0), lib.rgb(0.9, 0.6, 0), lib.rgb(0.8, 0, 0)]
        ;[green, amber, green, red, amber, lib.rgb(0, 0, 0.8)].forEach((color, i) => {
          bullet(page, lib, 'disc', 82, 700 - i * gap, color)
          page.drawText(`Pump ${i + 1}`, { x: 94, y: 700 - i * gap, size: 11, font })
        })
      }
    const expected = [1, 2, 3, 4, 5, 6].map((n) => `0 Pump ${n}`)
    expect(await convert(states(16))).toEqual(expected)
    expect(await convert(states(30))).toEqual(expected)
  })

  it('makes no list of a checklist, whose squares are the checked boxes', async () => {
    const check = (shapes: Shape[], top: number): Draw =>
      drawList(
        shapes.map((shape, i): Entry => [`${shape} ${i}`, shape]),
        top,
      )
    const items = (words: string[]) => words.filter((t) => /^\d /.test(t))
    const checks: Shape[] = ['square', 'box', 'square', 'square', 'square', 'box']
    expect(items(await convert(check(checks, 700)))).toEqual([])
    // a list with square bullets elsewhere on the page stays one
    const both: Draw = (...args) => {
      check(checks, 700)(...args)
      check(['square', 'square'], 400)(...args)
    }
    expect(items(await convert(both))).toEqual(['0 square 0', '0 square 1'])
  })

  it('puts Korean numbers and the bullets right after them on one level', () => {
    // a Korean letter is about 10pt wide here, "1. " 15pt
    const lines = [
      lineOf('1. 큰 그릇에 넣고 고르게 섞는다', 80, 235, 700),
      lineOf('2. 삼십 분 동안 천천히 굽는다', 80, 225, 684),
      lineOf('밀가루와 마른 재료', 95, 180, 668),
      lineOf('설탕', 95, 115, 652),
    ]
    const lists = detectLists(
      lines.map((l) => blockOf([l])),
      [668, 652].map(dotAt),
      { next: 1 },
    )
    expect(lists.map((b) => [b.list?.kind, b.list?.level])).toEqual([
      ['ordered', 0],
      ['ordered', 0],
      ['bullet', 0],
      ['bullet', 0],
    ])
  })

  it('changes nothing for the other outputs', async () => {
    const pdf = await pdfOf(
      drawList([
        ['Rain', 'disc'],
        ['Snow', 'disc'],
      ]),
    )
    const { irPages } = extractIrDocument(pdf, { pdfium: await loadPdfium() })
    const text = irPages[0]!.blocks.filter((b): b is TextBlock => b.kind === 'text')
    expect(text.every((b) => b.list === undefined)).toBe(true)
  })

  it('sees a ring that is painted as an outline with a hole, and no letters', () => {
    const circle = (r: number, y = 0) =>
      Array.from({ length: 12 }, (_, i) => ({
        x: 50 + r * Math.cos((i * Math.PI) / 6),
        y: y + r * Math.sin((i * Math.PI) / 6),
      }))
    const path = (...points: { x: number; y: number }[][]): RawPath => ({
      subpaths: points.map((p) => ({ points: p, closed: true, hasCurves: true })),
      filled: true,
      stroked: false,
      fillColor: '000000',
      strokeColor: '000000',
      strokeWidth: 0,
    })
    expect(
      drawnDots([path(circle(2), circle(1.4)), path(circle(2, 30))]).map((d) => d.marker),
    ).toEqual(['◦', '•'])
    // an "o" of a word whose letters are outlines has neighbours
    const next = circle(2).map((p) => ({ x: p.x + 6, y: p.y }))
    expect(drawnDots([path(circle(2), circle(1.4)), path(next)])).toEqual([])
  })

  it('sees an outline whose fill is clear, but no tinted shape', () => {
    const ring = (fillAlpha: number): RawPath => ({
      subpaths: [
        {
          points: Array.from({ length: 12 }, (_, i) => ({
            x: 50 + 2 * Math.cos((i * Math.PI) / 6),
            y: 2 * Math.sin((i * Math.PI) / 6),
          })),
          closed: true,
          hasCurves: true,
        },
      ],
      filled: true,
      stroked: true,
      fillColor: 'FFFFFF',
      strokeColor: '202020',
      strokeWidth: 0.7,
      fillAlpha,
    })
    expect(drawnDots([ring(0)])).toMatchObject([{ marker: '◦', color: '202020' }])
    expect(drawnDots([ring(60)])).toEqual([])
  })
})
