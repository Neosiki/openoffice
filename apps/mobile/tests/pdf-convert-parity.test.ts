/**
 * Word and Excel files made on the phone hold what the PC converter makes on
 * a machine without fonts. The PC run is a plain Node process
 * (pdf-convert/pc-reference.mts); this one goes through the tools engine with
 * the build's browser stand-ins for node:zlib, node:fs and process. Pictures
 * are compared by their pixels: the two deflate implementations may pack the
 * same rows differently.
 */
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { inflateSync } from 'node:zlib'
import JSZip from 'jszip'
import { PDFDocument, StandardFonts, type PDFFont } from 'pdf-lib'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { isFamilyInstalled } from '../../../packages/font-metrics/src/index'
import * as samples from '../../../packages/pdf2docx/tests/helpers/fixtures'
import { lostPagePdf } from '../../../packages/pdf2docx/tests/helpers/lost-page'
import { decodePngRgba } from '../../../packages/pdf2docx/tests/helpers/png-decode'
import { buildPdf, para, wordLines } from '../../../packages/pdf-structure/tests/helpers/fixtures'
import { deflateSync } from '../src/renderer/editors/pdf/engine/node-shims/zlib'
import { NOT_ON_MOBILE } from '../src/renderer/editors/pdf/engine/node-shims/unsupported'
import { loadFace, pdfLibFontkit } from '../src/renderer/editors/sheets/pdf/fonts'
import { createEngineCore, initPdfium } from '../src/renderer/tools/engine/core'
import type { ConvertOutcome } from '../src/renderer/tools/engine/types'
import { installFixedClock } from './pdf-engine/deterministic'

// counts the calls, to know that the converter got the stand-in and not Node's own; the PNG
// reader of pdf2docx's tests is under the stand-ins too and has to unpack
vi.mock('../src/renderer/editors/pdf/engine/node-shims/zlib', async (original) => {
  const real = await original<typeof import('../src/renderer/editors/pdf/engine/node-shims/zlib')>()
  return { ...real, deflateSync: vi.fn(real.deflateSync), inflateSync }
})

const REPO_ROOT = resolve(__dirname, '../../..')
const load = createRequire(import.meta.url)
const runDir = mkdtempSync(join(tmpdir(), 'ieum-pdf-convert-'))

type Made = Extract<ConvertOutcome, { ok: true }>
interface PcResult {
  word: { pages: number; warnings: string[]; pageResults: { page: number; status: string }[] }
  excel: PcResult['word']
}
let pc: { fonts: string[]; results: Record<string, PcResult> }
const phone = new Map<string, { docx: Made; xlsx: Made | null }>()
let packed = 0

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

/** Korean and Latin text in an embedded font: headings, a wrapped paragraph, a list */
async function koreanPdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const font = await koreanFont(doc)
  for (const title of ['물의 순환', '구름과 비']) {
    const page = doc.addPage([595, 842])
    page.drawText(title, { x: 60, y: 760, size: 22, font })
    const lines = [
      '지구 표면의 물은 한곳에 머물지 않는다. 바다와 강에서 하늘로 올라가',
      '구름이 되어 움직이고, 다시 비(rain)와 눈(snow)이 되어 내려온다. 이',
      '움직임을 물의 순환이라고 한다. 약 3.1%는 호수에서 나온다.',
    ]
    lines.forEach((text, i) => page.drawText(text, { x: 60, y: 720 - i * 20, size: 12, font }))
    ;['1. 증발', '2. 응결', '3. 강수'].forEach((text, i) =>
      page.drawText(text, { x: 60, y: 620 - i * 20, size: 12, font }),
    )
  }
  return doc.save()
}

/** A page from left to right and one written from top to bottom */
async function downPdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const font = await koreanFont(doc)
  const words = ['물은바다에서하늘로올라간다', '구름은비가되어땅으로내린다']
  const across = doc.addPage([400, 400])
  words.forEach((text, i) => across.drawText(text, { x: 40, y: 340 - i * 20, size: 12, font }))
  const down = doc.addPage([400, 400])
  words.forEach((text, c) =>
    [...text].forEach((letter, k) =>
      down.drawText(letter, { x: 300 - c * 24, y: 340 - k * 14, size: 12, font }),
    ),
  )
  return doc.save()
}

