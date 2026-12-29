/**
 * Scan PDFs built with their pictures on disk (`pdfStager`) against the same PDF built whole
 * in memory: every byte has to match, for every kind of picture a scan can hold.
 */
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { bytesToBase64 } from '@genoffice/mobile-bridge/pdf-tools'
import { base64ToBytes, renderScanDraftPage } from '@genoffice/mobile-bridge/scan'
import { MobileCommandError, createMobileClient } from '@genoffice/mobile-bridge/transport'
import type { HomeHost } from '../src/renderer/home/homeHost'
import type { NormalizedOcrLine } from '../../pdf/src/shared/ocr-bake'
import { setEngineAssetLoader, type EngineAsset } from '../src/renderer/editors/pdf/engine/assets'
import { setSharedPdfEngine } from '../src/renderer/editors/pdf/engine/client'
import { BUNDLED_FONTS } from '../src/renderer/editors/pdf/engine/fontTable'
import { createInThreadPdfEngine } from '../src/renderer/editors/pdf/engine/inThread'
import {
  ScanPdfSpliceError,
  jpegHeaderLength,
  makeScanPdfStandIn,
  newScanPdfMarkerPrefix,
  planScanPdfSplice,
  type ScanPdfPlan,
} from '../src/renderer/tools/engine/scanPdfSplice'
import {
  SCAN_PDF_PAPERS,
  buildScanOutput,
  type ScanBuildOptions,
  type ScanPdfStager,
  type ScanReviewPage,
} from '../src/renderer/tools/scan/scanEngine'
import { createDraftPdfStager } from '../src/renderer/tools/scan/scanPdfStager'

const MOBILE_ROOT = resolve(__dirname, '..')
const FONT_DIR = resolve(MOBILE_ROOT, 'src/renderer/assets/fonts')
const mobileRequire = createRequire(join(MOBILE_ROOT, 'package.json'))

function assetPath(asset: EngineAsset): string {
  if (asset === 'pdfium.wasm') return mobileRequire.resolve('@embedpdf/pdfium/pdfium.wasm')
  if (asset === 'hb-subset.wasm') return mobileRequire.resolve('harfbuzzjs/hb-subset.wasm')
  return join(FONT_DIR, BUNDLED_FONTS.find((f) => f.asset === asset)!.woff2)
}

/** Its own buffer: pdf-lib reads a JPEG from the start of the buffer under it. */
const file = (name: string) =>
  Uint8Array.from(readFileSync(join(__dirname, 'fixtures/scan-pdf', name)))

function withSegments(jpeg: Uint8Array, segments: readonly Uint8Array[]): Uint8Array {
  return Uint8Array.from([
    ...jpeg.subarray(0, 2),
    ...segments.flatMap((s) => [...s]),
    ...jpeg.subarray(2),
  ])
}

function segment(marker: number, body: Uint8Array): Uint8Array {
  const length = body.length + 2
  const out = new Uint8Array(body.length + 4)
  out.set([0xff, marker, length >> 8, length & 0xff])
  out.set(body, 4)
  return out
}

const latin = (text: string) => Uint8Array.from(text, (c) => c.charCodeAt(0))

const exifTurn = (jpeg: Uint8Array, orientation: number) =>
  withSegments(jpeg, [
    segment(
      0xe1,
      latin(
        `Exif\0\0II*\0\x08\0\0\0\x01\0\x12\x01\x03\0\x01\0\0\0${String.fromCharCode(orientation)}\0\0\0\0\0\0\0`,
      ),
    ),
  ])

/** A camera file with a thumbnail and a large color profile before the frame: 200 KB of header. */
function longHeader(jpeg: Uint8Array): Uint8Array {
  const filler = (length: number, seed: number) =>
    Uint8Array.from({ length }, (_, i) => (i * 37 + seed) & 0xff)
  const icc = [1, 2, 3].map((n) =>
    segment(0xe2, Uint8Array.from([...latin('ICC_PROFILE\0'), n, 3, ...filler(65_000, n)])),
  )
  // An embedded thumbnail is a whole JPEG inside APP1; its own frame header must not be used.
  return withSegments(jpeg, [
    segment(0xe1, Uint8Array.from([...latin('XMP\0'), ...file('wide.jpg')])),
    ...icc,
  ])
}

