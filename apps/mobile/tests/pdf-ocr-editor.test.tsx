// Scanned pages in the PDF editor, on the screen and in the file (decision 0275): the line over
// the pages, find, copy and the AI over what was read, and what a save writes — through the real
// engine, with a recognizer and page pictures of the test's own (jsdom has neither).
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFRawStream,
  PDFString,
  StandardFonts,
  decodePDFRawStream,
} from 'pdf-lib'
import type { ActiveDocState } from '@genoffice/mobile-bridge/session-state'
import type { MobileClient, MobileDocSession } from '@genoffice/mobile-bridge/transport'
import { encryptDocument } from '../../pdf/src/main/pdf-crypt'
import type { SavePdfRequest } from '../../pdf/src/shared/ipc'
import type { EditorHost } from '../src/renderer/editors/editorKind'
import {
  startPdfEditDocument,
  type Op,
  type PdfEditDocument,
} from '../src/renderer/editors/pdf/edit'
import { createMobilePdfAiDeps } from '../src/renderer/editors/pdf/ai/deps'
import { setEngineAssetLoader } from '../src/renderer/editors/pdf/engine/assets'
import type { BundledFontAsset } from '../src/renderer/editors/pdf/engine/fontTable'
import { setSharedPdfEngine, type PdfEngine } from '../src/renderer/editors/pdf/engine'
import { createInThreadPdfEngine } from '../src/renderer/editors/pdf/engine/inThread'
import type { OcrDevice } from '../src/renderer/editors/pdf/ocr'
import { ocrPagesOf } from '../src/renderer/editors/pdf/ocr'
import type { PdfOpenedDocument } from '../src/renderer/editors/pdf/view/model'
import { openPdfModel } from '../src/renderer/editors/pdf/view/openPdf'
import { pcUnlockProbe } from '../src/renderer/editors/pdf/view/pcEngineHooks'
import { MobileLocaleProvider } from '../src/renderer/i18n'
import { RecoveryDevice } from './helpers/recoveryDevice'
import { translateMobile } from '../src/renderer/i18n/strings'
import { bundledFontFile } from './pdf-engine/bundled-fonts'

const mobileRequire = createRequire(join(resolve(__dirname, '..'), 'package.json'))
const ko = (key: Parameters<typeof translateMobile>[1], params?: Record<string, string | number>) =>
  translateMobile('ko', key, params)

/** '' is a page with a drawing and no text, as a scan is. */
async function pdf(
  texts: readonly string[],
  change?: (doc: PDFDocument) => void,
): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  for (const text of texts) {
    const page = doc.addPage([400, 500])
    if (text) page.drawText(text, { x: 40, y: 400, size: 14, font })
    else page.drawRectangle({ x: 40, y: 380, width: 200, height: 40 })
  }
  change?.(doc)
  return doc.save({ useObjectStreams: false })
}

const session: MobileDocSession = {
  sessionId: 's1',
  docKey: 'k1',
  name: 'scan.pdf',
  ext: 'pdf',
  format: 'pdf',
  writable: true,
  ephemeral: false,
}
const docState = (dirty: boolean): ActiveDocState => ({
  session,
  dirty,
  encrypted: false,
  distribution: false,
  trackingDropped: false,
  isUntitled: false,
})
const highlight = (pageIndex = 0): Op => ({
  op: 'addMarkup',
  markup: {
    pageIndex,
    type: 'highlight',
    color: [1, 0.87, 0.35],
    quads: [[40, 420, 200, 420, 40, 398, 200, 398]],
  },
})

const fromBase64 = (b64: string) => new Uint8Array(Buffer.from(b64, 'base64'))
const opened: PdfOpenedDocument[] = []
const docs: PdfEditDocument[] = []
const roots: { root: Root; host: HTMLElement }[] = []
let requests: SavePdfRequest[]
let failWithLayer = false

const openModel = (bytes: Uint8Array) =>
  openPdfModel({
    bytes,
    fileName: 'scan.pdf',
    writable: true,
    isUntitled: false,
    fromRecovery: false,
    askPassword: async () => null,
    unlockProbe: pcUnlockProbe,
  })

/** The page's own text in a written file. */
async function textOf(bytes: Uint8Array, page: number): Promise<string> {
  const model = await openModel(bytes.slice())
  opened.push(model)
  const { items } = await (await model.proxy.getPage(page)).getTextContent()
  return items.map((item) => ('str' in item ? item.str : '')).join('')
}