/** What only a Word file is told of: a list with drawn bullets, and a raised number */
async function marksPdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const page = doc.addPage([595, 842])
  page.drawText('The river is long.', { x: 60, y: 760, size: 12, font })
  const end = 60 + font.widthOfTextAtSize('The river is long.', 12)
  page.drawText('1)', { x: end, y: 765, size: 7.5, font })
  ;['Rain sinks into the ground.', 'Some of it stays there.', 'The rest runs on.'].forEach(
    (text, i) => {
      page.drawCircle({ x: 84, y: 703.5 - i * 18, size: 2 })
      page.drawText(text, { x: 94, y: 700 - i * 18, size: 12, font })
    },
  )
  return doc.save()
}

const SAMPLES: Record<string, () => Promise<Uint8Array>> = {
  latin: samples.buildLatinPdf,
  styled: samples.buildStyledPdf,
  list: samples.buildListPdf,
  table: samples.buildTablePdf,
  streamTable: samples.buildStreamTablePdf,
  columns: samples.buildTwoColumnPdf,
  image: samples.buildImagePdf,
  jpeg: samples.buildJpegPdf,
  vector: samples.buildVectorArtPdf,
  gradient: samples.buildGradientCardPdf,
  scan: samples.buildScannedPdf,
  slide: samples.buildSlideDecorPdf,
  korean: koreanPdf,
  marks: marksPdf,
  down: downPdf,
  // page 2 is counted and not in the file; links lead to it and past it
  lost: () =>
    lostPagePdf({
      pages: ['The first page', 'The second page', 'The third page'],
      lost: [2],
      links: [
        { from: 1, to: 2, text: 'to the second' },
        { from: 1, to: 3, text: 'to the third' },
      ],
    }),
  // running heads, and Latin lines the PC would measure if it had the font
  pages: () =>
    buildPdf(
      [1, 2, 3].map((n) => [
        { kind: 'text', text: 'Water and Weather', x: 72, y: 760, size: 9 },
        ...para(wordLines(20 * n, 10), 72, 700),
        { kind: 'text', text: 'Helvetica text that a phone cannot measure.', x: 72, y: 500 },
      ]),
    ),
}

/** samples that are pictures alone */
const WITHOUT_TEXT = ['jpeg', 'scan']

let restoreClock = () => {}

beforeAll(async () => {
  restoreClock = installFixedClock()
  mkdirSync(runDir, { recursive: true })
  const files = new Map<string, Uint8Array>()
  for (const [name, build] of Object.entries(SAMPLES)) {
    const bytes = await build()
    files.set(name, bytes)
    writeFileSync(join(runDir, `${name}.pdf`), bytes)
  }
  const child = spawnSync(
    process.execPath,
    ['--import', 'tsx', join(__dirname, 'pdf-convert/pc-reference.mts'), runDir],
    { cwd: REPO_ROOT, encoding: 'utf8', timeout: 240_000 },
  )
  if (child.status !== 0) {
    throw new Error(`PC reference run failed (${child.status}):\n${child.stderr}\n${child.stdout}`)
  }
  pc = JSON.parse(readFileSync(join(runDir, 'results.json'), 'utf8')) as typeof pc

  const { init } = await import('@embedpdf/pdfium')
  const wasmBinary = new Uint8Array(readFileSync(load.resolve('@embedpdf/pdfium/pdfium.wasm')))
  const pdfium = await initPdfium(init as (o: object) => Promise<unknown>, { wasmBinary })
  const unused = async () => {
    throw new Error('not used here')
  }
  const core = createEngineCore({
    loadPdfium: async () => pdfium,
    loadQpdf: unused,
    fieldTextFont: unused,
    pictures: { decodable: unused, toJpeg: unused, recode: unused },
    randomBytes: (n) => new Uint8Array(n),
  })
  for (const [name, bytes] of files) {
    const [docx, xlsx] = [
      await core.convert(bytes, `${name}.pdf`, { format: 'docx', scanAsPictures: true }),
      await core.convert(bytes, `${name}.pdf`, { format: 'xlsx' }),
    ]
    if (!docx.ok) throw new Error(`${name}: ${docx.reason}`)
    phone.set(name, { docx, xlsx: xlsx.ok ? xlsx : null })
  }
  packed = vi.mocked(deflateSync).mock.calls.length
}, 300_000)