const PICTURES: Record<string, () => Uint8Array> = {
  'EXIF 1': () => exifTurn(file('rgb.jpg'), 1),
  'EXIF 3': () => exifTurn(file('rgb.jpg'), 3),
  'EXIF 6': () => exifTurn(file('wide.jpg'), 6),
  'EXIF 8': () => exifTurn(file('wide.jpg'), 8),
  gray: () => file('gray.jpg'),
  progressive: () => file('progressive.jpg'),
  CMYK: () => file('cmyk.jpg'),
  'long header': () => longHeader(file('rgb.jpg')),
  PNG: () => file('page.png'),
  'PNG with alpha': () => file('alpha.png'),
}

const pageOf = (id: string): ScanReviewPage => ({
  id,
  pageId: id,
  width: 120,
  height: 170,
  rotation: 0,
  thumbBase64: '',
})

const ocrOf = (index: number): NormalizedOcrLine[] => [
  {
    text: `문서 스캔 ${index + 1}쪽`,
    box: { x0: 0.1, y0: 0.8, x1: 0.6, y1: 0.86 },
    confidence: 0.9,
  },
  {
    text: `Invoice ${2026 + index}`,
    box: { x0: 0.1, y0: 0.7, x1: 0.5, y1: 0.75 },
    confidence: 0.9,
  },
]

/** The native side in memory: staged files by id, and the plan written part by part. */
function fakeDisk(read: (pageId: string) => Uint8Array) {
  const files = new Map<string, Uint8Array>()
  const plans: ScanPdfPlan[] = []
  const stager = {
    stagePage: vi.fn(async (page: ScanReviewPage, headBytes: number) => {
      const bytes = read(page.pageId)
      if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return null
      const pageId = `pdf-${files.size}.jpg`
      files.set(pageId, bytes)
      return { pageId, sizeBytes: bytes.length, head: bytes.slice(0, headBytes) }
    }),
    readHead: vi.fn(async (pageId: string, length: number) => files.get(pageId)!.slice(0, length)),
    assemble: vi.fn(async (plan: ScanPdfPlan) => {
      plans.push(plan)
      const out = Buffer.concat(
        plan.parts.map((part) => ('bytes' in part ? part.bytes : files.get(part.pageId)!)),
      )
      expect(out.length).toBe(plan.sizeBytes)
      files.set('out.pdf', new Uint8Array(out))
      return { pageId: 'out.pdf', sizeBytes: out.length, sessionId: 's' }
    }),
    giveUp: vi.fn(),
  } satisfies ScanPdfStager
  return { files, plans, stager }
}

const same = (a: Uint8Array, b: Uint8Array) => Buffer.compare(a, b) === 0

async function bothWays(
  pictures: Record<string, Uint8Array>,
  options: Partial<ScanBuildOptions> = {},
) {
  const ids = Object.keys(pictures)
  const readPageBytes = vi.fn(async (p: ScanReviewPage) => pictures[p.pageId]!.slice())
  const base: ScanBuildOptions = {
    baseName: 'scan',
    format: 'pdf',
    ocrEnabled: false,
    pages: ids.map(pageOf),
    readPageBytes,
    recognizePage: async (p) => ocrOf(ids.indexOf(p.pageId)),
    ...options,
  }
  const whole = await buildScanOutput(base)
  if (!whole.ok) throw new Error(whole.reason)
  readPageBytes.mockClear()
  const disk = fakeDisk((id) => pictures[id]!)
  const staged = await buildScanOutput({ ...base, pdfStager: disk.stager })
  if (!staged.ok) throw new Error(staged.reason)
  return {
    whole: whole.files[0]!.bytes,
    staged: staged.files[0]!,
    onDisk: disk.files.get('out.pdf'),
    disk,
    readPageBytes,
  }
}

