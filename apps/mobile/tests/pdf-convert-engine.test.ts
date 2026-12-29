// @vitest-environment node
/**
 * "Change to another format" in the tools engine: Word, Excel, pictures and
 * text from a page choice and a password, on real PDFium, with what became of
 * each page. The files are read back; tests/pdf-convert-parity.test.ts holds
 * the Word and Excel ones to the PC converter's.
 */
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import JSZip from 'jszip'
import { degrees, PDFDocument, PDFName, rgb } from 'pdf-lib'
import { beforeAll, describe, expect, it } from 'vitest'
import type { PdfiumModule } from '../../../packages/pdf2docx/src/extract'
import { decodePngRgba } from '../../../packages/pdf2docx/tests/helpers/png-decode'
import {
  buildScannedPdf,
  buildTablePdf,
  tinyPng,
} from '../../../packages/pdf2docx/tests/helpers/fixtures'
import { buildPdf, para, wordLines } from '../../../packages/pdf-structure/tests/helpers/fixtures'
import { extractPdfPages } from '@genoffice/pdf-ops'
import { missingFontJob } from '../../../packages/print-layout/tests/helpers/missing-font'
import { jpeg } from '../../shell/tests/helpers/pdf-tools-fixtures'
import { setEngineAssetLoader } from '../src/renderer/editors/pdf/engine/assets'
import { createPdfToolsEngine, type WorkerLike } from '../src/renderer/tools/engine/client'
import {
  createEngineCore,
  initPdfium,
  type CoreDeps,
  type EngineCore,
  type EnginePdfium,
} from '../src/renderer/tools/engine/core'
import { FlowDocument } from '../src/renderer/editors/pdf/flow/engine/document'
import { pageAsText } from '../src/renderer/tools/convert/text'
import { serveEngine, type HostScope } from '../src/renderer/tools/engine/host'
import type { PictureOps } from '../src/renderer/tools/engine/picture'
import type { FromWorker, ToWorker } from '../src/renderer/tools/engine/protocol'
import type { ConvertOptions, ConvertOutcome, ToolFile } from '../src/renderer/tools/engine/types'
import { bundledFontFile } from './pdf-engine/bundled-fonts'

const load = createRequire(import.meta.url)
let pdfium: EnginePdfium
beforeAll(async () => {
  const { init } = await import('@embedpdf/pdfium')
  const wasmBinary = new Uint8Array(readFileSync(load.resolve('@embedpdf/pdfium/pdfium.wasm')))
  pdfium = await initPdfium(init as (o: object) => Promise<unknown>, { wasmBinary })
}, 60_000)

/** what the picture code was given to make a JPEG of */
let given: { width: number; height: number; samples: Uint8Array; quality: number }[] = []
const pictures: PictureOps = {
  decodable: async () => false,
  toJpeg: async () => null,
  recode: async (source, target) => {
    if (source.kind !== 'raw') return null
    const { width, height, samples } = source
    given.push({ width, height, samples, quality: target.quality })
    return { jpeg: jpeg(width, height), width, height }
  },
}

const core = (over: Partial<CoreDeps> = {}): EngineCore =>
  createEngineCore({
    loadPdfium: async () => pdfium,
    loadQpdf: async () => {
      throw new Error('qpdf is not used here')
    },
    fieldTextFont: async () => {
      throw new Error('no font is used here')
    },
    pictures,
    randomBytes: (n) => new Uint8Array(n),
    ...over,
  })

async function convert(bytes: Uint8Array, options: ConvertOptions, name = 'book.pdf') {
  const made = await core().convert(bytes, name, options)
  if (!made.ok) throw new Error(made.reason)
  return made
}

const reasonOf = (made: ConvertOutcome): string => (made.ok ? 'ok' : made.reason)

async function xmlOf(file: { bytes: Uint8Array }, part: string): Promise<string> {
  const zip = await JSZip.loadAsync(file.bytes)
  return zip.file(part)!.async('string')
}
const wordsOf = (xml: string): string =>
  [...xml.matchAll(/<(?:w:)?t(?: [^>]*)?>([^<]*)<\/(?:w:)?t>/g)].map((m) => m[1]).join(' ')

