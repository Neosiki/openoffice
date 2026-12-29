// @vitest-environment node
/**
 * "Change to another format" with pages that cannot be carried over as they are: a page the file
 * has lost, and one written from top to bottom.
 */
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import JSZip from 'jszip'
import { degrees, PDFDocument, type PDFFont } from 'pdf-lib'
import { beforeAll, describe, expect, it } from 'vitest'
import { loadFace, pdfLibFontkit } from '../src/renderer/editors/sheets/pdf/fonts'
import { createEngineCore, initPdfium, type EnginePdfium } from '../src/renderer/tools/engine/core'
import { sheetNameOf } from '../src/renderer/tools/engine/sheetNames'
import type { ConvertOptions } from '../src/renderer/tools/engine/types'
import { buildScannedPdf, buildTablePdf } from '../../../packages/pdf2docx/tests/helpers/fixtures'
import { marksPdf, SIDEWAYS_ROWS, sidewaysTablePdf, statisticsPdf } from './helpers/koreanLabels'

const load = createRequire(import.meta.url)
let pdfium: EnginePdfium
beforeAll(async () => {
  const { init } = await import('@embedpdf/pdfium')
  const wasmBinary = new Uint8Array(readFileSync(load.resolve('@embedpdf/pdfium/pdfium.wasm')))
  pdfium = await initPdfium(init as (o: object) => Promise<unknown>, { wasmBinary })
}, 60_000)

const unused = async () => {
  throw new Error('not used here')
}
const convert = (bytes: Uint8Array, options: ConvertOptions) =>
  createEngineCore({
    loadPdfium: async () => pdfium,
    loadQpdf: unused,
    fieldTextFont: unused,
    pictures: { decodable: async () => false, toJpeg: async () => null, recode: async () => null },
    randomBytes: (n) => new Uint8Array(n),
  }).convert(bytes, 'book.pdf', options)
async function made(bytes: Uint8Array, options: ConvertOptions) {
  const outcome = await convert(bytes, options)
  if (!outcome.ok) throw new Error(outcome.reason)
  const zip = await JSZip.loadAsync(outcome.files[0]!.bytes)
  const parts = Object.keys(zip.files)
  const xml = await Promise.all(
    parts.filter((n) => n.endsWith('.xml')).map((n) => zip.file(n)!.async('string')),
  )
  return {
    pages: outcome.pages,
    xml: xml.join(''),
    text: xml.join('').replace(/<[^>]*>/g, ' '),
    // the places of pictures: two that look the same are one file
    sheets: [...xml.join('').matchAll(/<sheet name="([^"]*)"/g)].map((sheet) => sheet[1]),
    pictures: xml.join('').match(/<w:drawing>/g)?.length ?? 0,
  }
}

const WORDS = ['apricot', 'blueberry', 'cherry']
/** A page for each word; of those at `lost` (from 0) only the number is left. */
async function withoutPages(lost: readonly number[]): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  for (const word of WORDS) {
    doc
      .addPage([400, 300])
      .drawText(`The word of this page is ${word}.`, { x: 40, y: 200, size: 12 })
  }
  await doc.flush()
  for (const at of lost) doc.context.delete(doc.getPage(at).ref)
  return doc.save()
}

const COLUMNS = ['물은바다에서하늘로올라간다', '구름은비가되어땅으로내린다']
async function koreanFont(doc: PDFDocument): Promise<PDFFont> {
  doc.registerFontkit(pdfLibFontkit as unknown as Parameters<PDFDocument['registerFontkit']>[0])
  const file = resolve(
    __dirname,
    '../src/renderer/assets/fonts/GenOfficeSansKR-Regular-subset.woff2',
  )
  const face = loadFace(
    { id: 'korean', families: ['korean'], bold: false, url: '' },
    new Uint8Array(readFileSync(file)),
  )
  return doc.embedFont(face.bytes, { subset: true })
}

/** The same words from left to right, from top to bottom, and so on a page that is stored turned. */
async function writtenDown(): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const font = await koreanFont(doc)
  const across = doc.addPage([400, 400])
  COLUMNS.forEach((text, i) => across.drawText(text, { x: 40, y: 340 - i * 20, size: 12, font }))
  const down = doc.addPage([400, 400])
  const turned = doc.addPage([400, 400])
  turned.setRotation(degrees(90))
  COLUMNS.forEach((text, c) =>
    [...text].forEach((letter, k) => {
      const [x, y] = [300 - c * 24, 340 - k * 14]
      down.drawText(letter, { x, y, size: 12, font })
      // a quarter turn clockwise shows (400 - y, x) at (x, y)
      turned.drawText(letter, { x: 400 - y, y: x, size: 12, font, rotate: degrees(90) })
    }),
  )
  return doc.save()
}

