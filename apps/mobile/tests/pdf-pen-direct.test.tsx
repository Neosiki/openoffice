// Writing with a pen straight from view mode (T22, spec S4 "writing from view mode", S16 3·6): a
// pen on a page switches to edit mode with the last writing tool and the first stroke is written
// whole across the switch; a dot is a stroke too; a short press on a link follows it and one on a
// form field opens it; a pen held on text selects it; a certificate-signed file keeps the pen out
// (one notice); a read-only document and a finger scroll as before; the first-time hint shows once
// and never over another notice.
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { act, useState, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { PDFDocument, PDFName, PDFString, StandardFonts } from 'pdf-lib'
import type { MobileClient, MobileDocSession } from '@genoffice/mobile-bridge/transport'
import type { DrawingInput } from '../../pdf/src/shared/ipc'
import type { EditorHost } from '../src/renderer/editors/editorKind'
import { startPdfEditDocument, type PdfEditDocument } from '../src/renderer/editors/pdf/edit'
import {
  createPenDirectWriter,
  PEN_DIRECT_ANSWER_MS,
  type PenDirectEnv,
} from '../src/renderer/editors/pdf/edit/penDirectWrite'
import {
  PEN_DIRECT_HINT_KEY,
  penDirectTool,
} from '../src/renderer/editors/pdf/edit/usePenDirectWrite'
import { setEngineAssetLoader } from '../src/renderer/editors/pdf/engine/assets'
import { setSharedPdfEngine } from '../src/renderer/editors/pdf/engine'
import { createInThreadPdfEngine } from '../src/renderer/editors/pdf/engine/inThread'
import { saveInkSettings, DEFAULT_INK_SETTINGS } from '../src/renderer/editors/pdf/features/ink'
import { savePenPrefs } from '../src/renderer/editors/shared/penInput'
import type { PdfOpenedDocument } from '../src/renderer/editors/pdf/view/model'
import { openPdfModel } from '../src/renderer/editors/pdf/view/openPdf'
import { pcUnlockProbe } from '../src/renderer/editors/pdf/view/pcEngineHooks'
import { MobileLocaleProvider } from '../src/renderer/i18n'
import { BackStackProvider } from '../src/renderer/shell/backStack'
import { translateMobile } from '../src/renderer/i18n/strings'

const mobileRequire = createRequire(join(resolve(__dirname, '..'), 'package.json'))
const tr = (key: Parameters<typeof translateMobile>[1]) => translateMobile('ko', key)

type Ink = Extract<DrawingInput, { kind: 'ink' }>
type Kind = 'pen' | 'touch' | 'mouse'

// ── pointers ────────────────────────────────────────────────────────────────

function pointer(
  el: Element,
  type: string,
  id: number,
  kind: Kind,
  [x, y]: [number, number],
  pressure = 0.5,
): PointerEvent {
  const event = new PointerEvent(type, {
    bubbles: true,
    cancelable: true,
    pointerId: id,
    pointerType: kind,
    isPrimary: true,
    clientX: x,
    clientY: y,
    pressure,
    button: type === 'pointermove' ? -1 : 0,
    buttons: type === 'pointerup' ? 0 : 1,
  })
  act(() => {
    el.dispatchEvent(event)
  })
  return event
}

// ── fixtures ────────────────────────────────────────────────────────────────

async function pdf(opts: { link?: boolean; field?: boolean } = {}): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const page = doc.addPage([400, 500])
  page.drawText('Hello', { x: 40, y: 400, size: 14, font })
  if (opts.link) {
    const link = doc.context.register(
      doc.context.obj({
        Type: 'Annot',
        Subtype: 'Link',
        Rect: [200, 200, 300, 240],
        Border: [0, 0, 0],
        A: { S: 'URI', URI: PDFString.of('https://example.com/') },
      }),
    )
    page.node.set(PDFName.of('Annots'), doc.context.obj([link]))
  }
  if (opts.field) {
    doc.getForm().createTextField('name').addToPage(page, { x: 40, y: 300, width: 200, height: 24 })
  }
  return doc.save({ useObjectStreams: false })
}

