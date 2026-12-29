/**
 * Super- and subscripts: small text off the baseline right beside its word
 * becomes w:vertAlign in the Word output; small text that only stands nearby
 * keeps its size, and the outputs besides Word do not change.
 */
import { describe, expect, it } from 'vitest'
import type { PDFFont, PDFPage } from 'pdf-lib'
import { parseDocx } from '../../docx-engine/src/index'
import { convertPdfToDocx, extractIrDocument } from '../src'
import { markRaisedText } from '../src/analyze/raised'
import type { PdfChar, Stroke } from '../src/ir'
import { mkText } from './helpers/chars'
import { loadPdfium } from './helpers/wasm'

/** [text, size, height above the line, gap before it] */
type Part = [text: string, size?: number, up?: number, gap?: number]

function drawParts(page: PDFPage, font: PDFFont, parts: Part[], x: number, y: number): void {
  for (const [text, size = 12, up = 0, gap = 0] of parts) {
    x += gap
    page.drawText(text, { x, y: y + up, size, font })
    x += font.widthOfTextAtSize(text, size)
  }
}

async function pdfOf(draw: (page: PDFPage, font: PDFFont) => void): Promise<Uint8Array> {
  const { PDFDocument, StandardFonts } = await import('pdf-lib')
  const doc = await PDFDocument.create()
  const page = doc.addPage([612, 792])
  draw(page, await doc.embedFont(StandardFonts.Helvetica))
  return doc.save()
}

interface RunLike {
  text: string
  vertAlign?: string
  sizeHalfPoints?: number
}

/** runs as text, "^{…}" raised and "_{…}" lowered */
const written = (runs: readonly RunLike[]): string =>
  runs
    .map((r) => (r.vertAlign ? `${r.vertAlign === 'superscript' ? '^' : '_'}{${r.text}}` : r.text))
    .join('')

async function wordRuns(pdf: Uint8Array): Promise<RunLike[]> {
  const { docx } = await convertPdfToDocx(pdf, { pdfium: await loadPdfium() })
  return (await parseDocx(docx)).blocks.flatMap((b) => (b.runs ?? []) as RunLike[])
}

const line = async (...parts: Part[]): Promise<string> =>
  written(await wordRuns(await pdfOf((page, font) => drawParts(page, font, parts, 72, 700))))