describe('a page the file has lost', () => {
  it.each(['docx', 'xlsx'] as const)(
    'is left out of the %s file, which says so',
    async (format) => {
      const { pages, text } = await made(await withoutPages([1]), { format })
      expect(pages).toEqual([
        { page: 1, status: 'ok' },
        { page: 2, status: 'lost', reason: 'page-missing' },
        { page: 3, status: 'ok' },
      ])
      expect(WORDS.filter((word) => text.includes(word))).toEqual(['apricot', 'cherry'])
      expect(text.includes('Page 2: missing from the PDF file')).toBe(format === 'xlsx')
    },
    60_000,
  )

  it('has the number it has in the PDF, whichever pages are chosen', async () => {
    const { pages, text } = await made(await withoutPages([1]), { format: 'xlsx', pages: '2-3' })
    expect(pages).toEqual([
      { page: 2, status: 'lost', reason: 'page-missing' },
      { page: 3, status: 'ok' },
    ])
    expect(text).toContain('Page 2: missing from the PDF file')
  }, 60_000)

  it('is no matter when it is not asked for', async () => {
    const { pages } = await made(await withoutPages([1]), { format: 'docx', pages: '1, 3' })
    expect(pages.map((p) => p.status)).toEqual(['ok', 'ok'])
  }, 60_000)

  it('is a failure when there is no other, and not taken for a scan', async () => {
    const bytes = await withoutPages([0, 1])
    for (const format of ['docx', 'xlsx', 'txt', 'png'] as const) {
      expect(await convert(bytes, { format, pages: '1-2' })).toEqual({
        ok: false,
        reason: 'failed',
      })
    }
  }, 60_000)
})

describe('the sheets of an Excel file', () => {
  /** The one page of `bytes`, `times` over */
  async function repeated(bytes: Uint8Array, times: number): Promise<PDFDocument> {
    const doc = await PDFDocument.create()
    const from = await PDFDocument.load(bytes)
    for (const page of await doc.copyPages(from, Array<number>(times).fill(0))) doc.addPage(page)
    return doc
  }

  it('are named after the pages of the PDF, whichever are chosen or lost', async () => {
    const whole = await withoutPages([])
    expect((await made(whole, { format: 'xlsx' })).sheets).toEqual(['Page 1', 'Page 2', 'Page 3'])
    const chosen = await made(whole, { format: 'xlsx', pages: '2-3' })
    expect(chosen.sheets).toEqual(['Page 2', 'Page 3'])
    const lacking = await made(await withoutPages([1]), { format: 'xlsx' })
    expect(lacking.sheets).toEqual(['Page 1', 'Page 2', 'Page 3'])
  }, 60_000)

  it('say of a scan which page of the PDF it is', async () => {
    const doc = await PDFDocument.load(await withoutPages([]))
    const [scan] = await doc.copyPages(await PDFDocument.load(await buildScannedPdf()), [0])
    doc.addPage(scan!)
    const { sheets, text } = await made(await doc.save(), { format: 'xlsx', pages: '3-4' })
    expect(sheets).toEqual(['Page 3', 'Page 4'])
    expect(text).toContain('Page 4: scanned page')
  }, 60_000)

  it('do not call pages that stand apart a range when one table goes on over them', async () => {
    const doc = await repeated(await buildTablePdf(), 4)
    const bytes = await doc.save()
    expect((await made(bytes, { format: 'xlsx' })).sheets).toEqual(['Pages 1-4'])
    const chosen = await made(bytes, { format: 'xlsx', pages: '1, 3-4' })
    expect(chosen.sheets).toEqual(['Pages 1, 3-4'])
    // nothing but the name: the table is there once for each page
    expect(chosen.text.match(/wide merged cell/g)).toHaveLength(3)
    doc.context.delete(doc.getPage(2).ref)
    const lacking = await made(await doc.save(), { format: 'xlsx' })
    expect(lacking.sheets).toEqual(['Pages 1-2', 'Page 3', 'Page 4'])
  }, 60_000)

  it('have names that Excel takes', () => {
    expect(sheetNameOf([7, 8, 9])).toBe('Pages 7-9')
    expect(sheetNameOf([101, 103, 105, 107, 109, 111, 113])).toBe('Pages 101, 103, 105, 107, 109 …')
    expect(sheetNameOf([101, 103, 105, 107, 109, 111, 113]).length).toBeLessThanOrEqual(31)
  })
})

