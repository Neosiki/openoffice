/**
 * "PDF to HWP" keeps the text of a table in its cells (rhwp patches 0100 to 0110).
 *
 * A PDF that Hangul printed came back as a page of small text boxes: every word and every font
 * change was a box of its own, and a 64-page schedule had 11,251 boxes and no table. The page is
 * drawn in a few ways the importer did not read: a cell shade is a closed polygon instead of a
 * rectangle, the outer frame is drawn twice with a thin and a wide pen, the blank after a word is
 * a run of its own and may end past the cell edge, and the page scale differs a little between
 * the axes. Any of these turned the whole table, or the whole document, away.
 *
 * The pages here are built in code. They are small, but use the same operators.
 */
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import init, { HwpDocument } from '@rhwp/core'

const require = createRequire(import.meta.url)

beforeAll(async () => {
  const wasm = join(dirname(require.resolve('@rhwp/core')), 'rhwp_bg.wasm')
  await init({ module_or_path: readFileSync(wasm) })
})

/** A one-page PDF. Everything is ASCII, so a string's length is its byte length. */
function pdf(content: string, font = 'Helvetica'): Uint8Array {
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    `<< /Type /Font /Subtype /Type1 /BaseFont /${font} /Encoding /WinAnsiEncoding >>`,
  ]
  let body = '%PDF-1.4\n'
  const offsets = objects.map((object, index) => {
    const at = body.length
    body += `${index + 1} 0 obj\n${object}\nendobj\n`
    return at
  })
  const xref = body.length
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
  for (const at of offsets) body += `${String(at).padStart(10, '0')} 00000 n \n`
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  return new TextEncoder().encode(body)
}

const show = (x: number, y: number, text: string, size = 10): string =>
  `BT /F1 ${size} Tf ${x} ${y} Td (${text}) Tj ET\n`

/** A 2x2 grid drawn with a thin pen, and its outer frame drawn again with a wide one. */
const GRID = [
  '0.4 w',
  ...[150, 200, 250].map((y) => `50 ${y} m 250 ${y} l S`),
  ...[50, 150, 250].map((x) => `${x} 150 m ${x} 250 l S`),
  '1.08 w',
  ...[150, 250].map((y) => `49.4 ${y} m 250.6 ${y} l S`),
  ...[50, 250].map((x) => `${x} 149.4 m ${x} 250.6 l S`),
].join('\n')

/** "11.03 Mon ~ 11.07" as Hangul prints it: a run for every word, each with its blank. */
const dateRange = (x: number, y: number): string =>
  show(x, y, '11.03 ') +
  show(x + 27.8, y, 'Mon ') +
  show(x + 50.03, y, '~ ') +
  show(x + 58.65, y, '11.07')

const PAGE = [
  '0.9 g 50 200 m 150 200 l 150 250 l 50 250 l 50 200 l h f* 0 g',
  dateRange(55, 220),
  show(160, 220, 'CENTRE '),
  show(60, 170, 'PHONE'),
  show(160, 170, 'ADDRESS'),
  GRID,
].join('\n')

interface Control {
  type: string
  paraIdx: number
  controlIdx: number
}

const controls = (doc: HwpDocument): Control[] =>
  (JSON.parse(doc.getPageControlLayout(0)) as { controls: Control[] }).controls

/** A page that imports as positioned boxes has a shape for each; a table page has only the table. */
function open(bytes: Uint8Array): { doc: HwpDocument; tables: number; shapes: number } {
  const doc = HwpDocument.importPdf(bytes, {})
  const found = controls(doc)
  return {
    doc,
    tables: found.filter((control) => control.type === 'table').length,
    shapes: found.filter((control) => control.type === 'shape').length,
  }
}

const cellText = (doc: HwpDocument, cell: number): string => {
  const table = controls(doc).find((control) => control.type === 'table')
  if (!table) throw new Error('no table on the page')
  const { paraIdx, controlIdx } = table
  const count = doc.getCellParagraphCount(0, paraIdx, controlIdx, cell)
  return Array.from({ length: count }, (_, index) => {
    const length = doc.getCellParagraphLength(0, paraIdx, controlIdx, cell, index)
    return doc.getTextInCell(0, paraIdx, controlIdx, cell, index, 0, length)
  }).join('\n')
}

describe('a table in a PDF printed by Hangul', () => {
  it('is a table whose cells hold the text, not a page of text boxes', () => {
    const { doc, tables, shapes } = open(pdf(PAGE))
    expect(tables).toBe(1)
    expect(shapes).toBe(0)
    expect([0, 1, 2, 3].map((cell) => cellText(doc, cell).trimEnd())).toEqual([
      '11.03 Mon ~ 11.07',
      'CENTRE',
      'PHONE',
      'ADDRESS',
    ])
    doc.free()
  })

  it('lets a phrase that spans several runs be replaced, and keeps it when saved', () => {
    const { doc } = open(pdf(PAGE))
    const replaced = JSON.parse(doc.replaceAll('11.03 Mon ~ 11.07', '12.01 Tue ~ 12.05', true))
    expect(replaced.count).toBe(1)
    for (const bytes of [doc.exportHwpx(), doc.exportHwp()]) {
      const again = new HwpDocument(bytes)
      expect(again.pageCount()).toBe(1)
      expect(cellText(again, 0).trimEnd()).toBe('12.01 Tue ~ 12.05')
      again.free()
    }
    doc.free()
  })

  it('keeps the height of a blank row among the lines of a cell when saved as .hwp', () => {
    const rows = ['AAA', '   ', 'BBB', 'CCC', 'DDD'].map((row, index) =>
      show(60, 241 - index * 9, row, 8),
    )
    const { doc, tables } = open(pdf([...rows, show(160, 220, 'NEXT'), GRID].join('\n')))
    expect(tables).toBe(1)
    const placeOfB = (from: HwpDocument): number =>
      Number(/<text [^>]*?y="([\d.]+)"[^>]*>B</.exec(from.renderPageSvg(0))?.[1])
    const expected = placeOfB(doc)
    for (const bytes of [doc.exportHwp(), doc.exportHwpx()]) {
      const again = new HwpDocument(bytes)
      expect(placeOfB(again)).toBeCloseTo(expected, 0)
      again.free()
    }
    doc.free()
  })

  it('imports bold text on a page whose scale differs a little between the axes', () => {
    const page = 'q 0.119935 0 0 0.119869 0 0 cm 4 w 2 Tr BT /F1 100 Tf 500 1800 Td (BOLD) Tj ET Q'
    const { doc, shapes } = open(pdf(page))
    expect(shapes).toBe(1)
    doc.free()
  })
})

describe('a table that has to stay positioned text', () => {
  it('keeps the words of one line of a cell in one text box, apart from the next cell', () => {
    // The word across the inner line says nothing about its cell, so the grid is no table.
    const across = show(110, 170, 'MMMMMMMM')
    const { doc, tables } = open(
      pdf([dateRange(55, 220), show(160, 220, 'NEXT'), across, GRID].join('\n')),
    )
    expect(tables).toBe(0)
    expect(JSON.parse(doc.replaceAll('11.03 Mon ~ 11.07', 'NEXT WEEK', true)).count).toBe(1)
    expect(JSON.parse(doc.replaceAll('NEXT WEEKNEXT', '', true)).count).toBe(0)
    doc.free()
  })
})