async function start(
  bytes: Uint8Array,
  /** What the recognizer finds on each page, line by line. */
  texts: readonly (string | readonly string[])[] = ['Meeting room booking', 'Second sheet'],
) {
  const log = {
    dirty: [] as boolean[],
    toasts: [] as string[],
    saved: [] as Uint8Array[],
    savedAs: [] as Uint8Array[],
    shared: [] as { mode: string; bytes: Uint8Array | null }[],
    device: new RecoveryDevice(),
  }
  const client = {
    getAppPrefs: async () => ({ lang: 'ko', tipsSeen: [] }),
    saveFileBytes: async (_id: string, b64: string) => {
      log.saved.push(fromBase64(b64))
      return {}
    },
    saveAsFileBytes: async (params: { bytesBase64: string }) => {
      log.savedAs.push(fromBase64(params.bytesBase64))
      return { ...session, sessionId: 's2', docKey: 'k2' }
    },
    shareFile: async (params: { mode: string; bytesBase64?: string }) => {
      log.shared.push({
        mode: params.mode,
        bytes: params.bytesBase64 ? fromBase64(params.bytesBase64) : null,
      })
      return { ok: true }
    },
    transport: log.device.transport,
    recoveryDiscard: async () => ({ ok: true }),
  } as unknown as MobileClient
  const host: EditorHost = {
    client,
    markDirty: (dirty) => log.dirty.push(dirty),
    updateSession: () => {},
    setNotice: () => {},
    showToast: (input) => log.toasts.push(typeof input === 'string' ? input : input.message),
    contentChanged: () => {},
    refreshHome: async () => {},
    openSession: async () => {},
    translate: (key, params) => translateMobile('ko', key, params),
    windowClass: () => 'compact',
  }
  let drawn = 0
  const device: OcrDevice = {
    capability: async () => ({
      platform: 'ios',
      scannerSupported: true,
      ocrSupported: true,
      koreanOcrSupported: true,
      usesMlKit: false,
    }),
    recognize: async () =>
      [texts[drawn]!].flat().map((text, i) => ({
        text,
        // the first line lies at y 380..420 of the 500 pt page, the next ones 100 pt lower each
        box: { x0: 0.1, y0: 0.76 - i * 0.2, x1: 0.6, y1: 0.84 - i * 0.2 },
        confidence: 0.9,
      })),
    isOffline: () => false,
  }
  const model = await openModel(bytes)
  const doc = startPdfEditDocument(host, model, {
    session,
    unlockProbe: pcUnlockProbe,
    ocr: {
      device,
      draw: async (_model, i) => {
        drawn = i
        return { bytes: new Uint8Array([1]), width: 10, height: 10 }
      },
      pageInk: () => true,
    },
  })
  docs.push(doc)
  return { doc, log, model, edit: doc.editSession }
}

/** Reads every scanned page and waits for the message at the end. */
async function readAll(it: Awaited<ReturnType<typeof start>>) {
  const before = it.log.toasts.length
  await act(async () => {
    it.doc.ocr.start()
    await vi.waitFor(() => expect(it.log.toasts.length).toBeGreaterThan(before), {
      timeout: 10_000,
    })
  })
}

function mount(doc: PdfEditDocument, mode: 'view' | 'edit' = 'view'): HTMLElement {
  const Workspace = doc.Workspace
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  roots.push({ root, host })
  act(() => {
    root.render(
      <MobileLocaleProvider lang="ko">
        <Workspace
          frame={{
            docTitle: 'scan.pdf',
            docFormat: 'pdf',
            saveState: 'saved',
            mode,
            canEdit: true,
            aiEnabled: false,
            noticeBanner: null,
            onBack: () => {},
            onEnterEdit: () => {},
            onDone: () => {},
            onExitEdit: () => {},
            onSave: () => {},
            onSaveAs: () => {},
            onShare: () => {},
            onOpenBackups: () => {},
            aiPanelContent: null,
          }}
          mode={mode}
          canEdit
          lang="ko"
          theme="light"
        />
      </MobileLocaleProvider>,
    )
  })
  return host
}
const q = (testId: string) => document.querySelector<HTMLElement>(`[data-testid="${testId}"]`)
const click = async (testId: string) => {
  await act(async () => q(testId)!.click())
}
/** Lets the screen go on (an update inside `act` shows once it ends) until `check` passes. */
async function until(check: () => void, timeout = 10_000) {
  await vi.waitFor(
    async () => {
      await act(async () => new Promise((r) => setTimeout(r, 20)))
      check()
    },
    { timeout },
  )
}
const shows = (testId: string) => until(() => expect(q(testId)).toBeTruthy())