const word = (text: string, y = 700) => ({ kind: 'text' as const, text, x: 72, y, size: 12 })

/** three pages of text, one paragraph each, with a word of their own */
const threePages = () =>
  buildPdf(
    ['apricot', 'blueberry', 'cherry'].map((fruit, i) => [
      word(`The word of this page is ${fruit}.`),
      ...para(wordLines(20 * i, 8), 72, 660),
    ]),
  )

/** a scan, a page of text, a page with nothing on it */
async function scanTextBlank(): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const [scan] = await doc.copyPages(await PDFDocument.load(await buildScannedPdf()), [0])
  doc.addPage(scan!)
  doc.addPage([612, 792]).drawText('Words to carry over, enough of them to be a line.', {
    x: 72,
    y: 700,
    size: 12,
  })
  doc.addPage([612, 792])
  return doc.save()
}

const FIXTURES = resolve(__dirname, '../../pdf/tests/fixtures')

describe('Word', () => {
  it('carries the text of every page over, and says so page by page', async () => {
    const made = await convert(await threePages(), { format: 'docx' })
    expect(made.files.map((f) => [f.name, f.mime])).toEqual([
      ['book.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
    ])
    const words = wordsOf(await xmlOf(made.files[0]!, 'word/document.xml'))
    for (const fruit of ['apricot', 'blueberry', 'cherry']) expect(words).toContain(fruit)
    expect(made).toMatchObject({
      pageCount: 3,
      scannedDocument: false,
      pages: [1, 2, 3].map((page) => ({ page, status: 'ok' })),
    })
  }, 60_000)

  it('takes only the pages asked for, as if the PDF had no others', async () => {
    const bytes = await threePages()
    const made = await convert(bytes, { format: 'docx', pages: '3, 2' })
    expect(made.pages.map((p) => p.page)).toEqual([2, 3])
    expect(made.pageCount).toBe(3)
    // what the PC does: cut the pages out first, then convert
    const cut = await convert(await extractPdfPages(bytes, [1, 2]), { format: 'docx' })
    const xml = await xmlOf(made.files[0]!, 'word/document.xml')
    expect(xml).toBe(await xmlOf(cut.files[0]!, 'word/document.xml'))
    expect(wordsOf(xml)).not.toContain('apricot')
  }, 60_000)

  it('keeps a picture of a scan and says which page and how much of the document it is', async () => {
    const mixed = await convert(await scanTextBlank(), { format: 'docx' })
    expect(mixed.pages.map((p) => p.status)).toEqual(['scanned', 'ok', 'ok'])
    expect(mixed.scannedDocument).toBe(false)
    const zip = await JSZip.loadAsync(mixed.files[0]!.bytes)
    expect(Object.keys(zip.files).filter((n) => /^word\/media\/.*\.png$/.test(n))).toHaveLength(1)

    const scan = await convert(await buildScannedPdf(), { format: 'docx', scanAsPictures: true })
    expect(scan.scannedDocument).toBe(true)
    // the notes name the page of the PDF, not its place among those chosen
    const second = await PDFDocument.create()
    second.addPage([612, 792])
    const [page] = await second.copyPages(await PDFDocument.load(await buildScannedPdf()), [0])
    second.addPage(page!)
    const options = { format: 'docx', pages: '2', scanAsPictures: true } as const
    const chosen = await convert(await second.save(), options)
    expect(chosen.pages).toEqual([{ page: 2, status: 'scanned' }])
    expect(chosen.warnings).toEqual(['page 2: scanned page, exported as full-page image'])
  }, 60_000)

  it('refuses a document without any text before it reads it all, unless asked not to', async () => {
    const seen: number[] = []
    const made = await core().convert(
      await buildScannedPdf(),
      'scan.pdf',
      { format: 'docx' },
      (done) => seen.push(done),
    )
    expect(made).toEqual({ ok: false, reason: 'no-text' })
    expect(seen).toEqual([])
  }, 60_000)

  it('counts pages while it reads them, and never back', async () => {
    const seen: [number, number][] = []
    await core().convert(await threePages(), 'a.pdf', { format: 'docx' }, (done, total) =>
      seen.push([done, total]),
    )
    expect(seen.every(([, total]) => total === 3)).toBe(true)
    const done = seen.map(([d]) => d)
    expect(done).toEqual([...done].sort((a, b) => a - b))
    expect(done[0]).toBe(0)
    expect(done.at(-1)).toBe(3)
    // the first pass over the pages shows too
    expect(done.slice(0, 3)).toContain(1)
  }, 60_000)
})

describe('Excel', () => {
  it('puts tables into cells, numbers as numbers', async () => {
    const made = await convert(await buildTablePdf(), { format: 'xlsx' }, 'prices.PDF')
    expect(made.files[0]!.name).toBe('prices.xlsx')
    const sheet = await xmlOf(made.files[0]!, 'xl/worksheets/sheet1.xml')
    expect(sheet).toContain('<mergeCell ')
    const strings = await JSZip.loadAsync(made.files[0]!.bytes)
    const all = (
      await Promise.all(
        Object.keys(strings.files)
          .filter((n) => n.endsWith('.xml'))
          .map((n) => strings.file(n)!.async('string')),
      )
    ).join('')
    for (const text of ['Name', 'Price', 'wide merged cell']) expect(all).toContain(text)
  }, 60_000)

  it('refuses a document that is nothing but scans, and says which pages a mixed one lacks', async () => {
    const scan = await buildScannedPdf()
    expect(await core().convert(scan, 'scan.pdf', { format: 'xlsx' })).toEqual({
      ok: false,
      reason: 'no-text',
    })
    const mixed = await convert(await scanTextBlank(), { format: 'xlsx' })
    expect(mixed.pages.map((p) => p.status)).toEqual(['scanned', 'ok', 'ok'])
  }, 60_000)
})

describe('pictures', () => {
  /** a page of `size` with a red square in its lower left corner and a blue note drawn over it */
  async function marked(size: [number, number], turn = 0): Promise<Uint8Array> {
    const doc = await PDFDocument.create()
    const page = doc.addPage(size)
    page.setRotation(degrees(turn))
    page.drawRectangle({ x: 0, y: 0, width: 72, height: 72, color: rgb(1, 0, 0) })
    // handwriting is saved as an annotation with a picture of its own, like this one
    const look = doc.context.register(
      doc.context.stream('0 0 1 rg 0 0 36 36 re f', {
        Type: 'XObject',
        Subtype: 'Form',
        BBox: [0, 0, 36, 36],
      }),
    )
    const note = doc.context.register(
      doc.context.obj({
        Type: 'Annot',
        Subtype: 'Stamp',
        Rect: [144, 144, 180, 180],
        F: 4,
        AP: { N: look },
      }),
    )
    page.node.set(PDFName.of('Annots'), doc.context.obj([note]))
    return doc.save()
  }

  const pixel = (png: { width: number; rgba: Uint8Array }, x: number, y: number) => [
    ...png.rgba.subarray((y * png.width + x) * 4, (y * png.width + x) * 4 + 4),
  ]

  it('draws a page at the dots per inch asked for, with what is written on it', async () => {
    const made = await convert(await marked([216, 288]), { format: 'png', dpi: 100 }, 'one.pdf')
    expect(made.files.map((f) => [f.name, f.mime])).toEqual([['one.png', 'image/png']])
    const png = decodePngRgba(made.files[0]!.bytes)
    expect([png.width, png.height]).toEqual([300, 400])
    expect(pixel(png, 50, 350)).toEqual([255, 0, 0, 255])
    expect(pixel(png, 225, 175)).toEqual([0, 0, 255, 255])
    expect(pixel(png, 150, 20)).toEqual([255, 255, 255, 255])
    expect(made.pages).toEqual([{ page: 1, status: 'ok' }])
  }, 60_000)

  it('gives one file for each page, numbered as in the PDF', async () => {
    const bytes = await threePages()
    given = []
    const made = await convert(bytes, { format: 'jpg', pages: '1,3', quality: 65 })
    expect(made.files.map((f) => [f.name, f.mime])).toEqual([
      ['book-01.jpg', 'image/jpeg'],
      ['book-03.jpg', 'image/jpeg'],
    ])
    // US letter at the usual 200
    expect(given.map((g) => [g.width, g.height, g.quality])).toEqual([
      [1700, 2200, 65],
      [1700, 2200, 65],
    ])
    expect(given[0]!.samples.length).toBe(1700 * 2200 * 3)
    given = []
    await convert(bytes, { format: 'jpg', pages: '1' })
    expect(given[0]!.quality).toBe(80)
  }, 60_000)

  it('draws a page too large for a picture smaller, and says at what', async () => {
    given = []
    // a poster of 2 x 3 m
    const made = await convert(await marked([5669, 8504]), { format: 'jpg', dpi: 300 })
    const { width, height } = given[0]!
    expect(width * height).toBeLessThanOrEqual(4096 * 4096)
    expect(width * height).toBeGreaterThan(0.95 * 4096 * 4096)
    expect(made.pages[0]!.dpi).toBe(Math.floor((height * 72) / 8504))
  }, 60_000)

  it('draws Korean text in a font the PDF names but does not carry', async () => {
    const asked: string[] = []
    setEngineAssetLoader(async (asset) => {
      asked.push(asset)
      return bundledFontFile(asset)
    })
    try {
      const inkOf = (png: { rgba: Uint8Array }) =>
        png.rgba.reduce((n, v, i) => n + (i % 4 === 0 && v < 128 ? 1 : 0), 0)
      const c = core()
      const draw = async (name: string, text: string) => {
        const made = await c.convert(missingFontJob(name, text), 'a.pdf', { format: 'png' })
        if (!made.ok) throw new Error(made.reason)
        return decodePngRgba(made.files[0]!.bytes)
      }
      // a document that carries its fonts, or needs Latin ones only, loads none
      await c.convert(await threePages(), 'a.pdf', { format: 'png', pages: '1', dpi: 50 })
      expect(asked).toEqual([])
      const [serif, sans] = [await draw('Batang', 'c7d1b1db'), await draw('Gulim', 'c7d1b1db')]
      expect(inkOf(serif)).toBeGreaterThan(1000)
      expect(inkOf(sans)).toBeGreaterThan(1000)
      expect(Buffer.from(serif.rgba).equals(Buffer.from(sans.rgba))).toBe(false)
      // read from the app once
      expect(asked.sort()).toEqual(['font:sans', 'font:serif'])
    } finally {
      setEngineAssetLoader(null)
    }
  }, 60_000)

  it('leaves out a page that cannot be drawn and says so', async () => {
    const doc = await PDFDocument.create()
    for (let i = 0; i < 3; i++) doc.addPage([100, 100]).drawText('x', { x: 10, y: 10 })
    await doc.flush()
    doc.context.delete(doc.getPage(1).ref)
    const bytes = await doc.save()
    const made = await convert(bytes, { format: 'png' })
    expect(made.files.map((f) => f.name)).toEqual(['book-01.png', 'book-03.png'])
    expect(made.pages.map((p) => p.reason ?? p.status)).toEqual(['ok', 'page-missing', 'ok'])
    // nor is it a blank page to the text
    const text = await convert(bytes, { format: 'txt' })
    expect(text.pages).toEqual(made.pages)
  }, 60_000)

  it('fails when the web view makes no JPEG', async () => {
    const made = await core({ pictures: { ...pictures, recode: async () => null } }).convert(
      await marked([100, 100]),
      'a.pdf',
      { format: 'jpg' },
    )
    expect(made).toEqual({ ok: false, reason: 'failed' })
  }, 60_000)

  it('packs them into a ZIP as they are, and PDFs as before', async () => {
    const flat = new Uint8Array(4000)
    const made = await core().zip(
      [
        { name: 'a.png', mime: 'image/png', bytes: flat },
        { name: 'b.pdf', mime: 'application/pdf', bytes: flat },
      ],
      'both.zip',
    )
    // stored in full, the other packed away
    expect(made.bytes.length).toBeGreaterThan(4000)
    expect(made.bytes.length).toBeLessThan(5000)
    const zip = await JSZip.loadAsync(made.bytes)
    expect((await zip.file('a.png')!.async('uint8array')).length).toBe(4000)
    expect((await zip.file('b.pdf')!.async('uint8array')).length).toBe(4000)
  })
})

describe('text', () => {
  it('is what the text without the pages reads, or its chosen pages', async () => {
    const bytes = await threePages()
    const made = await convert(bytes, { format: 'txt' })
    expect(made.files.map((f) => [f.name, f.mime])).toEqual([['book.txt', 'text/plain']])
    const flow = FlowDocument.open(pdfium as unknown as PdfiumModule, bytes, undefined)
    const pages = [0, 1, 2].map((i) => pageAsText(flow.page(i)))
    flow.close()
    expect(new TextDecoder().decode(made.files[0]!.bytes)).toBe(`${pages.join('\n\n')}\n`)
    // each paragraph on a line of its own, whatever the lines of the page
    expect(pages[0]!.split('\n')).toHaveLength(2)
    expect(pages[0]).toContain('The word of this page is apricot.')
    const second = new TextDecoder().decode(
      (await convert(bytes, { format: 'txt', pages: '2' })).files[0]!.bytes,
    )
    expect(second).toContain('blueberry')
    expect(second).not.toMatch(/apricot|cherry/)
  }, 60_000)

  it('tells a scan from a blank page, and refuses a document without any text', async () => {
    const made = await convert(await scanTextBlank(), { format: 'txt' })
    expect(made.pages).toEqual([
      { page: 1, status: 'scanned' },
      { page: 2, status: 'ok' },
      { page: 3, status: 'ok' },
    ])
    const none = await core().convert(await buildScannedPdf(), 'scan.pdf', { format: 'txt' })
    expect(none).toEqual({ ok: false, reason: 'no-text' })
  }, 60_000)
})

describe('what it needs to start', () => {
  const FORMATS = ['docx', 'xlsx', 'png', 'txt'] as const

  it('opens an encrypted file with its password only', async () => {
    const locked = new Uint8Array(readFileSync(resolve(FIXTURES, 'enc256.pdf')))
    for (const format of FORMATS) {
      expect(reasonOf(await core().convert(locked, 'a.pdf', { format }))).toBe('wrong-password')
      expect(reasonOf(await core().convert(locked, 'a.pdf', { format, password: 'no' }))).toBe(
        'wrong-password',
      )
      expect(
        reasonOf(await core().convert(locked, 'a.pdf', { format, password: 'user123' })),
        format,
      ).toBe('ok')
    }
  }, 60_000)

  it('takes a list of pages the file has', async () => {
    const bytes = await threePages()
    for (const pages of ['0', '4', '2-9', 'two', ',']) {
      expect(reasonOf(await core().convert(bytes, 'a.pdf', { format: 'txt', pages })), pages).toBe(
        'bad-pages',
      )
    }
    const all = await convert(bytes, { format: 'txt', pages: '  ' })
    expect(all.pages).toHaveLength(3)
  }, 60_000)

  it('fails on what is no PDF', async () => {
    const made = await core().convert(new Uint8Array([1, 2, 3]), 'a.pdf', { format: 'docx' })
    expect(made).toEqual({ ok: false, reason: 'failed' })
  }, 60_000)
})

// ── over the worker's messages ──

type Listener = (event: { data: unknown }) => void

/** A Worker stand-in with the host in this process; messages are cloned and their buffers handed over */
class FakeWorker implements WorkerLike {
  terminated = false
  readonly heard: ToWorker[] = []
  private screen: Listener[] = []
  private host: Listener[] = []

  constructor(over: Partial<CoreDeps>) {
    const scope: HostScope = {
      postMessage: (message: FromWorker, transfer) => {
        const copy = structuredClone(message, { transfer })
        setTimeout(() => {
          if (!this.terminated) for (const listener of this.screen) listener({ data: copy })
        })
      },
      addEventListener: (_type, listener) => void this.host.push(listener as Listener),
    }
    serveEngine(scope, () => core(over), pictures)
  }

  postMessage(message: ToWorker, transfer: Transferable[]): void {
    const copy = structuredClone(message, { transfer })
    setTimeout(() => {
      if (this.terminated) return
      this.heard.push(copy)
      for (const listener of this.host) listener({ data: copy })
    })
  }

  addEventListener(type: string, listener: (event: never) => void): void {
    if (type === 'message') this.screen.push(listener as Listener)
  }

  terminate(): void {
    this.terminated = true
  }
}

function engineWith(over: Partial<CoreDeps> = {}) {
  const workers: FakeWorker[] = []
  const engine = createPdfToolsEngine({
    createWorker: () => {
      const worker = new FakeWorker(over)
      workers.push(worker)
      return worker
    },
  })
  return { engine, workers }
}

const picked = (bytes: Uint8Array): ToolFile => ({
  name: 'book.pdf',
  mime: 'application/pdf',
  readBytes: async () => bytes.slice(),
})

describe('PdfToolsEngine.convert', () => {
  it('converts in the worker with progress, and gives the files over', async () => {
    const { engine, workers } = engineWith()
    const seen: number[] = []
    const made = await engine.convert(picked(await threePages()), { format: 'png' }, (done) =>
      seen.push(done),
    )
    if (!made.ok) throw new Error(made.reason)
    expect(made.files.map((f) => f.name)).toEqual(['book-01.png', 'book-02.png', 'book-03.png'])
    expect(decodePngRgba(made.files[2]!.bytes).width).toBe(1700)
    expect(seen).toEqual([1, 2, 3])
    // the zip job of split parts takes them
    const zip = await engine.zip(made.files, 'book-images.zip')
    expect(zip.name).toBe('book-images.zip')
    expect(Object.keys((await JSZip.loadAsync(zip.bytes)).files)).toHaveLength(3)
    expect(workers).toHaveLength(1)
    engine.dispose()
  }, 60_000)

  it('ends on stop, and the next conversion starts a worker of its own', async () => {
    const { engine, workers } = engineWith()
    const file = picked(await threePages())
    let stopped = false
    const first = engine.convert(file, { format: 'png' }, () => {
      if (!stopped) engine.stop()
      stopped = true
    })
    expect(await first).toEqual({ ok: false, reason: 'stopped' })
    expect(workers[0]!.terminated).toBe(true)
    expect((await engine.convert(file, { format: 'txt' })).ok).toBe(true)
    expect(workers).toHaveLength(2)
    engine.dispose()
    expect(await engine.convert(file, { format: 'txt' })).toEqual({ ok: false, reason: 'stopped' })
  }, 60_000)

  it('says when memory ran out, and does not use that worker again', async () => {
    const { engine, workers } = engineWith({
      loadPdfium: async () => {
        throw new RangeError('Array buffer allocation failed')
      },
    })
    const file = picked(await threePages())
    expect(await engine.convert(file, { format: 'docx' })).toEqual({
      ok: false,
      reason: 'too-large',
    })
    expect(workers[0]!.terminated).toBe(true)
    engine.dispose()
  }, 60_000)

  it('reads a file that cannot be read as a failure', async () => {
    const { engine } = engineWith()
    const gone: ToolFile = {
      ...picked(tinyPng()),
      readBytes: () => Promise.reject(new Error('gone')),
    }
    expect(await engine.convert(gone, { format: 'txt' })).toEqual({ ok: false, reason: 'failed' })
    engine.dispose()
  })
})