afterAll(() => {
  restoreClock()
  rmSync(runDir, { recursive: true, force: true })
})

/** the parts of an Office file; a PNG as its size and pixels */
async function partsOf(bytes: Uint8Array): Promise<Record<string, unknown>> {
  const zip = await JSZip.loadAsync(bytes)
  const parts: Record<string, unknown> = {}
  for (const [name, entry] of Object.entries(zip.files)) {
    if (entry.dir) continue
    const data = await entry.async('uint8array')
    if (name.endsWith('.png')) {
      const { width, height, rgba } = decodePngRgba(data)
      parts[name] = { width, height, pixels: Buffer.from(rgba).toString('base64') }
    } else if (/\.(xml|rels)$/.test(name)) parts[name] = new TextDecoder().decode(data)
    else parts[name] = Buffer.from(data).toString('base64')
  }
  return parts
}

const made = (name: string, kind: 'docx' | 'xlsx') =>
  new Uint8Array(readFileSync(join(runDir, `${name}.pdf.${kind}`)))

describe('a file made on the phone', () => {
  it.each(Object.keys(SAMPLES))('holds what the PC makes without fonts: %s', async (name) => {
    const { docx, xlsx } = phone.get(name)!
    const want = pc.results[`${name}.pdf`]!
    const docxParts = await partsOf(docx.files[0]!.bytes)
    expect(Object.keys(docxParts)).toContain('word/document.xml')
    expect(docxParts).toEqual(await partsOf(made(name, 'docx')))
    expect(docx.pages.map(({ page, status }) => ({ page, status }))).toEqual(
      want.word.pageResults.map(({ page, status }) => ({ page, status })),
    )
    expect(docx.warnings).toEqual(want.word.warnings)
    if (WITHOUT_TEXT.includes(name)) {
      // nothing to put in cells: the PC writes a note or an empty sheet, the phone says so instead
      expect(xlsx).toBeNull()
      return
    }
    expect(await partsOf(xlsx!.files[0]!.bytes)).toEqual(await partsOf(made(name, 'xlsx')))
    expect(xlsx!.warnings).toEqual(want.excel.warnings)
  })

  it('is the same file byte for byte when it holds no picture', () => {
    for (const name of ['latin', 'list', 'table', 'columns', 'korean', 'pages']) {
      const { docx, xlsx } = phone.get(name)!
      expect(Buffer.from(docx.files[0]!.bytes).equals(made(name, 'docx')), name).toBe(true)
      expect(Buffer.from(xlsx!.files[0]!.bytes).equals(made(name, 'xlsx')), name).toBe(true)
    }
  })

  it('has the lists and raised numbers that a Word file is told of', async () => {
    const parts = await partsOf(phone.get('marks')!.docx.files[0]!.bytes)
    const xml = parts['word/document.xml'] as string
    expect(xml.match(/<w:numPr>/g)).toHaveLength(3)
    expect(xml).toMatch(/<w:vertAlign w:val="superscript"\/>/)
  })

  it('was made with the stand-ins, and neither run saw a font', () => {
    expect(packed).toBeGreaterThan(5)
    expect(pc.fonts).toEqual([])
    for (const family of ['Arial', 'Malgun Gothic', 'DejaVu Sans', 'Liberation Sans']) {
      expect(isFamilyInstalled(family)).toBe(false)
    }
  })
})

describe('the stand-in for deflate', () => {
  it('packs what Node unpacks, at the one level it has', () => {
    const rows = Uint8Array.from({ length: 50_000 }, (_, i) => (i * i) >> 7)
    const out = deflateSync(rows, { level: 6 })
    expect(out.length).toBeLessThan(rows.length)
    expect(new Uint8Array(inflateSync(out))).toEqual(rows)
    expect(new Uint8Array(inflateSync(deflateSync(rows)))).toEqual(rows)
    expect(() => deflateSync(rows, { level: 9 })).toThrow(NOT_ON_MOBILE)
  })
})