/** The PDF with a signature whose /ByteRange still frames its own hex string (signatureRisk). */
function withIntactSignature(bytes: Uint8Array): Uint8Array {
  const pad = (n: number) => String(n).padStart(10, '0')
  const hex = '0'.repeat(32)
  const head = '\n%/ByteRange ['
  const build = (a: number, b: number, c: number) =>
    `${head}${pad(0)} ${pad(a)} ${pad(b)} ${pad(c)}]\n<${hex}>\n`
  const len = build(0, 0, 0).length
  const total = bytes.length + len
  const gapStart = bytes.length + len - hex.length - 3
  const start2 = gapStart + hex.length + 2
  const suffix = build(gapStart, start2, total - start2)
  const out = new Uint8Array(total)
  out.set(bytes)
  out.set(new TextEncoder().encode(suffix), bytes.length)
  return out
}

const toBase64 = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64')

function fakeHost(fileBytes: Uint8Array) {
  const toasts: string[] = []
  const client = {
    getAppPrefs: async () => ({
      lang: 'ko',
      theme: 'system',
      hwpDefaultFormat: 'hwp',
      aiEnabled: false,
    }),
    readFileBytes: async () => ({ bytesBase64: toBase64(fileBytes) }),
    saveFileBytes: async () => ({}),
    recoveryWrite: async () => ({ ok: true }),
    recoveryDiscard: async () => ({ ok: true }),
  } as unknown as MobileClient
  const host: EditorHost = {
    client,
    markDirty: () => {},
    updateSession: () => {},
    setNotice: () => {},
    showToast: (input) => toasts.push(typeof input === 'string' ? input : input.message),
    contentChanged: () => {},
    refreshHome: async () => {},
    openSession: async () => {},
    translate: (key, params) => translateMobile('ko', key, params),
    windowClass: () => 'compact',
  }
  return { host, toasts }
}

const session = (): MobileDocSession => ({
  sessionId: 's1',
  docKey: 'k1',
  name: 'sample.pdf',
  ext: 'pdf',
  format: 'pdf',
  writable: true,
  ephemeral: false,
})

const opened: PdfOpenedDocument[] = []
const docs: PdfEditDocument[] = []

async function startDoc(bytes: Uint8Array) {
  const fake = fakeHost(bytes)
  const model = await openPdfModel({
    bytes,
    fileName: 'sample.pdf',
    writable: true,
    isUntitled: false,
    fromRecovery: false,
    askPassword: async () => null,
    unlockProbe: pcUnlockProbe,
  })
  opened.push(model)
  const doc = startPdfEditDocument(fake.host, model, {
    session: session(),
    unlockProbe: pcUnlockProbe,
  })
  docs.push(doc)
  return { doc, edit: doc.editSession, fake }
}

// ── mounting ────────────────────────────────────────────────────────────────

const roots: { root: Root; host: HTMLElement }[] = []
let currentMode: 'view' | 'edit' = 'view'
let setHarnessMode: (mode: 'view' | 'edit') => void = () => {}

function Harness({ doc, canEdit }: { doc: PdfEditDocument; canEdit: boolean }) {
  const [mode, setMode] = useState<'view' | 'edit'>('view')
  currentMode = mode
  setHarnessMode = setMode
  const Workspace = doc.Workspace
  return (
    <Workspace
      frame={{
        docTitle: 'sample.pdf',
        docFormat: 'pdf' as const,
        saveState: 'saved' as const,
        mode,
        canEdit,
        aiEnabled: false,
        noticeBanner: null,
        onBack: () => {},
        onEnterEdit: () => {
          if (canEdit) setMode('edit')
        },
        onDone: () => {},
        onExitEdit: () => setMode('view'),
        onSave: () => {},
        onSaveAs: () => {},
        onShare: () => {},
        onOpenBackups: () => {},
        aiPanelContent: null,
      }}
      mode={mode}
      canEdit={canEdit}
      lang="ko"
      theme="dark"
    />
  )
}

function mount(node: ReactNode): HTMLElement {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  roots.push({ root, host })
  act(() => {
    root.render(
      <BackStackProvider>
        <MobileLocaleProvider lang="ko">{node}</MobileLocaleProvider>
      </BackStackProvider>,
    )
  })
  return host
}

