/**
 * Excel from a page that lies on its head (turned by 180° and saved), and from
 * one whose font only says so: a mirrored font matrix gives every letter the
 * same angle while it stands upright.
 */
import JSZip from 'jszip'
import { degrees, PDFDocument, PDFName, StandardFonts } from 'pdf-lib'
import { describe, expect, it } from 'vitest'
import { convertPdfToDocx, convertPdfToXlsx } from '../src'
import { setUpright } from '../src/extract/upside-down'
import { mkChar } from './helpers/chars'
import { loadPdfium } from './helpers/wasm'

const ROWS = [
  ['Region', 'Visitors', 'Change'],
  ['North', '1204', 'up'],
  ['South', '987', 'down'],
  ['Harbour', '431', 'up'],
  // the narrow 1 stands well apart from its neighbours
  ['1,250', '11.1', '2026-01-11'],
]
/** what Excel has in those cells */
const CELLS = [...ROWS.slice(0, -1), ['1250', '11.1', '2026-01-11']]
const W = 612
const H = 792

type Lie = 'upright' | 'rotated page' | 'turned text' | 'mirrored font'

/** a heading, a ruled table and a closing line, lying as told */
async function reportPdf(lie: Lie): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const page = doc.addPage([W, H])
  const raw: string[] = []
  const at = (x: number, y: number): [number, number] =>
    lie === 'turned text' ? [W - x, H - y] : [x, y]
  const write = (text: string, x: number, y: number) => {
    const [px, py] = at(x, y)
    if (lie === 'mirrored font') raw.push(`BT /F1 -12 Tf -1 0 0 -1 ${px} ${py} Tm (${text}) Tj ET`)
    else
      page.drawText(text, {
        x: px,
        y: py,
        size: 12,
        font,
        ...(lie === 'turned text' ? { rotate: degrees(180) } : {}),
      })
  }
  const rule = (x0: number, y0: number, x1: number, y1: number) => {
    const [ax, ay] = at(x0, y0)
    const [bx, by] = at(x1, y1)
    page.drawLine({ start: { x: ax, y: ay }, end: { x: bx, y: by }, thickness: 1 })
  }
  write('Harbour town report', 72, 720)
  ROWS.forEach((row, r) => row.forEach((cell, c) => write(cell, 80 + c * 140, 660 - r * 24)))
  for (let r = 0; r <= ROWS.length; r++) rule(72, 676 - r * 24, 492, 676 - r * 24)
  for (let c = 0; c <= 3; c++) rule(72 + c * 140, 676, 72 + c * 140, 676 - ROWS.length * 24)
  write('Counted at the gate every morning', 72, 520)
  if (raw.length > 0) {
    page.node.setFontDictionary(PDFName.of('F1'), font.ref)
    const stream = doc.context.register(doc.context.stream(raw.join('\n')))
    page.node.addContentStream(stream)
  }
  if (lie === 'rotated page') page.setRotation(degrees(180))
  return doc.save()
}

async function sheetOf(lie: Lie): Promise<{ cells: string[][]; styles: string[]; status: string }> {
  const r = await convertPdfToXlsx(await reportPdf(lie), { pdfium: await loadPdfium() })
  const xml = await (
    await JSZip.loadAsync(r.xlsx)
  )
    .file('xl/worksheets/sheet1.xml')!
    .async('string')
  const cells = [...xml.matchAll(/<row [^>]*>(.*?)<\/row>/gs)].map((row) =>
    [...row[1]!.matchAll(/<c [^>]*>(.*?)<\/c>/gs)]
      .map((c) => c[1]!.replace(/<[^>]*>/g, '').trim())
      .filter((text) => text !== ''),
  )
  return {
    cells: cells.filter((row) => row.length > 0),
    // the borders of a cell are in its style
    styles: [...xml.matchAll(/<c r="\w+" s="(\d+)"/g)].map((c) => c[1]!),
    status: r.pageResults[0]!.status,
  }
}

const READ = [['Harbour town report'], ...CELLS, ['Counted at the gate every morning']]

describe('Excel from a page that lies on its head', () => {
  it.each(['upright', 'rotated page', 'turned text', 'mirrored font'] as const)(
    'reads the rows from the top and the words from their beginning: %s',
    async (lie) => {
      const { styles } = await sheetOf('upright')
      expect(new Set(styles).size).toBeGreaterThan(1)
      expect(await sheetOf(lie)).toEqual({ cells: READ, styles, status: 'ok' })
    },
  )

  it('stays a picture in Word', async () => {
    const r = await convertPdfToDocx(await reportPdf('rotated page'), {
      pdfium: await loadPdfium(),
    })
    expect(r.pageResults[0]).toMatchObject({ status: 'degraded', reason: 'vertical-text' })
  })
})

describe('the order of letters after the turn', () => {
  const same = { point: (x: number, y: number): [number, number] => [x, y], rect: () => {} }
  const line = (text: string, from: number, step: number, y: number) =>
    [...text].map((ch, i) => mkChar(ch, from + i * step, { y }))
  const read = (chars: ReturnType<typeof line>) =>
    setUpright({ chars, boxes: [], paths: [] }, same)
      .map((c) => c.text)
      .join('')

  it('is turned round only in lines that run backwards', () => {
    expect(read([...line('olleh', 100, -8, 700), ...line('there', 60, 8, 680)])).toBe('hellothere')
  })

  it('keeps a space PDFium put in only where there is room for one', () => {
    // "to go" from its end, with a space of PDFium's at a real gap and one inside a word
    const [o, g, second, t] = [line('o', 100, 0, 700), line('g', 95, 0, 700), 76, 71]
    const space = { ...mkChar(' ', 90, { y: 700 }), isGenerated: true }
    const chars = [...o, space, ...g, space, ...line('o', second, 0, 700), ...line('t', t, 0, 700)]
    expect(read(chars)).toBe('to go')
  })

  it('goes by the room letters have, not by their ink', () => {
    const one = mkChar('1', 90, { y: 700 })
    one.box = { ...one.box, x0: 92, x1: 93 }
    const space = { ...mkChar(' ', 90, { y: 700 }), isGenerated: true }
    expect(read([...line('0', 95, 0, 700), space, one, space, ...line('2', 85, 0, 700)])).toBe(
      '210',
    )
  })

  it('is left alone where the writing itself runs from right to left', () => {
    expect(read(line('שלום', 100, -8, 700))).toBe('שלום')
  })
})
