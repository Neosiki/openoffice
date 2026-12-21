// Mobile annotation text boxes (T15; spec S9, S12, S13, S16 2-3): [Text box] on empty page
// area writes a FreeText annotation (a `freetext` drawing), which can be moved, widened,
// restyled and deleted before and after a save; saved boxes of other apps are redrawn with a
// once-per-document notice, a box with replies only moves or goes as a whole, glyphs no app
// font has are refused before the box goes in, and tapping document text still edits it.
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { PDFDocument, PDFName, PDFString, StandardFonts } from 'pdf-lib'
import type { ActiveDocState } from '@genoffice/mobile-bridge/session-state'
import type { MobileClient, MobileDocSession } from '@genoffice/mobile-bridge/transport'
import type { SavePdfRequest } from '../../pdf/src/shared/ipc'
import type { SavedFreeTextRead } from '../../pdf/src/shared/saved-annots'
import type { EditorHost } from '../src/renderer/editors/editorKind'
import { startPdfEditDocument, type PdfEditDocument } from '../src/renderer/editors/pdf/edit'
import { setSharedPdfEngine, type PdfEngine } from '../src/renderer/editors/pdf/engine'
import { setEngineAssetLoader, type EngineAsset } from '../src/renderer/editors/pdf/engine/assets'
import { BUNDLED_FONTS } from '../src/renderer/editors/pdf/engine/fontTable'
import { createInThreadPdfEngine } from '../src/renderer/editors/pdf/engine/inThread'
import {
  freeTextDraftAt,
  freeTextDraftOf,
  freeTextDraftUnchanged,
  freeTextRectOf,
  newFreeTextDrawing,
} from '../src/renderer/editors/pdf/features/text/freeTextModel'
import { takeRedrawNotice } from '../src/renderer/editors/pdf/features/ink/layer'
import type { PdfOpenedDocument } from '../src/renderer/editors/pdf/view/model'
import { openPdfModel } from '../src/renderer/editors/pdf/view/openPdf'
import { pcUnlockProbe } from '../src/renderer/editors/pdf/view/pcEngineHooks'
import { MobileLocaleProvider } from '../src/renderer/i18n'
import { translateMobile } from '../src/renderer/i18n/strings'

const MOBILE_ROOT = resolve(__dirname, '..')
const FONT_DIR = resolve(MOBILE_ROOT, 'src/renderer/assets/fonts')
const mobileRequire = createRequire(join(MOBILE_ROOT, 'package.json'))

function assetBytes(asset: EngineAsset): Uint8Array {
  if (asset === 'pdfium.wasm')
    return new Uint8Array(readFileSync(mobileRequire.resolve('@embedpdf/pdfium/pdfium.wasm')))
  if (asset === 'hb-subset.wasm')
    return new Uint8Array(readFileSync(mobileRequire.resolve('harfbuzzjs/hb-subset.wasm')))
  const font = BUNDLED_FONTS.find((f) => f.asset === asset)!
  return new Uint8Array(readFileSync(join(FONT_DIR, font.woff2)))
}

const ko = (key: Parameters<typeof translateMobile>[1], params?: Record<string, string>) =>
  translateMobile('ko', key, params)

// ── fixtures ────────────────────────────────────────────────────────────────

/** A 400×500 page with 'Hello World' in Helvetica at (40, 400), 14 pt. */
async function textPdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  doc.addPage([400, 500]).drawText('Hello World', { x: 40, y: 400, size: 14, font })
  return doc.save({ useObjectStreams: false })
}

/**
 * The same page with three boxes another app wrote (no /GenOfficeText): A and C plain,
 * B with a reply pointing at it (/IRT).
 */