beforeAll(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  const files: Record<string, string> = {
    'pdfium.wasm': '@embedpdf/pdfium/pdfium.wasm',
    'hb-subset.wasm': 'harfbuzzjs/hb-subset.wasm',
  }
  setEngineAssetLoader(async (asset) => {
    const file = files[asset]
    return file
      ? new Uint8Array(readFileSync(mobileRequire.resolve(file)))
      : bundledFontFile(asset as BundledFontAsset)
  })
})
afterAll(() => {
  setEngineAssetLoader(null)
  setSharedPdfEngine(null)
})
beforeEach(() => {
  requests = []
  failWithLayer = false
  const inner = createInThreadPdfEngine()
  const hasLayer = (request: SavePdfRequest) => request.textInserts?.some((i) => i.invisible)
  const engine: PdfEngine = {
    ...inner,
    saveBytes: async (source, request) => {
      requests.push(request)
      if (failWithLayer && hasLayer(request)) throw new Error('save-verify-failed pages=1: ocr')
      return inner.saveBytes(source, request)
    },
    applyEdits: async (source, request) => {
      requests.push(request)
      return inner.applyEdits(source, request)
    },
  }
  setSharedPdfEngine(engine)
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  Object.defineProperty(window, 'innerWidth', { value: 390, configurable: true })
})
afterEach(async () => {
  for (const { root, host } of roots.splice(0)) {
    act(() => root.unmount())
    host.remove()
  }
  for (const doc of docs.splice(0)) {
    doc.dispose!()
    opened.push(doc.editSession.getModel())
  }
  for (const model of opened.splice(0)) await model.destroy().catch(() => {})
  vi.restoreAllMocks()
})

describe('the file', () => {
  it('is not changed by reading, and nothing is written for it', async () => {
    const it = await start(await pdf(['', '']))
    await readAll(it)
    expect(it.log.toasts).toEqual([ko('pdfOcrDone')])
    expect(it.log.dirty).not.toContain(true)
    expect(it.edit.store.hasEdits()).toBe(false)
    expect(await it.doc.save!(docState(false), false)).toBe(true)
    expect(it.log.saved).toEqual([])
    await it.doc.writeRecovery!(docState(false))
    expect(it.log.device.asked).toEqual([])
    // sharing gives the file as it is on disk
    await it.doc.share(docState(false))
    expect(it.log.shared).toEqual([{ mode: 'original', bytes: null }])
  })

  it('takes the text layer with the next saved change, once', async () => {
    const it = await start(await pdf(['', '']))
    await readAll(it)
    it.edit.services.dispatch([highlight()])
    expect(await it.doc.save!(docState(true), false)).toBe(true)
    expect(await textOf(it.log.saved[0]!, 1)).toBe('Meeting room booking')
    expect(await textOf(it.log.saved[0]!, 2)).toBe('Second sheet')
    expect(it.log.toasts.at(-1)).toBe(ko('savedNotice'))
    // the reopened document has the text itself: nothing to read, nothing to write again
    expect(ocrPagesOf(it.edit.getModel()).size).toBe(0)
    await readAll(it)
    expect(it.log.toasts.at(-1)).toBe(ko('pdfOcrAllText'))
    it.edit.services.dispatch([highlight()])
    await it.doc.save!(docState(true), false)
    expect(requests.at(-1)!.textInserts).toEqual([])
  }, 30_000)

  it('is copied with the text layer by Save As, without any other change', async () => {
    const it = await start(await pdf(['', '']))
    await readAll(it)
    expect(await it.doc.save!(docState(false), true)).toBe(true)
    expect(await textOf(it.log.savedAs[0]!, 1)).toBe('Meeting room booking')
  })

  it('keeps what the person changed when the text layer cannot be written', async () => {
    const it = await start(await pdf(['']))
    await readAll(it)
    it.edit.services.dispatch([highlight()])
    failWithLayer = true
    expect(await it.doc.save!(docState(true), false)).toBe(true)
    expect(requests).toHaveLength(2)
    expect(await textOf(it.log.saved[0]!, 1)).toBe('')
    expect(it.log.toasts.at(-1)).toBe(ko('pdfOcrNotSaved'))
    // still there to find and copy, and not tried at every save
    expect(ocrPagesOf(it.edit.getModel()).get(0)?.data.entry.text).toBe('Meeting room booking\n')
    it.edit.services.dispatch([highlight()])
    await it.doc.save!(docState(true), false)
    expect(requests).toHaveLength(3)
  })

  it('leaves the text layer out of recovery copies and in what is shared', async () => {
    const it = await start(await pdf(['']))
    await readAll(it)
    it.edit.services.dispatch([highlight()])
    // the app goes to the background: the copy is made at once
    const seen = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    await it.doc.writeRecovery!(docState(true))
    seen.mockRestore()
    const { edits } = await it.log.device.pending(session.docKey)
    expect(edits.markups).toHaveLength(1)
    expect(edits.textInserts).toEqual([])
    await it.doc.share(docState(true))
    expect(await textOf(it.log.shared[0]!.bytes!, 1)).toBe('Meeting room booking')
  })

  it('keeps nothing of what was read when parts are blacked out for good', async () => {
    const it = await start(await pdf(['']))
    await readAll(it)
    const result = await it.edit.services.applyRedactions([
      { pageIndex: 0, rect: [30, 370, 250, 430] },
    ])
    expect(result.ok).toBe(true)
    expect(ocrPagesOf(it.edit.getModel()).size).toBe(0)
    expect(requests.at(-1)!.textInserts).toEqual([])
  })
})

