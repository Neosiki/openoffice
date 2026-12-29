// @vitest-environment jsdom
// The text file of "Change to another format": the words as the text without the pages has them, a
// line for each paragraph, with the changes that are not saved yet.
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { degrees, PDFDocument, StandardFonts } from 'pdf-lib'
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { DrawingInput, TextInsertInput } from '../../pdf/src/shared/ipc'
import { buildTablePdf } from '../../../packages/pdf2docx/tests/helpers/fixtures'
import { setEngineAssetLoader } from '../src/renderer/editors/pdf/engine/assets'
import type { BundledFontAsset } from '../src/renderer/editors/pdf/engine/fontTable'
import type { FlowBlock } from '../src/renderer/editors/pdf/flow'
import { pageAsText } from '../src/renderer/tools/convert/text'
import { createEngineCore, initPdfium, type EnginePdfium } from '../src/renderer/tools/engine/core'
import { bundledFontFile } from './pdf-engine/bundled-fonts'
import { openStudy, setUpStudy, tearDownStudy, textPdf } from './helpers/pdfStudy'

const load = createRequire(import.meta.url)
let pdfium: EnginePdfium
beforeAll(async () => {
  const { init } = await import('@embedpdf/pdfium')
  const wasmBinary = new Uint8Array(readFileSync(load.resolve('@embedpdf/pdfium/pdfium.wasm')))
  pdfium = await initPdfium(init as (o: object) => Promise<unknown>, { wasmBinary })
}, 60_000)
beforeEach(() => {
  setUpStudy()
  const files: Record<string, string> = {
    'pdfium.wasm': '@embedpdf/pdfium/pdfium.wasm',
    'hb-subset.wasm': 'harfbuzzjs/hb-subset.wasm',
  }
  setEngineAssetLoader(async (asset) =>
    files[asset]
      ? new Uint8Array(readFileSync(load.resolve(files[asset])))
      : bundledFontFile(asset as BundledFontAsset),
  )
})
afterEach(tearDownStudy)

const never = async (): Promise<never> => {
  throw new Error('not used here')
}
const core = () =>
  createEngineCore({
    loadPdfium: async () => pdfium,
    loadQpdf: never,
    fieldTextFont: never,
    pictures: { decodable: async () => false, toJpeg: async () => null, recode: async () => null },
    randomBytes: (n) => new Uint8Array(n),
  })
const wordsIn = (files: readonly { bytes: Uint8Array }[]) =>
  new TextDecoder().decode(files[0]!.bytes)
async function asText(bytes: Uint8Array, pages?: string): Promise<string> {
  const made = await core().convert(bytes.slice(), 'a.pdf', {
    format: 'txt',
    ...(pages ? { pages } : {}),
  })
  if (!made.ok) throw new Error(made.reason)
  return wordsIn(made.files)
}
/** What the PDF tool "save as text" makes of the same file. */
async function byTool(bytes: Uint8Array): Promise<string> {
  const file = { name: 'a.pdf', mime: 'application/pdf', readBytes: async () => bytes.slice() }
  const made = await core().run('toText', [file], {})
  if (!made.ok) throw new Error(made.reason)
  return wordsIn(made.files)
}

const text = (words: string) => ({ text: words, lines: [] })

describe('a page as text', () => {
  it('has a line for each paragraph, tabs between cells, bullets, and the footnotes last', () => {
    const cell = (words: string, col: number) => ({
      ...text(words),
      col,
      colSpan: 1,
      rowSpan: 1,
      box: [0, 0, 1, 1] as [number, number, number, number],
    })
    const blocks: FlowBlock[] = [
      { kind: 'heading', level: 1, ...text('Water') },
      { kind: 'paragraph', role: 'note', marker: '12', ...text('A note.') },
      { kind: 'paragraph', ...text('It rains. It snows.'), notes: [{ at: 9, marker: '12' }] },
      { kind: 'listItem', marker: '•', ordered: false, level: 0, ...text('Sea') },
      { kind: 'listItem', marker: '2.', ordered: true, level: 1, ...text('Lake') },
      {
        kind: 'table',
        box: [0, 0, 1, 1],
        colCount: 3,
        caption: text('Table 1'),
        // the cell in the middle is part of the first one
        rows: [[{ ...cell('Use\nof it', 0), colSpan: 2 }, cell('2024', 2)]],
      },
      { kind: 'image', box: [0, 0, 1, 1], caption: text('Figure 1') },
      { kind: 'image', box: [0, 0, 1, 1] },
    ]
    expect(pageAsText({ blocks }).split('\n')).toEqual([
      'Water',
      'It rains.¹² It snows.',
      '• Sea',
      '  2. Lake',
      'Table 1',
      'Use of it\t\t2024',
      'Figure 1',
      '¹² A note.',
    ])
  })
})

describe('the text file', () => {
  it('has a table row to a line, its cells between tabs', async () => {
    expect(await asText(await buildTablePdf())).toBe(
      // the last cell reaches over two columns
      ['Before the table.', 'Name\tQty\tPrice', 'Total\twide merged cell\n'].join('\n'),
    )
  }, 60_000)

  it('reads a page on its head forwards, and divides the pages as the tool does', async () => {
    const doc = await PDFDocument.create()
    const font = await doc.embedFont(StandardFonts.Helvetica)
    for (const [words, turn] of [
      ['Go on and on', 180],
      ['The next page', 0],
    ] as const) {
      const page = doc.addPage([400, 500])
      page.setRotation(degrees(turn))
      let x = 40
      for (const letter of words) {
        if (letter !== ' ') page.drawText(letter, { x, y: 300, size: 12, font })
        x += font.widthOfTextAtSize(letter, 12)
      }
    }
    const bytes = await doc.save()
    expect(await asText(bytes)).toBe('Go on and on\n\nThe next page\n')
    expect(await asText(bytes, '2')).toBe('The next page\n')
  }, 60_000)

  it('has the changes that are not saved: text put in, a text box, a page taken out', async () => {
    const { edit } = await openStudy(await textPdf(['First page', 'Second page', 'Third page']))
    const { services } = edit
    const input: TextInsertInput = {
      pageIndex: 0,
      origin: [40, 200],
      text: 'Inserted words',
      fontSize: 14,
      color: [0, 0, 0],
      font: 'arial',
    }
    const box = {
      kind: 'freetext',
      pageIndex: 2,
      rect: [40, 200, 240, 240],
      text: 'Boxed words',
      fontSize: 14,
      color: [0, 0, 0],
      bold: false,
      font: 'arial',
    } as DrawingInput
    const { failures } = services.dispatch([
      { op: 'addTextInsert', id: services.newId(), input },
      { op: 'addDrawing', drawing: box },
      { op: 'deletePage', pageIndex: 1 },
    ])
    expect(failures).toEqual([])
    const now = await edit.editedBytes()
    const made = await asText(now!.bytes)
    const tool = await byTool(now!.bytes)
    for (const words of [
      'First page',
      'Second page',
      'Third page',
      'Inserted words',
      'Boxed words',
    ])
      expect(made.includes(words), words).toBe(tool.includes(words))
    expect(made).toContain('Inserted words')
    expect(made).not.toContain('Second page')
  }, 60_000)
})