async function otherAppPdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const page = doc.addPage([400, 500])
  page.drawText('Hello World', { x: 40, y: 400, size: 14, font })
  const add = (fields: Record<string, unknown>) => {
    const ref = doc.context.register(doc.context.obj({ Type: 'Annot', F: 4, ...fields }))
    page.node.addAnnot(ref)
    return ref
  }
  const box = (rect: number[], text: string) =>
    add({
      Subtype: 'FreeText',
      Rect: rect,
      Contents: PDFString.of(text),
      DA: PDFString.of('/Helv 12 Tf 1 0 0 rg'),
      T: PDFString.of('Someone'),
      CreationDate: PDFString.of('D:20200101000000Z'),
    })
  box([100, 300, 220, 330], 'Box A')
  const b = box([100, 200, 220, 230], 'Box B')
  box([100, 100, 220, 130], 'Box C')
  add({ Subtype: 'Text', Rect: [250, 200, 270, 220], Contents: PDFString.of('reply'), IRT: b })
  void PDFName
  return doc.save({ useObjectStreams: false })
}

const toBase64 = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64')
const fromBase64 = (b64: string) => new Uint8Array(Buffer.from(b64, 'base64'))

function session(): MobileDocSession {
  return {
    sessionId: 's1',
    docKey: 'k1',
    name: 'sample.pdf',
    ext: 'pdf',
    format: 'pdf',
    writable: true,
    ephemeral: false,
  }
}

function docState(s: MobileDocSession): ActiveDocState {
  return {
    session: s,
    dirty: true,
    encrypted: false,
    distribution: false,
    trackingDropped: false,
    isUntitled: false,
  }
}

function fakeClient(fileBytes: Uint8Array) {
  const saved: Uint8Array[] = []
  const client = {
    getAppPrefs: async () => ({
      lang: 'ko',
      theme: 'system',
      hwpDefaultFormat: 'hwp',
      aiEnabled: false,
    }),
    readFileBytes: async () => ({ bytesBase64: toBase64(fileBytes) }),
    saveFileBytes: async (_sessionId: string, bytesBase64: string) => {
      saved.push(fromBase64(bytesBase64))
      return {}
    },
    recoveryWrite: async () => ({ ok: true }),
    recoveryDiscard: async () => ({ ok: true }),
  } as unknown as MobileClient
  return { client, saved }
}