// ── nothing of a blacked-out line stays in the file ─────────────────────────

/** Every object of the file, unreachable ones too: streams unpacked, strings read. */
async function everythingIn(bytes: Uint8Array): Promise<string> {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false })
  const out: string[] = [Buffer.from(bytes).toString('latin1')]
  const visit = (value: unknown): void => {
    if (value instanceof PDFHexString || value instanceof PDFString) out.push(value.decodeText())
    else if (value instanceof PDFRawStream) {
      out.push(Buffer.from(decodePDFRawStream(value).decode()).toString('latin1'))
      visit(value.dict)
    } else if (value instanceof PDFDict) for (const [, v] of value.entries()) visit(v)
    else if (value instanceof PDFArray) for (const v of value.asArray()) visit(v)
  }
  for (const [, object] of doc.context.enumerateIndirectObjects()) visit(object)
  return out.join('\n')
}

/** What the file's text operators show, as written: glyph codes, which no search for words sees. */
const shownCodes = (content: string): string[] =>
  [...content.matchAll(/<([0-9A-Fa-f]+)>\s*Tj|\[([^\]]*)\]\s*TJ/g)].map((m) =>
    (m[1] ?? m[2]!.replace(/>[^<]*<|[<>\s]/g, '')).toUpperCase(),
  )

describe('a line blacked out for good', () => {
  const SECRET = 'Hong Gildong 홍길동'
  const PUBLIC = 'Library notice 안내'
  /** Over the second line only. */
  const region = { pageIndex: 0, rect: [30, 270, 250, 330] as [number, number, number, number] }

  it('is in no byte of the file when the scan had only been read', async () => {
    const it = await start(await pdf(['']), [[PUBLIC, SECRET]])
    await readAll(it)
    expect(ocrPagesOf(it.model).get(0)!.data.entry.text).toContain(SECRET)
    expect((await it.edit.services.applyRedactions([region])).ok).toBe(true)

    // and not in a later save either, which would take whatever is still remembered
    it.edit.services.dispatch([highlight()])
    expect(await it.doc.save!(docState(true), false)).toBe(true)
    for (const bytes of [it.log.savedAs[0]!, it.log.saved.at(-1)!]) {
      const all = await everythingIn(bytes)
      for (const word of ['Gildong', '홍길동', 'Library', '안내']) expect(all).not.toContain(word)
      expect(shownCodes(all)).toEqual([])
      expect(await textOf(bytes, 1)).toBe('')
    }
  }, 30_000)

  it('leaves the file when its text layer had been saved there, and the other line stays', async () => {
    const it = await start(await pdf(['']), [[PUBLIC, SECRET]])
    await readAll(it)
    it.edit.services.dispatch([highlight()])
    await it.doc.save!(docState(true), false)
    const before = it.log.saved[0]!
    expect(await textOf(before, 1)).toBe(PUBLIC + SECRET)
    const [publicCodes, secretCodes, ...rest] = shownCodes(await everythingIn(before))
    expect(publicCodes && secretCodes).toBeTruthy()
    expect(rest).toEqual([])

    expect((await it.edit.services.applyRedactions([region])).ok).toBe(true)
    it.edit.services.dispatch([highlight()])
    expect(await it.doc.save!(docState(true), false)).toBe(true)
    for (const bytes of [it.log.savedAs[0]!, it.log.saved.at(-1)!]) {
      expect(await textOf(bytes, 1)).toBe(PUBLIC)
      const codes = shownCodes(await everythingIn(bytes)).join(' ')
      expect(codes).toContain(publicCodes)
      // not even a piece of it: four glyphs in a row
      for (let i = 0; i + 16 <= secretCodes!.length; i += 4) {
        const piece = secretCodes!.slice(i, i + 16)
        if (!publicCodes!.includes(piece)) expect(codes).not.toContain(piece)
      }
    }
  }, 30_000)
})