const mountView = (doc: PdfEditDocument, canEdit = true) =>
  mount(<Harness doc={doc} canEdit={canEdit} />)

const q = (testId: string) => document.querySelector<HTMLElement>(`[data-testid="${testId}"]`)
const page0 = () => document.querySelector<HTMLElement>('.m-pdf-page[data-page="0"]')!
const inks = (edit: PdfEditDocument['editSession']) =>
  edit.store.getSnapshot().drawings.map((d) => d.input)

async function settle(rounds = 4) {
  for (let i = 0; i < rounds; i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 5))
    })
  }
}

const sleep = (ms: number) =>
  act(async () => {
    await new Promise((r) => setTimeout(r, ms))
  })

beforeAll(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  setEngineAssetLoader(async (asset) => {
    if (asset === 'pdfium.wasm') {
      return new Uint8Array(readFileSync(mobileRequire.resolve('@embedpdf/pdfium/pdfium.wasm')))
    }
    if (asset === 'hb-subset.wasm') {
      return new Uint8Array(readFileSync(mobileRequire.resolve('harfbuzzjs/hb-subset.wasm')))
    }
    throw new Error(`asset not used by these tests: ${asset}`)
  })
  if (!Element.prototype.setPointerCapture) Element.prototype.setPointerCapture = () => {}
})

afterAll(() => {
  setEngineAssetLoader(null)
  setSharedPdfEngine(null)
})

beforeEach(() => {
  setSharedPdfEngine(createInThreadPdfEngine())
  window.localStorage.clear()
  currentMode = 'view'
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => null as never)
  Object.defineProperty(window, 'innerWidth', { value: 390, configurable: true })
})

afterEach(async () => {
  for (const { root, host } of roots.splice(0)) {
    act(() => root.unmount())
    host.remove()
  }
  for (const doc of docs.splice(0)) opened.push(doc.editSession.getModel())
  for (const model of opened.splice(0)) await model.destroy().catch(() => {})
  document.querySelectorAll('[data-test-notice]').forEach((el) => el.remove())
  vi.restoreAllMocks()
})

// ── writing from view mode ──────────────────────────────────────────────────