/** Opens a PDF in PDFium and draws every page; how many pixels are not white. */
async function drawnPixels(bytes: Uint8Array): Promise<number[]> {
  const { init } = await import('@embedpdf/pdfium')
  const wrapped = (await init({
    wasmBinary: readFileSync(assetPath('pdfium.wasm')),
    thisProgram: 'ieum-scan-splice-test',
  } as never)) as unknown as { pdfium?: unknown }
  const m = (wrapped.pdfium ?? wrapped) as unknown as Record<string, (...a: number[]) => number> & {
    HEAPU8: Uint8Array
  }
  m._PDFiumExt_Init!()
  const ptr = m._malloc!(bytes.length)
  m.HEAPU8.set(bytes, ptr)
  const doc = m._FPDF_LoadMemDocument!(ptr, bytes.length, 0)
  expect(doc).toBeGreaterThan(0)
  const out: number[] = []
  for (let i = 0; i < m._FPDF_GetPageCount!(doc); i++) {
    const page = m._FPDF_LoadPage!(doc, i)
    const [w, h] = [150, 210]
    const bitmap = m._FPDFBitmap_Create!(w, h, 0)
    m._FPDFBitmap_FillRect!(bitmap, 0, 0, w, h, 0xffffffff)
    m._FPDF_RenderPageBitmap!(bitmap, page, 0, 0, w, h, 0, 0)
    const from = m._FPDFBitmap_GetBuffer!(bitmap)
    const pixels = m.HEAPU8.subarray(from, from + w * h * 4)
    let drawn = 0
    for (let p = 0; p < pixels.length; p += 4) if (pixels[p]! + pixels[p + 1]! < 480) drawn++
    out.push(drawn)
    m._FPDFBitmap_Destroy!(bitmap)
    m._FPDF_ClosePage!(page)
  }
  m._FPDF_CloseDocument!(doc)
  m._free!(ptr)
  return out
}