function fakeHost(client: MobileClient) {
  const toasts: string[] = []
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

function recordingEngine() {
  const inner = createInThreadPdfEngine()
  const requests: SavePdfRequest[] = []
  const engine: PdfEngine = {
    ...inner,
    saveBytes: async (source, request) => {
      requests.push(request)
      return inner.saveBytes(source, request)
    },
  }
  return { engine, inner, requests }
}

const opened: PdfOpenedDocument[] = []
const docs: PdfEditDocument[] = []

async function openModel(bytes: Uint8Array): Promise<PdfOpenedDocument> {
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
  return model
}

async function startDoc(bytes: Uint8Array) {
  const fake = fakeClient(bytes)
  const { host, toasts } = fakeHost(fake.client)
  const s = session()
  const model = await openModel(bytes)
  const doc = startPdfEditDocument(host, model, { session: s, unlockProbe: pcUnlockProbe })
  docs.push(doc)
  return { doc, fake, toasts, s, edit: doc.editSession }
}

const roots: { root: Root; host: HTMLElement }[] = []

function mountWorkspace(doc: PdfEditDocument): HTMLElement {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  roots.push({ root, host })
  const Workspace = doc.Workspace
  const frame = {
    docTitle: 'sample.pdf',
    docFormat: 'pdf' as const,
    saveState: 'saved' as const,
    mode: 'edit' as const,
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
  }
  act(() => {
    root.render(
      <MobileLocaleProvider lang="ko">
        <Workspace frame={frame} mode="edit" canEdit lang="ko" theme="light" />
      </MobileLocaleProvider>,
    )
  })
  return host
}

async function waitFor<T>(
  probe: () => T | null | undefined | false,
  what: string,
  ms = 30_000,
): Promise<T> {
  const end = Date.now() + ms
  for (;;) {
    const value = probe()
    if (value) return value
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`)
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20))
    })
  }
}

const q = <T extends Element = HTMLElement>(host: ParentNode, testId: string) =>
  host.querySelector<T>(`[data-testid="${testId}"]`)

function pressTextTool(host: HTMLElement) {
  if (!q(host, 'pdf-tool-textbox')) {
    const expand = q<HTMLElement>(host, 'pdf-ink-expand')!
    act(() => expand.click())
  }
  const icon = q(host, 'pdf-tool-textbox')!
  act(() => icon.closest('button')!.click())
}

function pageScale(host: HTMLElement, pageIndex = 0): number {
  const page = host.querySelector<HTMLElement>(`.m-pdf-page[data-page="${pageIndex}"]`)!
  return Number(page.style.getPropertyValue('--scale-factor'))
}

function pointer(el: Element, type: string, clientX: number, clientY: number) {
  el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, clientX, clientY }))
}

/** A finger tap at page view coordinates (PDF pt, y down). */
function tap(host: HTMLElement, vx: number, vy: number) {
  const scale = pageScale(host)
  const catcher = q(host, 'pdf-text-catcher-0')!
  act(() => {
    pointer(catcher, 'pointerdown', vx * scale, vy * scale)
    pointer(catcher, 'pointerup', vx * scale, vy * scale)
  })
}

/** Press and release on `el`, moving (dx, dy) page view units in between (0 = a tap). */
function drag(host: HTMLElement, el: Element, dx: number, dy: number) {
  const scale = pageScale(host)
  act(() => {
    pointer(el, 'pointerdown', 0, 0)
    pointer(el, 'pointermove', dx * scale, dy * scale)
    pointer(el, 'pointerup', dx * scale, dy * scale)
  })
}

function typeInto(el: HTMLTextAreaElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!
  act(() => {
    setter.call(el, value)
    el.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

function click(host: ParentNode, testId: string) {
  act(() => q(host, testId)!.click())
}

const draftBox = (host: HTMLElement) => q<HTMLTextAreaElement>(host, 'pdf-text-draft')

const boxes = (host: HTMLElement, source?: 'pending' | 'saved') =>
  [...host.querySelectorAll<HTMLElement>('[data-testid="pdf-text-box"]')].filter(
    (el) => !source || el.dataset.source === source,
  )

const boxWithText = (host: HTMLElement, text: string) =>
  boxes(host).find((el) => el.dataset.text === text)

async function savedBoxes(bytes: Uint8Array): Promise<SavedFreeTextRead[]> {
  const pages = await recorder.inner.readSavedAnnots(bytes, [0])
  return (pages[0]?.annots ?? []).filter((a): a is SavedFreeTextRead => a.type === 'freetext')
}

let recorder: ReturnType<typeof recordingEngine>

beforeAll(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  setEngineAssetLoader(async (asset) => assetBytes(asset))
  if (!Element.prototype.setPointerCapture) Element.prototype.setPointerCapture = () => {}
})

afterAll(() => {
  setEngineAssetLoader(null)
  setSharedPdfEngine(null)
})

beforeEach(() => {
  recorder = recordingEngine()
  setSharedPdfEngine(recorder.engine)
  // jsdom has no 2D canvas: the box measure falls back to 0.6 em per character
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  Object.defineProperty(window, 'innerWidth', { value: 390, configurable: true })
})

afterEach(async () => {
  for (const { root, host } of roots.splice(0)) {
    act(() => root.unmount())
    host.remove()
  }
  for (const doc of docs.splice(0)) opened.push(doc.editSession.getModel())
  for (const model of opened.splice(0)) await model.destroy().catch(() => {})
  vi.restoreAllMocks()
})

// ── model ───────────────────────────────────────────────────────────────────

describe('annotation text box model', () => {
  const geom = { pw: 400, ph: 500, rot: 0 }

  it('lays a new box out from its top-left corner the way the save does', () => {
    const d = {
      ...freeTextDraftAt(0, 200, 300, {
        fontSize: 10,
        color: '#2b66ff',
        font: 'times',
        bold: true,
      }),
      value: 'abcde\nab  \n',
    }
    // widest line 5 × 6 pt, padding 2 + 1 pt slack each side, 2 lines × 12 pt + padding
    const w = 30 * 1.08 + 6
    const h = 2 * 12 + 4
    expect(newFreeTextDrawing(d, geom)).toEqual({
      kind: 'freetext',
      pageIndex: 0,
      rect: [200, 200 - h, 200 + w, 200],
      text: 'abcde\nab',
      fontSize: 10,
      color: [43 / 255, 102 / 255, 1],
      bold: true,
      font: 'times',
    })
    expect(newFreeTextDrawing({ ...d, value: ' \n ' }, geom)).toBeNull()
    // a fixed width wraps the text to it: 3 lines
    const narrow = freeTextRectOf({ ...d, value: 'abcde abcde abcde', widthPt: 40 }, geom)
    expect(narrow[2] - narrow[0]).toBeCloseTo(40)
    expect(narrow[3] - narrow[1]).toBeCloseTo(3 * 12 + 4)
  })

  it('reopens a box at its place and width and tells an untouched draft', () => {
    const item = {
      key: 'Pa',
      pageIndex: 0,
      source: { kind: 'pending' as const, id: 'a' },
      rect: [100, 150, 180, 200] as [number, number, number, number],
      text: 'hi',
      style: {
        font: 'courier' as const,
        fontSize: 12,
        bold: false,
        color: [1, 0, 0] as [number, number, number],
      },
      drawnByLayer: false,
    }
    const d = freeTextDraftOf(item, geom)
    expect(d).toMatchObject({ at: [100, 300], widthPt: 80, value: 'hi', color: '#ff0000' })
    expect(freeTextDraftUnchanged(d, geom)).toBe(true)
    expect(freeTextDraftUnchanged({ ...d, value: 'ho' }, geom)).toBe(false)
    expect(freeTextDraftUnchanged({ ...d, widthPt: 90 }, geom)).toBe(false)
    expect(freeTextDraftUnchanged({ ...d, bold: true }, geom)).toBe(false)
  })
})

// ── the tool ────────────────────────────────────────────────────────────────

describe('[Text box] writes annotation text boxes', () => {
  it('writes new text on empty area as a FreeText drawing, not page text', async () => {
    const { doc, edit, toasts } = await startDoc(await textPdf())
    const host = mountWorkspace(doc)
    pressTextTool(host)
    expect(toasts.at(-1)).toBe(ko('pdfInkTextHint'))
    tap(host, 200, 300)
    const box = await waitFor(() => draftBox(host), 'the new box')
    expect(box.dataset.kind).toBe('freetext')
    typeInto(box, '안녕 Hello\n둘째 줄')
    click(host, 'pdf-text-bold')
    click(host, 'pdf-text-size-up')
    click(host, 'pdf-text-font')
    click(host, 'pdf-text-font-times')
    click(host, 'pdf-text-color')
    act(() =>
      host
        .querySelector<HTMLButtonElement>('[role="group"] button[aria-label$=" #2b66ff" i]')!
        .click(),
    )
    click(host, 'pdf-text-confirm')
    const drawings = await waitFor(
      () => edit.store.getSnapshot().drawings.length === 1 && edit.store.getSnapshot().drawings,
      'the text box',
    )
    const w = 8 * 16 * 0.6 * 1.08 + 6
    const h = 2 * 16 * 1.2 + 4
    const input = drawings[0]!.input
    expect(input).toMatchObject({
      kind: 'freetext',
      pageIndex: 0,
      text: '안녕 Hello\n둘째 줄',
      fontSize: 16,
      bold: true,
      font: 'times',
    })
    if (input.kind !== 'freetext') throw new Error('not a text box')
    expect(input.color.map((c) => Math.round(c * 255))).toEqual([43, 102, 255])
    input.rect.forEach((v, i) => expect(v).toBeCloseTo([200, 200 - h, 200 + w, 200][i]!, 5))
    expect(edit.store.getSnapshot().textInserts).toHaveLength(0)
    expect(draftBox(host)).toBeNull()
    const shown = await waitFor(() => boxes(host, 'pending')[0], 'the drawn box')
    expect(shown.textContent).toContain('안녕 Hello')
    expect(shown.textContent).toContain('둘째 줄')

    // the next new box starts in the style just used
    tap(host, 40, 60)
    await waitFor(() => draftBox(host), 'the second box')
    expect(q(host, 'pdf-text-bold')!.getAttribute('aria-pressed')).toBe('true')
    expect(q(host, 'pdf-text-size')!.textContent).toBe('16')
  }, 60_000)

  it('refuses glyphs no app font draws before the box goes in and keeps the box open', async () => {
    const { doc, edit, toasts } = await startDoc(await textPdf())
    const host = mountWorkspace(doc)
    pressTextTool(host)
    tap(host, 200, 300)
    typeInto(await waitFor(() => draftBox(host), 'the new box'), 'Hi 뷁 漢')
    click(host, 'pdf-text-confirm')
    await waitFor(() => toasts.includes(ko('pdfTextCannotDraw', { chars: '뷁 漢' })), 'the refusal')
    expect(edit.store.getSnapshot().drawings).toHaveLength(0)
    expect(draftBox(host)?.value).toBe('Hi 뷁 漢')
  }, 60_000)

  it('moves, widens, rewrites and deletes a box typed in this session', async () => {
    const { doc, edit } = await startDoc(await textPdf())
    const host = mountWorkspace(doc)
    pressTextTool(host)
    tap(host, 200, 300)
    typeInto(await waitFor(() => draftBox(host), 'the new box'), 'abc')
    click(host, 'pdf-text-confirm')
    await waitFor(() => boxes(host, 'pending')[0], 'the drawn box')
    const rectOf = () => {
      const d = edit.store.getSnapshot().drawings[0]!.input
      if (d.kind !== 'freetext') throw new Error('not a text box')
      return d.rect
    }
    const first = rectOf()

    // a drag moves it by the drag (PC moveDrawing)
    drag(host, boxes(host)[0]!, 20, 10)
    const moved = rectOf()
    expect(moved[0]).toBeCloseTo(first[0] + 20)
    expect(moved[3]).toBeCloseTo(first[3] - 10)
    expect(edit.store.getSnapshot().drawings).toHaveLength(1)

    // a tap reopens it; the width handle and new text patch the same drawing
    drag(host, boxes(host)[0]!, 0, 0)
    const again = await waitFor(() => draftBox(host), 'the reopened box')
    expect(again.value).toBe('abc')
    const width = moved[2] - moved[0]
    drag(host, q(host, 'pdf-text-box-resize')!, 30, 0)
    typeInto(again, 'abc def')
    click(host, 'pdf-text-confirm')
    await waitFor(() => {
      const d = edit.store.getSnapshot().drawings[0]?.input
      return d?.kind === 'freetext' && d.text === 'abc def'
    }, 'the patch')
    const patched = rectOf()
    expect(edit.store.getSnapshot().drawings).toHaveLength(1)
    expect(patched[0]).toBeCloseTo(moved[0])
    expect(patched[3]).toBeCloseTo(moved[3])
    expect(patched[2] - patched[0]).toBeCloseTo(width + 30)

    // [Delete] removes it; undo brings it back
    drag(host, boxes(host)[0]!, 0, 0)
    await waitFor(() => draftBox(host), 'the reopened box')
    click(host, 'pdf-text-delete')
    expect(edit.store.getSnapshot().drawings).toHaveLength(0)
    expect(draftBox(host)).toBeNull()
    expect(edit.store.undo()).toBe(true)
    expect(edit.store.getSnapshot().drawings).toHaveLength(1)
  }, 60_000)

  it('saves a FreeText annotation that reopens to move, rewrite and delete', async () => {
    const { doc, edit, fake, s } = await startDoc(await textPdf())
    const host = mountWorkspace(doc)
    pressTextTool(host)
    tap(host, 200, 300)
    typeInto(await waitFor(() => draftBox(host), 'the new box'), '저장할 글')
    click(host, 'pdf-text-confirm')
    await waitFor(() => edit.store.getSnapshot().drawings.length === 1, 'the text box')

    const before = edit.getModel()
    expect(await doc.save!(docState(s), false)).toBe(true)
    expect(recorder.requests.at(-1)?.drawings?.[0]).toMatchObject({ kind: 'freetext' })
    const [written] = await savedBoxes(fake.saved[0]!)
    expect(written).toMatchObject({
      text: '저장할 글',
      ours: { font: 'arial', bold: false, fontSize: 14 },
      hasReplies: false,
    })

    // after the reload the saved box is the file's own annotation
    await waitFor(() => edit.getModel() !== before && !edit.store.hasEdits(), 'the reload')
    await waitFor(() => q(host, 'pdf-ink-bar'), 'the edit bar')
    if (!q(host, 'pdf-text-catcher-0')) pressTextTool(host)
    const saved = await waitFor(() => boxes(host, 'saved')[0], 'the saved box')
    expect(saved.dataset.text).toBe('저장할 글')

    // moving only: in place, twice gives one move by the total
    drag(host, saved, 20, 10)
    drag(host, await waitFor(() => boxes(host, 'saved')[0], 'the moved box'), 20, 10)
    const moves = edit.store.getSnapshot().annotMoves ?? []
    expect(moves).toHaveLength(1)
    expect(moves[0]).toMatchObject({ annot: { objNum: written!.objNum, type: 'freetext' } })
    expect(moves[0]!.dx).toBeCloseTo(40)
    expect(moves[0]!.dy).toBeCloseTo(-20)
    // the bitmap no longer draws a moved box: this layer does
    expect(boxes(host, 'saved')[0]!.textContent).toContain('저장할 글')

    // new text rewrites it: one delete and one box under the same key, where it was moved to
    drag(host, boxes(host, 'saved')[0]!, 0, 0)
    typeInto(await waitFor(() => draftBox(host), 'the saved box opened'), '고친 글')
    click(host, 'pdf-text-confirm')
    await waitFor(() => edit.store.getSnapshot().drawings.length === 1, 'the rewrite')
    const snap = edit.store.getSnapshot()
    expect(snap.annotMoves ?? []).toHaveLength(0)
    expect(snap.annotDeletes).toHaveLength(1)
    const key = snap.annotDeletes[0]!.replaceKey
    expect(key).toBeDefined()
    const rewrite = snap.drawings[0]!.input
    expect(rewrite).toMatchObject({ kind: 'freetext', text: '고친 글', replaces: key })
    if (rewrite.kind !== 'freetext') throw new Error('not a text box')
    expect(rewrite.rect[0]).toBeCloseTo(written!.rect[0] + 40)
    expect(rewrite.rect[3]).toBeCloseTo(written!.rect[3] - 20)
    expect(boxes(host, 'saved')).toHaveLength(0)
    expect(boxes(host, 'pending')[0]!.dataset.text).toBe('고친 글')

    const second = edit.getModel()
    expect(await doc.save!(docState(s), false)).toBe(true)
    const after = await savedBoxes(fake.saved[1]!)
    expect(after).toHaveLength(1)
    expect(after[0]).toMatchObject({ text: '고친 글', ours: { font: 'arial' } })
    expect(after[0]!.rect[0]).toBeCloseTo(written!.rect[0] + 40, 1)

    // and [Delete] on the saved box deletes the annotation as a whole
    await waitFor(() => edit.getModel() !== second && !edit.store.hasEdits(), 'the second reload')
    await waitFor(() => q(host, 'pdf-ink-bar'), 'the edit bar')
    if (!q(host, 'pdf-text-catcher-0')) pressTextTool(host)
    drag(host, await waitFor(() => boxes(host, 'saved')[0], 'the saved box'), 0, 0)
    await waitFor(() => draftBox(host), 'the saved box opened')
    click(host, 'pdf-text-delete')
    const deletes = edit.store.getSnapshot().annotDeletes
    expect(deletes).toHaveLength(1)
    expect(deletes[0]!.replaceKey).toBeUndefined()
    expect(deletes[0]!.annot).toMatchObject({ type: 'freetext', objNum: after[0]!.objNum })
  }, 120_000)

  it('keeps quiet about a redrawn box when the handwriting tools already said it for the document', async () => {
    const { doc, edit, toasts } = await startDoc(await otherAppPdf())
    // the eraser or the lasso told this document that other apps' handwriting is redrawn
    expect(takeRedrawNotice(edit.services)).toBe(true)
    const host = mountWorkspace(doc)
    pressTextTool(host)
    const a = await waitFor(() => boxWithText(host, 'Box A'), 'box A')
    drag(host, a, 0, 0)
    typeInto(await waitFor(() => draftBox(host), 'box A opened'), 'Box A2')
    click(host, 'pdf-text-confirm')
    await waitFor(() => edit.store.getSnapshot().drawings.length === 1, 'the rewrite of A')
    expect(toasts.filter((m) => m === ko('pdfInkTextRedrawOthers'))).toHaveLength(0)
  }, 120_000)

  it("redraws other apps' boxes with one notice per document, and only moves or deletes a box with replies", async () => {
    const { doc, edit, toasts } = await startDoc(await otherAppPdf())
    const host = mountWorkspace(doc)
    pressTextTool(host)
    const a = await waitFor(() => boxWithText(host, 'Box A'), 'box A')
    expect(boxes(host, 'saved')).toHaveLength(3)

    drag(host, a, 0, 0)
    const draft = await waitFor(() => draftBox(host), 'box A opened')
    // another app's box opens in its /DA size and color
    expect(q(host, 'pdf-text-size')!.textContent).toBe('12')
    typeInto(draft, 'Box A2')
    click(host, 'pdf-text-confirm')
    await waitFor(() => edit.store.getSnapshot().drawings.length === 1, 'the rewrite of A')
    const notice = ko('pdfInkTextRedrawOthers')
    expect(toasts.filter((m) => m === notice)).toHaveLength(1)
    expect(edit.store.getSnapshot().drawings[0]!.input).toMatchObject({
      kind: 'freetext',
      text: 'Box A2',
      color: [1, 0, 0],
      fontSize: 12,
      authorRaw: 'Someone',
      creationDateRaw: 'D:20200101000000Z',
    })

    // the second one in the same document says nothing more
    drag(host, boxWithText(host, 'Box C')!, 0, 0)
    typeInto(await waitFor(() => draftBox(host), 'box C opened'), 'Box C2')
    click(host, 'pdf-text-confirm')
    await waitFor(() => edit.store.getSnapshot().drawings.length === 2, 'the rewrite of C')
    expect(toasts.filter((m) => m === notice)).toHaveLength(1)

    // a box with a reply: changing its text is refused, said, and nothing changes
    const replied = ko('pdfInkTextReplied')
    drag(host, boxWithText(host, 'Box B')!, 0, 0)
    const b = await waitFor(() => draftBox(host), 'box B opened')
    expect(toasts.at(-1)).toBe(replied)
    typeInto(b, 'Box B2')
    click(host, 'pdf-text-confirm')
    await waitFor(() => draftBox(host) === null, 'box B closed')
    expect(edit.store.getSnapshot().drawings).toHaveLength(2)
    expect(edit.store.getSnapshot().annotDeletes).toHaveLength(2)

    // ... but it moves in place and deletes as a whole
    drag(host, boxWithText(host, 'Box B')!, 30, 0)
    expect(edit.store.getSnapshot().annotMoves).toHaveLength(1)
    drag(host, boxWithText(host, 'Box B')!, 0, 0)
    await waitFor(() => draftBox(host), 'box B opened again')
    click(host, 'pdf-text-delete')
    expect(edit.store.getSnapshot().annotMoves ?? []).toHaveLength(0)
    expect(edit.store.getSnapshot().annotDeletes).toHaveLength(3)
  }, 120_000)

  it('still edits document text in place when the tap is on it', async () => {
    const { doc, edit } = await startDoc(await textPdf())
    const host = mountWorkspace(doc)
    pressTextTool(host)
    tap(host, 60, 95)
    const box = await waitFor(() => draftBox(host), 'the edit box')
    expect(box.dataset.kind).toBe('edit')
    typeInto(box, 'Hello Mobile')
    click(host, 'pdf-text-confirm')
    await waitFor(() => edit.store.getSnapshot().textEdits.length === 1, 'the edit')
    expect(edit.store.getSnapshot().drawings).toHaveLength(0)
  }, 60_000)
})