describe('a pen in view mode', () => {
  it('switches to edit mode and keeps the first stroke whole across the switch', async () => {
    const { doc, edit } = await startDoc(await pdf())
    mountView(doc)
    await settle()
    expect(currentMode).toBe('view')
    const page = page0()
    const down = pointer(page, 'pointerdown', 7, 'pen', [40, 300], 0.3)
    expect(down.defaultPrevented).toBe(true)
    // still a press: nothing switched yet
    pointer(page, 'pointermove', 7, 'pen', [42, 301], 0.35)
    expect(currentMode).toBe('view')
    // past the slop: edit mode with the pen, the kept samples played to the write layer
    pointer(page, 'pointermove', 7, 'pen', [60, 310], 0.4)
    expect(currentMode).toBe('edit')
    expect(q('pdf-ink-write-layer-0')).not.toBeNull()
    for (const [x, y] of [
      [90, 320],
      [120, 300],
      [160, 330],
    ] as [number, number][]) {
      pointer(page, 'pointermove', 7, 'pen', [x, y], 0.6)
    }
    pointer(page, 'pointerup', 7, 'pen', [200, 310], 0.6)
    await settle()
    const written = inks(edit)
    expect(written).toHaveLength(1)
    const ink = written[0] as Ink
    expect(ink.kind).toBe('ink')
    const path = ink.paths[0]!
    // the first point is where the pen came down in view mode (page 500pt tall, scale 1)
    expect(path[0]!).toBeCloseTo(40, 0)
    expect(path[1]!).toBeCloseTo(200, 0)
    expect(path.at(-2)!).toBeCloseTo(200, 0)
    expect(path.at(-1)!).toBeCloseTo(190, 0)
  })

  it('writes strokes again after edit mode was left with a shape picked', async () => {
    const { doc, edit } = await startDoc(await pdf())
    mountView(doc)
    await settle()
    const write = (id: number, from: [number, number]) => {
      pointer(page0(), 'pointerdown', id, 'pen', from, 0.4)
      for (let i = 1; i <= 4; i++)
        pointer(page0(), 'pointermove', id, 'pen', [from[0] + 25 * i, from[1] + 5 * i], 0.5)
      pointer(page0(), 'pointerup', id, 'pen', [from[0] + 100, from[1] + 20], 0.5)
    }
    write(1, [40, 300])
    await settle()
    expect(currentMode).toBe('edit')
    expect(inks(edit)).toHaveLength(1)
    // [Shapes] picked, then edit mode left without drawing it ([Done])
    const shapes = () => q('pdf-ink-shapes')
    if (!shapes()) act(() => q('pdf-ink-expand')!.click())
    act(() => shapes()!.click())
    // the bar folds after a pick: open it again to see [Shapes] on
    if (!shapes()) act(() => q('pdf-ink-expand')!.click())
    expect(shapes()!.getAttribute('aria-pressed')).toBe('true')
    act(() => setHarnessMode('view'))
    await settle()
    // the pen from view mode writes a stroke again, its first stroke whole
    write(2, [40, 200])
    await settle()
    expect(currentMode).toBe('edit')
    const written = inks(edit)
    expect(written).toHaveLength(2)
    expect(written[1]!.kind).toBe('ink')
  })

  it('writes with the last writing tool and leaves a dot for a tap', async () => {
    saveInkSettings({ settings: DEFAULT_INK_SETTINGS, lastTool: 'handHighlighter' })
    expect(penDirectTool('eraser')).toBe('pen')
    expect(penDirectTool('highlighter')).toBe('highlighter')
    const { doc, edit } = await startDoc(await pdf())
    mountView(doc)
    await settle()
    pointer(page0(), 'pointerdown', 3, 'pen', [100, 250])
    pointer(page0(), 'pointerup', 3, 'pen', [100, 250])
    await settle()
    expect(currentMode).toBe('edit')
    const written = inks(edit)
    expect(written).toHaveLength(1)
    expect((written[0] as Ink).tool).toBe('highlighter')
  })

  it('follows a link on a short press and writes nothing', async () => {
    const { doc, edit } = await startDoc(await pdf({ link: true }))
    mountView(doc)
    await settle(8)
    const link = document.querySelector<HTMLElement>('.m-pdf-link')!
    expect(link).not.toBeNull()
    const clicks = vi.fn()
    link.addEventListener('click', clicks)
    pointer(link, 'pointerdown', 4, 'pen', [250, 280])
    pointer(link, 'pointerup', 4, 'pen', [250, 280])
    await settle()
    expect(clicks).toHaveBeenCalledTimes(1)
    expect(currentMode).toBe('view')
    expect(inks(edit)).toHaveLength(0)
  })

  it('writes when the pen moves on from a link', async () => {
    const { doc, edit } = await startDoc(await pdf({ link: true }))
    mountView(doc)
    await settle(8)
    const link = document.querySelector<HTMLElement>('.m-pdf-link')!
    const clicks = vi.fn()
    link.addEventListener('click', clicks)
    pointer(link, 'pointerdown', 4, 'pen', [250, 280])
    pointer(link, 'pointermove', 4, 'pen', [290, 290])
    pointer(link, 'pointerup', 4, 'pen', [330, 300])
    await settle()
    expect(clicks).not.toHaveBeenCalled()
    expect(currentMode).toBe('edit')
    expect(inks(edit)).toHaveLength(1)
  })

  it('opens a form field on a short press', async () => {
    const { doc, edit } = await startDoc(await pdf({ field: true }))
    mountView(doc)
    await vi.waitFor(() => expect(document.querySelector('[data-field="name"]')).not.toBeNull())
    const field = document.querySelector<HTMLElement>('[data-field="name"]')!
    field.getBoundingClientRect = () => new DOMRect(40, 176, 200, 24)
    pointer(page0(), 'pointerdown', 5, 'pen', [100, 188])
    pointer(page0(), 'pointerup', 5, 'pen', [100, 188])
    await settle()
    expect(currentMode).toBe('edit')
    expect(q('pdf-form-text-input')).not.toBeNull()
    expect(inks(edit)).toHaveLength(0)
  })

  it('goes on writing after a still press that finds no word (the text selection decides)', async () => {
    const { doc, edit } = await startDoc(await pdf())
    mountView(doc)
    await settle()
    // blank paper: the long press finds no word (or no answer comes), so the pen writes on
    pointer(page0(), 'pointerdown', 6, 'pen', [200, 400])
    await sleep(PEN_DIRECT_ANSWER_MS + 600)
    expect(currentMode).toBe('view')
    pointer(page0(), 'pointermove', 6, 'pen', [240, 410])
    pointer(page0(), 'pointerup', 6, 'pen', [280, 420])
    await settle()
    expect(currentMode).toBe('edit')
    const ink = inks(edit)[0] as Ink
    expect(ink.paths[0]![0]!).toBeCloseTo(200, 0)
  })

  it('keeps out of a certificate-signed file, saying so once', async () => {
    const { doc, edit, fake } = await startDoc(withIntactSignature(await pdf()))
    savePenPrefs({ penSeen: true, fingerDraws: false })
    mountView(doc)
    await settle()
    for (const id of [8, 9]) {
      const down = pointer(page0(), 'pointerdown', id, 'pen', [60, 300])
      expect(down.defaultPrevented).toBe(false)
      pointer(page0(), 'pointermove', id, 'pen', [120, 320])
      pointer(page0(), 'pointerup', id, 'pen', [160, 330])
    }
    await settle()
    expect(currentMode).toBe('view')
    expect(inks(edit)).toHaveLength(0)
    expect(fake.toasts.filter((m) => m === tr('pdfInkDirectSigned'))).toHaveLength(1)
    // no "write at once" hint on such a file
    expect(q('pdf-pen-direct-hint')).toBeNull()
  })

  it('scrolls like a finger in a read-only document', async () => {
    const { doc, edit } = await startDoc(await pdf())
    mountView(doc, false)
    await settle()
    const down = pointer(page0(), 'pointerdown', 10, 'pen', [60, 300])
    expect(down.defaultPrevented).toBe(false)
    pointer(page0(), 'pointermove', 10, 'pen', [120, 320])
    pointer(page0(), 'pointerup', 10, 'pen', [160, 330])
    await settle()
    expect(currentMode).toBe('view')
    expect(inks(edit)).toHaveLength(0)
  })

  it('leaves a finger and a mouse to scroll and select as before', async () => {
    const { doc, edit } = await startDoc(await pdf())
    mountView(doc)
    await settle()
    for (const [id, kind] of [
      [11, 'touch'],
      [12, 'mouse'],
    ] as [number, Kind][]) {
      const down = pointer(page0(), 'pointerdown', id, kind, [60, 300])
      expect(down.defaultPrevented).toBe(false)
      pointer(page0(), 'pointermove', id, kind, [120, 320])
      pointer(page0(), 'pointerup', id, kind, [160, 330])
    }
    await settle()
    expect(currentMode).toBe('view')
    expect(inks(edit)).toHaveLength(0)
  })

  it('keeps a resting palm from scrolling or selecting while the pen is down', async () => {
    const { doc } = await startDoc(await pdf())
    mountView(doc)
    await settle()
    pointer(page0(), 'pointerdown', 13, 'pen', [60, 300])
    const palm = pointer(page0(), 'pointerdown', 14, 'touch', [300, 400])
    expect(palm.defaultPrevented).toBe(true)
    const touch = new Event('touchstart', { bubbles: true, cancelable: true })
    act(() => {
      page0().dispatchEvent(touch)
    })
    expect(touch.defaultPrevented).toBe(true)
    pointer(page0(), 'pointerup', 13, 'pen', [60, 300])
    await settle()
  })
})