describe('scan PDF with its pictures on disk', () => {
  beforeAll(() => {
    // The PDF dates are written to the second.
    vi.useFakeTimers({ now: new Date('2026-12-25T00:00:00Z'), toFake: ['Date'] })
    setEngineAssetLoader(async (asset) => new Uint8Array(readFileSync(assetPath(asset))))
    setSharedPdfEngine(createInThreadPdfEngine())
  })
  afterAll(() => {
    vi.useRealTimers()
    setEngineAssetLoader(null)
    setSharedPdfEngine(null)
  })

  for (const [name, make] of Object.entries(PICTURES)) {
    it(`gives the same bytes for ${name}, without and with text`, async () => {
      for (const ocrEnabled of [false, true]) {
        const r = await bothWays({ a: make(), b: file('rgb.jpg') }, { ocrEnabled })
        expect(r.disk.stager.giveUp).not.toHaveBeenCalled()
        expect(r.staged.stagedPageId).toBe('out.pdf')
        expect(r.staged.bytes.length).toBe(0)
        expect(r.staged.sizeBytes).toBe(r.whole.length)
        expect(same(r.onDisk!, r.whole)).toBe(true)
        // Only a picture that is not a JPEG passes through memory.
        expect(r.readPageBytes).toHaveBeenCalledTimes(name.startsWith('PNG') ? 1 : 0)
      }
    })
  }

  it('gives the same bytes on every paper, and PDFium draws every page', async () => {
    const all = Object.fromEntries(Object.entries(PICTURES).map(([k, make]) => [k, make()]))
    expect(SCAN_PDF_PAPERS).toHaveLength(7)
    for (const paper of SCAN_PDF_PAPERS) {
      for (const ocrEnabled of [false, true]) {
        const r = await bothWays(all, { paper, ocrEnabled })
        expect(r.disk.stager.giveUp).not.toHaveBeenCalled()
        expect(same(r.onDisk!, r.whole), `${paper} ocr=${ocrEnabled}`).toBe(true)
        if (paper !== 'A4') continue
        const drawn = await drawnPixels(r.onDisk!)
        expect(drawn).toHaveLength(Object.keys(all).length)
        for (const pixels of drawn) expect(pixels).toBeGreaterThan(1000)
      }
    }
  })

  it('gives the same bytes at every quality through the real bridge calls', async () => {
    // Each quality is another picture, as the native renderer makes it.
    const byQuality = {
      original: { a: longHeader(file('rgb.jpg')), b: file('page.png') },
      balanced: { a: file('progressive.jpg'), b: file('wide.jpg') },
      compact: { a: file('gray.jpg'), b: file('rgb.jpg') },
    }
    const seen = new Set<string>()
    for (const quality of ['original', 'balanced', 'compact'] as const) {
      const disk = new Map<string, Uint8Array>()
      const calls: string[] = []
      const invoke = async (command: string, args: Record<string, unknown> = {}) => {
        calls.push(command)
        const picture = () => byQuality[args.quality as 'original'][args.pageId as 'a']
        switch (command) {
          case 'mobile_scan_draft_render_page':
            return { bytesBase64: bytesToBase64(picture()), cacheKey: 'k', diagnostics: {} }
          case 'mobile_scan_draft_stage_pdf_page': {
            const bytes = picture()
            if (bytes[0] !== 0xff) return { sizeBytes: bytes.length, headBase64: '' }
            const pageId = `pdf-${disk.size}.jpg`
            disk.set(pageId, bytes)
            const head = bytes.subarray(0, args.headBytes as number)
            const sizeBytes = bytes.length
            return { sessionId: 's1', pageId, sizeBytes, headBase64: bytesToBase64(head) }
          }
          case 'mobile_scan_read_page_head': {
            const head = disk.get(args.pageId as string)!.subarray(0, args.length as number)
            return { bytesBase64: bytesToBase64(head) }
          }
          case 'mobile_scan_assemble_pdf_output': {
            const parts = args.parts as { bytesBase64?: string; pageId?: string }[]
            const out = Buffer.concat(
              parts.map((p) => (p.pageId ? disk.get(p.pageId)! : base64ToBytes(p.bytesBase64!))),
            )
            expect(out.length).toBe(args.sizeBytes)
            disk.set('out.pdf', new Uint8Array(out))
            return { pageId: 'out.pdf', sizeBytes: out.length }
          }
          default:
            throw new Error(`unexpected ${command}`)
        }
      }
      const client = createMobileClient({ invoke, listen: async () => () => {} } as never)
      const host = { client } as unknown as HomeHost
      const base: ScanBuildOptions = {
        baseName: 'scan',
        format: 'pdf',
        quality,
        ocrEnabled: true,
        pages: [pageOf('a'), pageOf('b')],
        readPageBytes: async (p) =>
          (await renderScanDraftPage(client, 'd', p.pageId, quality)).bytes,
        recognizePage: async () => ocrOf(0),
      }
      const whole = await buildScanOutput(base)
      const stager = createDraftPdfStager(host, {}, 'd', quality)!
      const staged = await buildScanOutput({ ...base, pdfStager: stager })
      if (!whole.ok || !staged.ok) throw new Error('build failed')
      expect(stager.sessionId).toBe('s1')
      expect(staged.files[0]).toMatchObject({ stagedPageId: 'out.pdf', stagedSessionId: 's1' })
      expect(same(disk.get('out.pdf')!, whole.files[0]!.bytes), quality).toBe(true)
      expect(calls).not.toContain('mobile_scan_note_pdf_fallback')
      seen.add(Buffer.from(whole.files[0]!.bytes).toString('base64'))
    }
    expect(seen.size).toBe(3)
  })

  it('keeps the plan small: only headers and PDF structure pass through memory', async () => {
    const big = Uint8Array.from([...file('rgb.jpg'), ...new Uint8Array(500_000)])
    const r = await bothWays(
      Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`p${i}`, big])),
    )
    expect(same(r.onDisk!, r.whole)).toBe(true)
    const literal = r.disk.plans[0]!.parts.reduce(
      (n, p) => n + ('bytes' in p ? p.bytes.length : 0),
      0,
    )
    expect(r.whole.length).toBeGreaterThan(6_000_000)
    expect(literal).toBeLessThan(10_000)
  })

  it('reads a header longer than the first answer again, not the whole picture', async () => {
    const long = longHeader(file('rgb.jpg'))
    const r = await bothWays({ a: long })
    expect(r.disk.stager.readHead).toHaveBeenCalled()
    expect(same(r.onDisk!, r.whole)).toBe(true)
  })

  it('returns the finished PDF at once when no page is a JPEG', async () => {
    const r = await bothWays({ a: file('page.png') })
    expect(r.disk.stager.assemble).not.toHaveBeenCalled()
    expect(r.staged.stagedPageId).toBeUndefined()
    expect(same(r.staged.bytes, r.whole)).toBe(true)
  })

  it('falls back to building in memory and records why', async () => {
    const pictures = { a: file('rgb.jpg'), b: file('gray.jpg') }
    const disk = fakeDisk((id) => pictures[id as 'a'])
    disk.stager.assemble.mockRejectedValueOnce(
      new MobileCommandError({
        code: 'INVALID_ARGUMENT',
        messageKey: 'mobile.scan.outputMismatch',
        detail: 'x',
      } as never),
    )
    const base = {
      baseName: 'scan',
      format: 'pdf' as const,
      ocrEnabled: false,
      pages: [pageOf('a'), pageOf('b')],
      readPageBytes: async (p: ScanReviewPage) => pictures[p.pageId as 'a'].slice(),
      recognizePage: async () => [],
    }
    const out = await buildScanOutput({ ...base, pdfStager: disk.stager })
    const whole = await buildScanOutput(base)
    expect(disk.stager.giveUp).toHaveBeenCalledWith(
      'INVALID_ARGUMENT mobile.scan.outputMismatch',
      2,
    )
    if (!out.ok || !whole.ok) throw new Error('build failed')
    expect(out.files[0]!.stagedPageId).toBeUndefined()
    expect(same(out.files[0]!.bytes, whole.files[0]!.bytes)).toBe(true)
  })

  it('says the storage is full instead of building in memory', async () => {
    const disk = fakeDisk(() => file('rgb.jpg'))
    disk.stager.stagePage.mockRejectedValueOnce(
      new MobileCommandError({
        code: 'INTERNAL_ERROR',
        messageKey: 'mobile.scan.storageFull',
      } as never),
    )
    const readPageBytes = vi.fn(async () => file('rgb.jpg'))
    const out = await buildScanOutput({
      baseName: 'scan',
      format: 'pdf',
      ocrEnabled: false,
      pages: [pageOf('a')],
      readPageBytes,
      recognizePage: async () => [],
      pdfStager: disk.stager,
    })
    expect(out).toEqual({ ok: false, reason: 'storage-full' })
    expect(readPageBytes).not.toHaveBeenCalled()
  })

  it('stops at once when cancelled between pages or while the file is written', async () => {
    for (const during of ['stagePage', 'assemble'] as const) {
      const disk = fakeDisk(() => file('rgb.jpg'))
      const controller = new AbortController()
      const real = disk.stager[during].getMockImplementation()! as (...a: unknown[]) => unknown
      disk.stager[during].mockImplementation((async (...args: unknown[]) => {
        controller.abort()
        return real(...args)
      }) as never)
      const out = await buildScanOutput({
        baseName: 'scan',
        format: 'pdf',
        ocrEnabled: false,
        pages: [pageOf('a'), pageOf('b')],
        readPageBytes: async () => file('rgb.jpg'),
        recognizePage: async () => [],
        pdfStager: disk.stager,
        signal: controller.signal,
      })
      expect(out).toEqual({ ok: false, reason: 'cancelled' })
      expect(disk.stager.giveUp).not.toHaveBeenCalled()
      if (during === 'stagePage') expect(disk.stager.stagePage).toHaveBeenCalledTimes(1)
    }
  })
})