describe('super- and subscripts', () => {
  it('raises note numbers and powers, lowers indices, at the size of their neighbours', async () => {
    const pdf = await pdfOf((page, font) =>
      drawParts(
        page,
        font,
        [
          ['It ends.'],
          ['1)', 7.7, 5.3],
          [' Then 30 m'],
          ['2', 7.7, 5.3],
          [' of H'],
          ['2', 7.7, -1],
          ['O'],
        ],
        72,
        700,
      ),
    )
    const runs = await wordRuns(pdf)
    expect(written(runs)).toBe('It ends.^{1)} Then 30 m^{2} of H_{2}O')
    expect(runs.map((r) => r.sizeHalfPoints)).toEqual(runs.map(() => 24))
    // the space after a script belongs to the line
    expect(runs.filter((r) => r.vertAlign).every((r) => !r.text.endsWith(' '))).toBe(true)
  })

  it('takes the shapes that word processors, TeX and browsers draw', async () => {
    // note numbers of Hancom Office: little smaller, little raised
    expect(await line(['a law'], ['9)', 9, 2.6], [', and'])).toBe('a law^{9)}, and')
    expect(await line(['model'], ['BASE', 8.8, -1.9], [' was'])).toBe('model_{BASE} was')
    // <sup> and <sub> of a browser
    expect(await line(['x'], ['2', 10, 4], [' and y'], ['1', 10, -2.6], ['.'])).toBe(
      'x^{2} and y_{1}.',
    )
    // at the start of a note, and with a space before it
    expect(await line(['3', 8, 5], ['See the table'])).toBe('^{3}See the table')
    expect(await line(['(first)'], ['1', 7.7, 5.3, 5], ['Rain'])).toMatch(/^\(first\) ?\^\{1\}/)
  })

  it('leaves small text that is no script as it is', async () => {
    // on the line, centred against a big word, far away, over the word
    expect(await line(['Name '], ['(small)', 8], [' next'])).not.toContain('{')
    expect(await line(['Title', 24], ['(part one)', 12, 3.6], [' next', 24])).not.toContain('{')
    expect(await line(['Title', 24], ['(1)', 14, 2.6], [' next', 24])).not.toContain('{')
    expect(await line(['Total'], ['12', 8, 5, 60])).not.toContain('{')
    // the text beside a large first letter
    const text = 'he river rises in spring when the snow of the mountains melts away'
    expect(await line(['T', 20], [text, 12, 6])).not.toContain('{')
    // half: figures over and under a bar
    const half = await pdfOf((page, font) => {
      drawParts(page, font, [['a half is'], [' ', 12], ['1', 8, 5]], 72, 700)
      const x = 72 + font.widthOfTextAtSize('a half is ', 12)
      page.drawText('2', { x, y: 695, size: 8, font })
      page.drawLine({
        start: { x: x - 1, y: 703.5 },
        end: { x: x + 5.5, y: 703.5 },
        thickness: 0.5,
      })
    })
    expect(written(await wordRuns(half))).not.toContain('{')
  })

  it('works in table cells', async () => {
    const pdf = await pdfOf((page, font) => {
      for (const y of [600, 640, 680]) {
        page.drawLine({ start: { x: 72, y }, end: { x: 372, y }, thickness: 1 })
      }
      for (const x of [72, 222, 372]) {
        page.drawLine({ start: { x, y: 600 }, end: { x, y: 680 }, thickness: 1 })
      }
      drawParts(page, font, [['CO'], ['2', 7.7, -1], [' in air']], 80, 655)
      drawParts(page, font, [['area m'], ['2', 7.7, 5.3]], 230, 655)
      drawParts(page, font, [['low text']], 80, 612)
      drawParts(page, font, [['30']], 230, 622)
    })
    const { docx } = await convertPdfToDocx(pdf, { pdfium: await loadPdfium() })
    const { blocks } = await parseDocx(docx)
    const cells = blocks
      .find((b) => b.type === 'table')!
      .table!.rows.flatMap((r) =>
        r.map((c) => (c.richParas ?? []).map((p) => written(p.runs as RunLike[])).join('|')),
      )
    expect(cells).toEqual(['CO_{2} in air', 'area m^{2}', 'low text', '30'])
  })

  it('changes nothing for the other outputs', async () => {
    const pdf = await pdfOf((p, f) => drawParts(p, f, [['30 m'], ['2', 7.7, 5.3]], 72, 700))
    const plain = extractIrDocument(pdf, { pdfium: await loadPdfium() })
    expect(JSON.stringify(plain.irPages)).not.toContain('vertAlign')
  })

  const marks = (chars: readonly PdfChar[]): string =>
    chars.map((c) => (c.vertAlign ? `${c.vertAlign.kind.slice(0, 3)}:${c.text}` : c.text)).join(' ')

  it('leaves the reading over a word and a real footnote alone', () => {
    const base = mkText('漢字', 100, { fontSize: 12 })
    const reading = mkText('かん', 101, { fontSize: 6, y: 711 })
    const over = [...base.chars, ...reading.chars]
    markRaisedText(over, [])
    expect(marks(over)).toBe('漢 字 か ん')
    // beside a large letter the row above shares the line
    const large = mkText('A', 80, { fontSize: 24 })
    const low = mkText('sea', large.endX, { fontSize: 12 })
    const high = mkText('ice', low.endX, { fontSize: 8, y: 710 })
    const row = [...large.chars, ...low.chars, ...high.chars]
    markRaisedText(row, [])
    expect(marks(row)).toBe('A s e a i c e')
    const word = mkText('sea', 100, { fontSize: 12 })
    const note = mkText('1', word.endX, { fontSize: 7, y: 705 }).chars[0]!
    const noted = [...word.chars, { ...note, text: '', noteRef: '101' }]
    markRaisedText(noted, [])
    expect(noted.every((c) => c.vertAlign === undefined)).toBe(true)
  })

  it('tells a bar under a number from the rules of a table', () => {
    const make = () => {
      const word = mkText('m', 100, { fontSize: 12 })
      return [...word.chars, ...mkText('2', word.endX, { fontSize: 8, y: 705 }).chars]
    }
    const rule = (x0: number, x1: number): Stroke => ({
      box: { x0, x1, y0: 702, y1: 702.5 },
      orientation: 'h',
      widthPt: 0.5,
      color: '000000',
    })
    const under = mkText('4', make()[1]!.originX, { fontSize: 8, y: 695 }).chars
    const barred = [...make(), ...under]
    markRaisedText(barred, [rule(105, 111)])
    expect(marks(barred)).toBe('m 2 4')
    // with nothing under it the bar is the underline of a link
    const linked = make()
    markRaisedText(linked, [rule(105, 111)])
    expect(marks(linked)).toBe('m sup:2')
    // a stamp has a frame around it
    const framed = make()
    const top = { ...rule(105, 111), box: { x0: 105, x1: 111, y0: 713, y1: 713.5 } }
    markRaisedText(framed, [rule(105, 111), top])
    expect(marks(framed)).toBe('m 2')
    const ruled = make()
    markRaisedText(ruled, [rule(40, 300)])
    expect(marks(ruled)).toBe('m sup:2')
  })
})