// ── the first-time hint ─────────────────────────────────────────────────────

describe('the view-mode pen hint', () => {
  it('shows once on a pen device, goes with [Got it] and does not come back', async () => {
    savePenPrefs({ penSeen: true, fingerDraws: false })
    const { doc } = await startDoc(await pdf())
    mountView(doc)
    await settle()
    const hint = q('pdf-pen-direct-hint')!
    expect(hint).not.toBeNull()
    expect(hint.textContent).toContain(tr('pdfInkDirectHint'))
    act(() => q('pdf-pen-direct-hint-ok')!.click())
    expect(q('pdf-pen-direct-hint')).toBeNull()
    expect(window.localStorage.getItem(PEN_DIRECT_HINT_KEY)).not.toBeNull()
    const again = await startDoc(await pdf())
    mountView(again.doc)
    await settle()
    expect(q('pdf-pen-direct-hint')).toBeNull()
  })

  it('does not show without a pen, and goes for good after writing from view mode', async () => {
    const { doc } = await startDoc(await pdf())
    mountView(doc)
    await settle()
    expect(q('pdf-pen-direct-hint')).toBeNull()
    pointer(page0(), 'pointerdown', 15, 'pen', [60, 300])
    pointer(page0(), 'pointermove', 15, 'pen', [120, 320])
    pointer(page0(), 'pointerup', 15, 'pen', [160, 330])
    await settle()
    expect(window.localStorage.getItem(PEN_DIRECT_HINT_KEY)).not.toBeNull()
  })

  it('waits while another notice is on screen', async () => {
    savePenPrefs({ penSeen: true, fingerDraws: false })
    const toast = document.createElement('div')
    toast.dataset.testid = 'mobile-toast'
    toast.dataset.testNotice = ''
    document.body.appendChild(toast)
    const { doc } = await startDoc(await pdf())
    mountView(doc)
    await settle()
    expect(q('pdf-pen-direct-hint')).toBeNull()
    act(() => toast.remove())
    await settle()
    expect(q('pdf-pen-direct-hint')).not.toBeNull()
  })
})