describe('the AI', () => {
  const depsOf = (it: Awaited<ReturnType<typeof start>>, wantText: (page: number) => void) =>
    createMobilePdfAiDeps(
      {
        host: {} as EditorHost,
        editSession: it.edit,
        viewer: () => null,
        keptView: { get: () => ({ anchorPage: 0 }) as never, set: () => {} },
        wantText,
      },
      { dispatch: () => ({ failures: [], ops: [] }) as never },
    )

  it('reads and searches the recognized text, and asks for it where there is none', async () => {
    const it = await start(await pdf(['', 'Typed page here']))
    const wanted: number[] = []
    const deps = depsOf(it, (page) => wanted.push(page))
    expect(deps.ocrText(0)).toBeNull()
    expect(wanted).toEqual([0])
    await readAll(it)
    expect(deps.ocrText(0)).toBe('Meeting room booking\n')
    expect(wanted).toEqual([0])
    const index = await deps.searchIndex()!
    expect(index.map((e) => e.text.trim())).toEqual(['Meeting room booking', 'Typed page here'])
  })
})

describe('the screen', () => {
  it('offers once, reads when asked, and find then has the words', async () => {
    const it = await start(await pdf(['', '']))
    mount(it.doc)
    await shows('pdf-ocr-notice')
    expect(q('pdf-ocr-notice')!.textContent).toContain(ko('pdfOcrOffer'))
    expect(ocrPagesOf(it.model).size).toBe(0)
    await click('pdf-ocr-start')
    await until(() => expect(it.log.toasts).toEqual([ko('pdfOcrDone')]))
    expect(q('pdf-ocr-notice')).toBeNull()
    await click('editor-more-btn')
    await click('editor-more-pdfSearch')
    const input = q('pdf-search-input') as HTMLInputElement
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(
        input,
        'booking',
      )
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await until(() => expect(q('pdf-search-count')!.textContent).toBe('1 / 1'))
  }, 20_000)

  it('can be closed, and is in [⋯] afterwards', async () => {
    const it = await start(await pdf(['']))
    mount(it.doc)
    await shows('pdf-ocr-notice')
    await click('pdf-ocr-close')
    expect(q('pdf-ocr-notice')).toBeNull()
    await click('editor-more-btn')
    expect(q('editor-more-pdfOcr')!.textContent).toContain(ko('pdfOcrMenu'))
    await click('editor-more-pdfOcr')
    await until(() => expect(it.log.toasts).toEqual([ko('pdfOcrDone')]))
  }, 20_000)

  it('does not bring the offer into edit mode', async () => {
    const it = await start(await pdf(['']))
    mount(it.doc, 'edit')
    await act(async () => new Promise((r) => setTimeout(r, 1200)))
    expect(q('pdf-ocr-notice')).toBeNull()
  })

  it('says of a protected document why its scans are not read, in place of the other line', async () => {
    const bytes = await pdf([''], (doc) =>
      encryptDocument(doc, {
        userPassword: '',
        ownerPassword: 'owner',
        permissions: { printing: true, modifying: false, annotating: true, copying: true },
      }),
    )
    const it = await start(bytes)
    mount(it.doc)
    await act(async () => new Promise((r) => setTimeout(r, 1200)))
    expect(q('pdf-ocr-notice')).toBeNull()
    await click('editor-more-btn')
    await click('editor-more-pdfOcr')
    await shows('pdf-ocr-notice')
    expect(q('pdf-ocr-notice')!.textContent).toBe(
      ko('pdfOcrProtected', { tool: ko('pdfToolsToolDecrypt') }),
    )
    expect(q('pdf-readonly-reason')).toBeNull()
    await click('pdf-ocr-close')
    expect(ocrPagesOf(it.model).size).toBe(0)
  })
})