describe('jpegHeaderLength', () => {
  it('ends right after the frame header, and asks for more when that is cut', () => {
    const jpeg = file('rgb.jpg')
    const length = jpegHeaderLength(jpeg) as number
    expect(jpegHeaderLength(jpeg.slice(0, length))).toBe(length)
    for (let cut = 0; cut < length; cut++) expect(jpegHeaderLength(jpeg.slice(0, cut))).toBe('more')
  })

  it('refuses what the two header readers walk differently', () => {
    expect(jpegHeaderLength(file('page.png'))).toBeNull()
    const jpeg = file('rgb.jpg')
    // a fill byte before the first segment
    expect(jpegHeaderLength(Uint8Array.from([0xff, 0xd8, 0xff, ...jpeg.subarray(2)]))).toBeNull()
    // arithmetic-coding conditioning, which pdf-lib takes for a frame header
    expect(jpegHeaderLength(withSegments(jpeg, [segment(0xcc, new Uint8Array(4))]))).toBeNull()
  })
})

describe('planScanPdfSplice refuses to guess', () => {
  const header = file('rgb.jpg').slice(0, jpegHeaderLength(file('rgb.jpg')) as number)
  const prefix = newScanPdfMarkerPrefix()
  const standIn = makeScanPdfStandIn(prefix, 0, { pageId: 'a', sizeBytes: 5000, header })
  const text = (s: string) => new TextEncoder().encode(s)

  function pdf(
    edit: (parts: { dict: string; stream: Uint8Array; tail: string }) => void = () => {},
  ) {
    const parts = {
      dict: `<<\n/Type /XObject\n/Length ${standIn.bytes.length}\n>>`,
      stream: standIn.bytes,
      tail: '',
    }
    edit(parts)
    const first = Buffer.concat([
      text('%PDF-1.7\n'),
      text(`1 0 obj\n${parts.dict}\nstream\n`),
      parts.stream,
      text('\nendstream\nendobj\n\n'),
    ])
    const second = text('2 0 obj\n<<\n>>\nendobj\n\n')
    const at = (n: number) => String(n).padStart(10, '0')
    const xref =
      `xref\n0 3\n0000000000 65535 f \n${at(9)} 00000 n \n${at(first.length)} 00000 n \n\n` +
      `trailer\n<<\n/Size 3\n${parts.tail}>>\n\nstartxref\n${first.length + second.length}\n%%EOF`
    return new Uint8Array(Buffer.concat([first, second, text(xref)]))
  }

  it('moves the offsets after a picture and only those', () => {
    const plan = planScanPdfSplice(pdf(), [standIn])
    expect(plan.parts.map((p) => ('bytes' in p ? 'bytes' : p.pageId))).toEqual([
      'bytes',
      'a',
      'bytes',
    ])
    // the same file written with the whole picture in it
    const picture = new Uint8Array(5000).fill(0x41)
    const expected = pdf((p) => {
      p.dict = '<<\n/Type /XObject\n/Length 5000\n>>'
      p.stream = picture
    })
    const built = Buffer.concat(plan.parts.map((p) => ('bytes' in p ? p.bytes : picture)))
    expect(same(built, expected)).toBe(true)
    expect(plan.sizeBytes).toBe(expected.length)
  })

  it.each<[string, () => Uint8Array]>([
    ['a missing marker', () => pdf((p) => (p.stream = p.stream.map((b) => b ^ 1)))],
    ['a marker that comes twice', () => pdf((p) => (p.tail = `/X (${standIn.marker})\n`))],
    [
      'a rewritten header',
      () => pdf((p) => (p.stream = p.stream.map((b, i) => (i === 5 ? b ^ 1 : b)))),
    ],
    ['another length', () => pdf((p) => (p.dict = '<<\n/Length 7\n>>'))],
    ['a length kept in another object', () => pdf((p) => (p.dict = '<<\n/Length 2 0 R\n>>'))],
    ['a second cross-reference table', () => pdf((p) => (p.tail = '/Prev 9\n'))],
    ['a cut file', () => pdf().slice(0, -10)],
  ])('throws on %s', (_name, make) => {
    expect(() => planScanPdfSplice(make(), [standIn])).toThrow(ScanPdfSpliceError)
  })
})