// ── the writer on its own ───────────────────────────────────────────────────

describe('createPenDirectWriter', () => {
  function env(over: Partial<PenDirectEnv> = {}) {
    const calls: string[] = []
    const e: PenDirectEnv = {
      verdict: () => 'write',
      signedNotice: () => calls.push('signed'),
      startWriting: () => {
        calls.push('write')
        return 'pen'
      },
      startForm: () => calls.push('form'),
      wrote: () => calls.push('wrote'),
      ...over,
    }
    return { e, calls }
  }

  it('gives a held press to the text selection when it finds a word, and writes when not', () => {
    vi.useFakeTimers()
    try {
      const page = document.createElement('div')
      document.body.appendChild(page)
      const a = env()
      const writer = createPenDirectWriter(a.e)
      writer.pageDown(
        new PointerEvent('pointerdown', { pointerId: 1, pointerType: 'pen', button: 0 }),
        page,
        0,
      )
      vi.advanceTimersByTime(500)
      writer.holdResult(1, true)
      expect(writer.busy()).toBe(false)
      pointer(page, 'pointermove', 1, 'pen', [80, 80])
      expect(a.calls).toEqual([])

      const b = env()
      const other = createPenDirectWriter(b.e)
      other.pageDown(
        new PointerEvent('pointerdown', { pointerId: 2, pointerType: 'pen', button: 0 }),
        page,
        0,
      )
      vi.advanceTimersByTime(500)
      other.holdResult(2, false)
      pointer(page, 'pointermove', 2, 'pen', [80, 80])
      expect(b.calls).toEqual(['write'])
      other.dispose()
      page.remove()
    } finally {
      vi.useRealTimers()
    }
  })

  it('gives up when edit mode never draws the surface', () => {
    vi.useFakeTimers()
    try {
      const page = document.createElement('div')
      document.body.appendChild(page)
      const a = env()
      const writer = createPenDirectWriter(a.e)
      writer.pageDown(
        new PointerEvent('pointerdown', { pointerId: 1, pointerType: 'pen', button: 0 }),
        page,
        0,
      )
      pointer(page, 'pointermove', 1, 'pen', [80, 80])
      expect(writer.busy()).toBe(true)
      vi.advanceTimersByTime(2500)
      expect(writer.busy()).toBe(false)
      page.remove()
    } finally {
      vi.useRealTimers()
    }
  })
})