describe('labels written from top to bottom', () => {
  /** cells that hold a number, not its letters */
  const figuresIn = async (outcome: Awaited<ReturnType<typeof convert>>) => {
    if (!outcome.ok) throw new Error(outcome.reason)
    const zip = await JSZip.loadAsync(outcome.files[0]!.bytes)
    const sheet = await zip.file('xl/worksheets/sheet1.xml')!.async('string')
    return sheet.match(/<v>\d+<\/v>/g)?.length ?? 0
  }

  it.each([
    ['a table of figures by region', statisticsPdf, 80],
    ['a sheet of marks by subject', marksPdf, 160],
  ])(
    'leave the table a table: %s',
    async (_name, build, figures) => {
      const bytes = await build()
      const { pages, xml } = await made(bytes, { format: 'docx' })
      expect(pages).toEqual([{ page: 1, status: 'ok' }])
      expect(xml).toContain('<w:tbl>')
      expect(xml).not.toContain('<w:drawing>')
      expect(await figuresIn(await convert(bytes, { format: 'xlsx' }))).toBe(figures)
    },
    60_000,
  )

  it('are not what a wide table stored on its side has: Excel has its cells', async () => {
    const { pages, text } = await made(await sidewaysTablePdf(), { format: 'xlsx' })
    expect(pages).toEqual([{ page: 1, status: 'ok' }])
    for (const words of SIDEWAYS_ROWS.flat()) expect(text).toContain(words)
  }, 60_000)
})

describe('a page written from top to bottom', () => {
  it('is a picture in a Word file, which says so; the others stay text', async () => {
    const { pages, text, pictures } = await made(await writtenDown(), { format: 'docx' })
    expect(pages).toEqual([
      { page: 1, status: 'ok' },
      { page: 2, status: 'degraded', reason: 'vertical-text' },
      { page: 3, status: 'degraded', reason: 'vertical-text' },
    ])
    expect(pictures).toBe(2)
    // once, from the first page, and not a letter of the other two
    expect(text.replace(/\s/g, '').split(COLUMNS[0]!)).toHaveLength(2)
    expect(text.match(/[가-힣]/g)).toHaveLength(COLUMNS.join('').length)
  }, 60_000)

  it('is a line on its sheet in an Excel file, and not a letter to a cell', async () => {
    const { pages, text, sheets } = await made(await writtenDown(), { format: 'xlsx' })
    expect(pages).toEqual([
      { page: 1, status: 'ok' },
      { page: 2, status: 'degraded', reason: 'vertical-text' },
      { page: 3, status: 'degraded', reason: 'vertical-text' },
    ])
    expect(sheets).toEqual(['Page 1', 'Page 2', 'Page 3'])
    expect(text).toContain('Page 3: degraded page (vertical-text)')
    expect(text.match(/[가-힣]/g)).toHaveLength(COLUMNS.join('').length)
  }, 60_000)

  it('is not a wide page that is stored on its side: Excel has its words', async () => {
    const doc = await PDFDocument.create()
    const font = await koreanFont(doc)
    const page = doc.addPage([400, 400])
    COLUMNS.forEach((text, i) =>
      page.drawText(text, { x: 100 + i * 24, y: 60, size: 12, font, rotate: degrees(90) }),
    )
    const { pages, text } = await made(await doc.save(), { format: 'xlsx' })
    expect(pages).toEqual([{ page: 1, status: 'ok' }])
    for (const words of COLUMNS) expect(text).toContain(words)
  }, 60_000)

  it('is a failure for Excel when there is no other, and not taken for a scan', async () => {
    const bytes = await writtenDown()
    const failed = { ok: false, reason: 'failed' }
    expect(await convert(bytes, { format: 'xlsx', pages: '2-3' })).toEqual(failed)
    // the only other page is lost
    const doc = await PDFDocument.load(bytes)
    doc.context.delete(doc.getPage(0).ref)
    expect(await convert(await doc.save(), { format: 'xlsx' })).toEqual(failed)
  }, 60_000)
})
