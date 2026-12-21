// Page margins and note pages of the mobile handwriting tools (T17, spec S11, S13 "margins",
// "note pages", S16 3·4): [⋯] → Organize pages → Add margin (side, scope, three widths; rotated
// pages grow on the side they are shown on), the unsaved preview (a bigger page box), the saved
// record that lets "Remove margin" work after reopening, the question listing what lies in the
// margin (deleted with the margin as one undo step), no removal where another app changed the
// box, the three note papers, the unsaved note page shown in its place and written on before
// the save (decided 2026-12-21), and the block while redaction marks are pending.
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { act, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFNumber,
  PDFRef,
  PDFString,
  StandardFonts,
} from 'pdf-lib'
import type { MobileClient, MobileDocSession } from '@genoffice/mobile-bridge/transport'
import {
  growPageMargin,
  MARGIN_STEPS as MAIN_MARGIN_STEPS,
  marginAmountForStep as mainMarginAmount,
} from '../../pdf/src/main/page-margin'
import { geomDispSize, pdfToView } from '../../pdf/src/shared/page-geom'
import { savedAnnotsInUse } from '../../pdf/src/renderer/edit-state'
import type { SavedPageAnnots } from '../../pdf/src/shared/saved-annots'
import type { EditorHost } from '../src/renderer/editors/editorKind'
import {
  emptyEditSnapshot,
  startPdfEditDocument,
  type EditSnapshot,
  type PdfEditDocument,
} from '../src/renderer/editors/pdf/edit'
import { createPdfEditStore } from '../src/renderer/editors/pdf/edit/editStore'
import { setEngineAssetLoader } from '../src/renderer/editors/pdf/engine/assets'
import { setSharedPdfEngine } from '../src/renderer/editors/pdf/engine'
import { createInThreadPdfEngine } from '../src/renderer/editors/pdf/engine/inThread'
import {
  countedKinds,
  growMarginOps,
  MARGIN_STEPS,
  marginAmountForStep,
  marginRemovalKind,
  marginTargetPages,
  NOTE_PAPER_KEY,
  planMarginRemoval,
  type PageMarginFacts,
} from '../src/renderer/editors/pdf/features/ink/pageTools/marginPlan'
import { loadSavedMargins } from '../src/renderer/editors/pdf/features/ink/pageTools/marginFacts'
import type { PdfOpenedDocument } from '../src/renderer/editors/pdf/view/model'
import { grownPageGeom, pendingGrowth } from '../src/renderer/editors/pdf/view/pageGrowth'
import { openPdfModel } from '../src/renderer/editors/pdf/view/openPdf'
import { pcUnlockProbe } from '../src/renderer/editors/pdf/view/pcEngineHooks'
import { MobileLocaleProvider } from '../src/renderer/i18n'
import { translateMobile, type MobileStringKey } from '../src/renderer/i18n/strings'

const mobileRequire = createRequire(join(resolve(__dirname, '..'), 'package.json'))
const tk = (key: MobileStringKey, params?: Record<string, string | number>) =>
  translateMobile('ko', key, params)

// ── fixtures ────────────────────────────────────────────────────────────────

async function textPdf(pages: string[], size: [number, number] = [400, 500]): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  for (const text of pages) doc.addPage(size).drawText(text, { x: 40, y: 100, size: 14, font })
  return doc.save({ useObjectStreams: false })
}

/** Two 400×500 pages; the first grown on the right by 200 points with things in its margin. */
async function grownPdf(
  opts: {
    ink?: boolean
    stamp?: boolean
    link?: boolean
    widget?: boolean
    changeBox?: boolean
  } = {},
): Promise<Uint8Array> {
  const doc = await PDFDocument.load(await textPdf(['A', 'B']))
  const page = doc.getPage(0)
  growPageMargin(page, 'right', 200)
  const annots: PDFRef[] = []
  if (opts.ink) {
    annots.push(
      doc.context.register(
        doc.context.obj({
          Type: 'Annot',
          Subtype: 'Ink',
          Rect: [480, 300, 520, 340],
          InkList: [[490, 310, 500, 330, 510, 320]],
          C: [0, 0, 1],
          BS: { W: 2 },
          F: 4,
        }),
      ),
    )
  }
  if (opts.stamp) {
    annots.push(
      doc.context.register(
        doc.context.obj({ Type: 'Annot', Subtype: 'Stamp', Rect: [450, 100, 550, 150], F: 4 }),
      ),
    )
  }
  if (opts.link) {
    annots.push(
      doc.context.register(
        doc.context.obj({
          Type: 'Annot',
          Subtype: 'Link',
          Rect: [460, 200, 540, 220],
          Border: [0, 0, 0],
          A: { S: 'URI', URI: PDFString.of('https://example.com/') },
        }),
      ),
    )
  }
  if (opts.widget) {
    annots.push(
      doc.context.register(
        doc.context.obj({
          Type: 'Annot',
          Subtype: 'Widget',
          FT: 'Sig',
          T: PDFString.of('Signature1'),
          Rect: [450, 300, 550, 340],
          F: 4,
        }),
      ),
    )
  }
  if (annots.length) page.node.set(PDFName.of('Annots'), doc.context.obj(annots))
  if (opts.changeBox) page.node.set(PDFName.of('MediaBox'), doc.context.obj([0, 0, 650, 500]))
  return doc.save({ useObjectStreams: false })
}

async function pageBoxes(bytes: Uint8Array) {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false })
  return doc.getPages().map((p) => {
    const box = p.node.lookup(PDFName.of('MediaBox'), PDFArray)
    const annots = p.node.lookupMaybe(PDFName.of('Annots'), PDFArray)
    const subtypes: string[] = []
    for (let i = 0; i < (annots?.size() ?? 0); i++) {
      const a = annots!.lookup(i, PDFDict)
      subtypes.push(a.lookup(PDFName.of('Subtype'), PDFName).decodeText())
    }
    return {
      mediaBox: box.asArray().map((n) => (n as PDFNumber).asNumber()),
      original: p.node.get(PDFName.of('GenOfficeOriginalBox')) !== undefined,
      subtypes,
    }
  })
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

function fakeClient(fileBytes: Uint8Array) {
  const saved: Uint8Array[] = []
  const client = {
    readFileBytes: async () => ({ bytesBase64: toBase64(fileBytes) }),
    saveFileBytes: async (_sessionId: string, bytesBase64: string) => {
      saved.push(fromBase64(bytesBase64))
      return {}
    },
    saveAsFileBytes: async () => session(),
    recoveryWrite: async () => ({ ok: true }),
    recoveryDiscard: async () => ({ ok: true }),
    shareFile: async () => ({ ok: true }),
  } as unknown as MobileClient
  return { client, saved }
}

const opened: PdfOpenedDocument[] = []
const docs: PdfEditDocument[] = []

async function startDoc(bytes: Uint8Array) {
  const fake = fakeClient(bytes)
  const toasts: string[] = []
  const host: EditorHost = {
    client: fake.client,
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
  const doc = startPdfEditDocument(host, model, { session: session(), unlockProbe: pcUnlockProbe })
  docs.push(doc)
  return { doc, edit: doc.editSession, fake, toasts }
}

const roots: { root: Root; host: HTMLElement }[] = []

function mountWorkspace(doc: PdfEditDocument): HTMLElement {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  roots.push({ root, host })
  const Workspace = doc.Workspace
  function Harness() {
    const [mode, setMode] = useState<'view' | 'edit'>('edit')
    return (
      <MobileLocaleProvider lang="ko">
        <Workspace
          frame={{
            docTitle: 'sample.pdf',
            docFormat: 'pdf',
            saveState: 'saved',
            mode,
            canEdit: true,
            aiEnabled: false,
            noticeBanner: null,
            onBack: () => {},
            onEnterEdit: () => setMode('edit'),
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
      </MobileLocaleProvider>
    )
  }
  act(() => root.render(<Harness />))
  return host
}

const q = (testId: string) => document.querySelector<HTMLElement>(`[data-testid="${testId}"]`)
const click = (testId: string) => act(() => q(testId)!.click())

function openOrganizer() {
  click('editor-more-btn')
  click('editor-more-pdfEdit-pages')
}

async function settle(until: () => boolean, rounds = 300) {
  for (let i = 0; i < rounds && !until(); i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 5))
    })
  }
  expect(until()).toBe(true)
}

/** Original page indices of the shown pages, top to bottom. */
function shownPages(): string[] {
  return [...document.querySelectorAll<HTMLElement>('.m-pdf-page')]
    .sort((a, b) => parseFloat(a.style.top) - parseFloat(b.style.top))
    .map((p) => p.dataset.page!)
}

const pageEl = (page: number) =>
  document.querySelector<HTMLElement>(`.m-pdf-page[data-page="${page}"]`)!

function insertNote(paper: 'blank' | 'lined' | 'grid') {
  openOrganizer()
  click('pdf-pages-note')
  click(`pdf-ink-note-paper-${paper}`)
  click('pdf-ink-note-insert')
}

/** Presses a bar entry, unfolding the phone bar when it is in the folded row. */
function pressTool(testId: string) {
  if (!q(testId)) click('pdf-ink-expand')
  click(testId)
}

/** Turns the pen on with slot `index`. */
const choosePreset = (index: number) => pressTool(`pdf-ink-preset-${index}`)

/** `n` steps from `a` to `b`, both ends included. */
function line(a: [number, number], b: [number, number], n = 20): [number, number][] {
  return Array.from({ length: n + 1 }, (_, i): [number, number] => [
    a[0] + ((b[0] - a[0]) * i) / n,
    a[1] + ((b[1] - a[1]) * i) / n,
  ])
}

/** A pen press through `points`; `sideButton` holds the pen's eraser button the whole time. */
function penStroke(el: Element, points: [number, number][], sideButton = false, id = 7) {
  const send = (type: string, [x, y]: [number, number]) =>
    act(() => {
      el.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          cancelable: true,
          pointerId: id,
          pointerType: 'pen',
          clientX: x,
          clientY: y,
          pressure: 0.5,
          button: type === 'pointermove' ? -1 : sideButton ? 2 : 0,
          buttons: type === 'pointerup' ? 0 : sideButton ? 2 : 1,
        }),
      )
    })
  send('pointerdown', points[0]!)
  for (const p of points.slice(1)) send('pointermove', p)
  send('pointerup', points.at(-1)!)
}

/** The pen layers paint on 2D canvases: give those a context that does nothing. */
function inkCanvases() {
  const noop = new Proxy({}, { get: (_t, key) => (key === 'canvas' ? undefined : () => {}) })
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
    this: HTMLCanvasElement,
  ) {
    return this.classList.contains('m-pdf-ink-canvas') ? noop : null
  } as never)
}

function pageBoxSize(host: HTMLElement, page: number) {
  const el = host.querySelector<HTMLElement>(`.m-pdf-page[data-page="${page}"]`)!
  return { width: parseFloat(el.style.width), height: parseFloat(el.style.height) }
}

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
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  Object.defineProperty(window, 'innerWidth', { value: 390, configurable: true })
  window.localStorage.removeItem(NOTE_PAPER_KEY)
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

// ── the plan (no screen) ────────────────────────────────────────────────────

const store = (pages: number) =>
  createPdfEditStore({
    context: (s) => ({
      readOnly: false,
      pageCount: pages + s.blankPages.length,
      deleted: s.deleted,
      claimedImages: new Set(),
      fieldNames: new Set(),
      radioGroups: new Set(),
      savedAnnotsInUse: savedAnnotsInUse(s),
    }),
  })

describe('margin widths and the grown page geometry', () => {
  it('computes the same widths as the save code (page-margin.ts)', () => {
    expect([...MARGIN_STEPS]).toEqual([...MAIN_MARGIN_STEPS])
    for (const step of MARGIN_STEPS) {
      for (const side of ['right', 'bottom'] as const) {
        for (const shown of [
          { width: 400, height: 500 },
          { width: 595.28, height: 841.89 },
          { width: 0.01, height: 30000 },
        ]) {
          expect(marginAmountForStep(step, side, shown)).toBe(mainMarginAmount(step, side, shown))
        }
      }
    }
  })

  it('grows the box the save grows, on the shown side, keeping every point in place', async () => {
    for (const rot of [0, 90, 180, 270] as const) {
      for (const side of ['right', 'bottom'] as const) {
        const doc = await PDFDocument.create()
        const page = doc.addPage([400, 500])
        page.setMediaBox(10, 20, 400, 500)
        page.setRotation({ type: 'degrees', angle: rot } as never)
        growPageMargin(page, side, 50)
        const grownBox = page.node
          .lookup(PDFName.of('MediaBox'), PDFArray)
          .asArray()
          .map((n) => (n as PDFNumber).asNumber())
        const geom = { pw: 400, ph: 500, rot, x0: 10, y0: 20, userUnit: 1 }
        const grown = grownPageGeom(geom, { side, amount: 50 })
        expect(
          [grown.x0, grown.y0, grown.x0! + grown.pw, grown.y0! + grown.ph],
          `${rot} ${side}`,
        ).toEqual(grownBox)
        // the original content keeps its place on screen
        expect(pdfToView(grown, 100, 200)).toEqual(pdfToView(geom, 100, 200))
        // the shown width (right) or height (bottom) is the one that grew
        const was = geomDispSize(geom)
        const now = geomDispSize(grown)
        expect(now).toEqual(
          side === 'right'
            ? { width: was.width + 50, height: was.height }
            : { width: was.width, height: was.height + 50 },
        )
      }
    }
  })

  it('keeps only pending grows for the preview', () => {
    expect(pendingGrowth(undefined)).toBeUndefined()
    expect(
      pendingGrowth(
        new Map([
          [0, { pageIndex: 0, side: 'right' as const, amount: 40 }],
          [1, { pageIndex: 1, remove: true as const }],
        ]),
      ),
    ).toEqual(new Map([[0, { side: 'right', amount: 40 }]]))
  })
})

describe('margin ops', () => {
  const geomOf = (rotations: Map<number, number>) => (p: number) => ({
    pw: 400,
    ph: 500,
    rot: rotations.get(p) ?? 0,
    x0: 0,
    y0: 0,
    userUnit: 1,
  })

  it('grows the current page or every page of the document, leaving blank pages out', () => {
    expect(marginTargetPages('current', 1, [0, 1, 2], 3)).toEqual([1])
    expect(marginTargetPages('all', 1, [2, 0, 3], 3)).toEqual([2, 0])
    expect(marginTargetPages('current', 3, [0, 3], 3)).toEqual([])
    expect(marginTargetPages('current', null, [0], 1)).toEqual([])
    expect(growMarginOps([0, 1], 'bottom', 0.25, geomOf(new Map()))).toEqual([
      { op: 'setPageMargin', margin: { pageIndex: 0, side: 'bottom', amount: 125 } },
      { op: 'setPageMargin', margin: { pageIndex: 1, side: 'bottom', amount: 125 } },
    ])
  })

  it('takes the shown size of a turned page (its pending rotation)', () => {
    expect(growMarginOps([0], 'right', 0.5, geomOf(new Map([[0, 90]])))).toEqual([
      { op: 'setPageMargin', margin: { pageIndex: 0, side: 'right', amount: 250 } },
    ])
  })

  const facts = (saved: SavedPageAnnots | null, extra: Partial<PageMarginFacts> = {}) =>
    ({ saved, markups: [], notes: [], ...extra }) as PageMarginFacts

  const savedPage = (over: Partial<SavedPageAnnots> = {}): SavedPageAnnots => ({
    pageIndex: 0,
    annots: [],
    originalBox: { mediaBox: [0, 0, 400, 500], cropBox: null, expanded: [0, 0, 600, 500] },
    marginBoxChanged: false,
    marginAnnots: [],
    ...over,
  })

  it('takes back an unsaved grow with the drawings left in its margin', () => {
    const s = store(2)
    s.dispatch([{ op: 'setPageMargin', margin: { pageIndex: 0, side: 'right', amount: 200 } }])
    s.dispatch([
      {
        op: 'addDrawing',
        drawing: {
          kind: 'ink',
          pageIndex: 0,
          color: [0, 0, 0],
          width: 2,
          paths: [[450, 100, 470, 120]],
        },
      },
      {
        op: 'addDrawing',
        drawing: { kind: 'rect', pageIndex: 0, color: [0, 0, 0], width: 1, rect: [10, 10, 50, 50] },
      },
      {
        op: 'addDrawing',
        drawing: { kind: 'note', pageIndex: 0, color: [1, 1, 0], at: [500, 300], contents: 'x' },
      },
    ])
    const edits = s.getSnapshot()
    const [inMargin, onPage, note] = edits.drawings
    const plan = planMarginRemoval(
      [0, 1],
      edits,
      () => facts(null),
      () => [0, 0, 400, 500],
    )
    expect(plan.pages).toEqual([0])
    expect(plan.ops).toEqual([
      { op: 'removeDrawing', id: inMargin!.id },
      { op: 'removeDrawing', id: note!.id },
      { op: 'clearPageMargin', pageIndex: 0 },
    ])
    expect(onPage).toBeDefined()
    expect([...plan.counts]).toEqual([
      ['pen', 1],
      ['note', 1],
    ])
    // one undo step brings the margin and its drawings back
    s.dispatch([...plan.ops])
    expect(s.getSnapshot().margins?.size ?? 0).toBe(0)
    expect(s.getSnapshot().drawings).toHaveLength(1)
    s.undo()
    expect(s.getSnapshot().margins?.get(0)).toEqual({ pageIndex: 0, side: 'right', amount: 200 })
    expect(s.getSnapshot().drawings).toHaveLength(3)
  })

  it('removes a saved margin with the saved annotations in it; others block it', () => {
    const edits: EditSnapshot = emptyEditSnapshot()
    const ink = {
      type: 'ink' as const,
      pageIndex: 0,
      objNum: 12,
      rect: [480, 300, 520, 340] as [number, number, number, number],
      hasReplies: false,
      signature: false,
      paths: [[490, 310, 510, 320]],
      color: [0, 0, 1] as [number, number, number],
      width: 2,
      tool: 'ballpoint' as const,
      ours: false,
      inkHighlight: false,
    }
    const note = {
      pageIndex: 0,
      objNum: 13,
      type: 'note' as const,
      rect: [500, 400, 520, 420] as [number, number, number, number],
      color: null,
      author: '',
      contents: 'hello',
      timeMs: null,
      inReplyTo: null,
    }
    const read = savedPage({
      annots: [ink],
      marginAnnots: [
        { objNum: 12, subtype: 'Ink', rect: ink.rect },
        { objNum: 13, subtype: 'Text', rect: note.rect },
      ],
    })
    const plan = planMarginRemoval(
      [0],
      edits,
      () => facts(read, { notes: [note] }),
      () => [0, 0, 600, 500],
    )
    expect(plan.ops).toEqual([
      {
        op: 'deleteSavedAnnot',
        annot: { pageIndex: 0, objNum: 12, type: 'ink', rect: [480, 300, 520, 340] },
      },
      { op: 'deleteSavedAnnot', annot: note },
      { op: 'setPageMargin', margin: { pageIndex: 0, remove: true } },
    ])
    expect([...plan.counts]).toEqual([
      ['pen', 1],
      ['note', 1],
    ])
    expect(plan.blocked.size).toBe(0)

    // a picture signature, a link, another app's annotation and a pen the edit read did not
    // list go with the margin too (spec S11), in one batch: one undo step
    const others = savedPage({
      marginAnnots: [
        { objNum: 20, subtype: 'Stamp', rect: [450, 100, 550, 150] },
        { objNum: 21, subtype: 'Link', rect: [460, 200, 540, 220] },
        { objNum: 22, subtype: 'FileAttachment', rect: [470, 230, 490, 250] },
        { objNum: 23, subtype: 'Ink', rect: [480, 260, 500, 280] },
      ],
    })
    const taken = planMarginRemoval(
      [0],
      edits,
      () => facts(others),
      () => [0, 0, 600, 500],
    )
    expect(taken.ops).toEqual([
      {
        op: 'deleteSavedAnnot',
        annot: { pageIndex: 0, objNum: 20, type: 'stamp', rect: [450, 100, 550, 150] },
      },
      {
        op: 'deleteSavedAnnot',
        annot: { pageIndex: 0, objNum: 21, type: 'link', rect: [460, 200, 540, 220] },
      },
      {
        op: 'deleteSavedAnnot',
        annot: { pageIndex: 0, objNum: 22, type: 'fileattachment', rect: [470, 230, 490, 250] },
      },
      {
        op: 'deleteSavedAnnot',
        annot: { pageIndex: 0, objNum: 23, type: 'ink', rect: [480, 260, 500, 280] },
      },
      { op: 'setPageMargin', margin: { pageIndex: 0, remove: true } },
    ])
    expect(countedKinds(taken.counts)).toEqual([
      { kind: 'pen', n: 1 },
      { kind: 'signature', n: 1 },
      { kind: 'link', n: 1 },
      { kind: 'other', n: 1 },
    ])
    expect(taken.blocked.size).toBe(0)
    const s = store(1)
    s.dispatch([...taken.ops])
    expect(s.getSnapshot().annotDeletes.map((d) => d.annot.type)).toEqual([
      'stamp',
      'link',
      'fileattachment',
      'ink',
    ])
    expect(s.getSnapshot().margins?.get(0)).toEqual({ pageIndex: 0, remove: true })
    s.undo()
    expect(s.getSnapshot().annotDeletes).toEqual([])
    expect(s.getSnapshot().margins?.size ?? 0).toBe(0)

    // a form field (a signature field too) is not an annotation the save deletes, and an
    // annotation without an object number cannot be addressed: the margin stays
    const blocked = planMarginRemoval(
      [0],
      edits,
      () =>
        facts(
          savedPage({
            marginAnnots: [
              { objNum: 20, subtype: 'Stamp', rect: [450, 100, 550, 150] },
              { objNum: 30, subtype: 'Widget', rect: [450, 300, 550, 340] },
              { objNum: null, subtype: 'Stamp', rect: [450, 400, 550, 440] },
            ],
          }),
        ),
      () => [0, 0, 600, 500],
    )
    expect(countedKinds(blocked.blocked)).toEqual([
      { kind: 'signature', n: 1 },
      { kind: 'formField', n: 1 },
    ])
  })

  it('does not offer removal where another app changed the box, or twice', () => {
    const read: SavedPageAnnots = {
      pageIndex: 0,
      annots: [],
      originalBox: { mediaBox: [0, 0, 400, 500], cropBox: null, expanded: [0, 0, 600, 500] },
      marginBoxChanged: true,
      marginAnnots: [],
    }
    expect(marginRemovalKind(0, emptyEditSnapshot(), read)).toBeNull()
    expect(
      planMarginRemoval(
        [0],
        emptyEditSnapshot(),
        () => facts(read),
        () => [0, 0, 650, 500],
      ).ops,
    ).toEqual([])
    const pendingRemove = {
      ...emptyEditSnapshot(),
      margins: new Map([[0, { pageIndex: 0, remove: true as const }]]),
    }
    expect(marginRemovalKind(0, pendingRemove, { ...read, marginBoxChanged: false })).toBeNull()
  })

  it('leaves a saved annotation moved back onto the page and frees a moved one before deleting it', () => {
    const s = store(1)
    const annot = {
      pageIndex: 0,
      objNum: 12,
      type: 'ink' as const,
      rect: [480, 300, 520, 340] as [number, number, number, number],
    }
    s.dispatch([{ op: 'moveSavedAnnot', annot, dx: -200, dy: 0 }])
    const ink = {
      ...annot,
      hasReplies: false,
      signature: false,
      paths: [[490, 310]],
      color: [0, 0, 0] as [number, number, number],
      width: 1,
      tool: 'ballpoint' as const,
      ours: false,
      inkHighlight: false,
    }
    const read: SavedPageAnnots = {
      pageIndex: 0,
      annots: [ink],
      originalBox: { mediaBox: [0, 0, 400, 500], cropBox: null, expanded: [0, 0, 600, 500] },
      marginBoxChanged: false,
      marginAnnots: [{ objNum: 12, subtype: 'Ink', rect: annot.rect }],
    }
    const back = planMarginRemoval(
      [0],
      s.getSnapshot(),
      () => facts(read),
      () => [0, 0, 600, 500],
    )
    expect(back.ops).toEqual([{ op: 'setPageMargin', margin: { pageIndex: 0, remove: true } }])

    const s2 = store(1)
    s2.dispatch([{ op: 'moveSavedAnnot', annot, dx: 20, dy: 0 }])
    const still = planMarginRemoval(
      [0],
      s2.getSnapshot(),
      () => facts(read),
      () => [0, 0, 600, 500],
    )
    expect(still.ops.map((o) => o.op)).toEqual([
      'clearSavedAnnotMove',
      'deleteSavedAnnot',
      'setPageMargin',
    ])
    expect(s2.dispatch([...still.ops]).failures).toEqual([])
  })
})

// ── the sheets ──────────────────────────────────────────────────────────────

describe('add margin', () => {
  it('grows the chosen pages, shows the bigger page at once, and saves the record', async () => {
    const { doc, edit, fake, toasts } = await startDoc(await textPdf(['A', 'B']))
    const host = mountWorkspace(doc)
    const before = pageBoxSize(host, 0)
    openOrganizer()
    click('pdf-pages-margin')
    expect(q('pdf-pages-sheet')).toBeNull()
    expect(q('pdf-ink-margin-sheet')).not.toBeNull()
    // right, this page, medium are the first choices
    expect(q('pdf-ink-margin-side-right')?.getAttribute('aria-checked')).toBe('true')
    expect(q('pdf-ink-margin-scope-current')?.getAttribute('aria-checked')).toBe('true')
    expect(q('pdf-ink-margin-step-0.5')?.getAttribute('aria-checked')).toBe('true')
    expect(q('pdf-ink-margin-remove')).toBeNull()
    click('pdf-ink-margin-apply')
    expect(q('pdf-ink-margin-sheet')).toBeNull()
    expect([...(edit.store.getSnapshot().margins ?? [])]).toEqual([
      [0, { pageIndex: 0, side: 'right', amount: 200 }],
    ])
    // the unsaved preview: the page box is wider by the margin, the next page is not
    const after = pageBoxSize(host, 0)
    expect(after.width / before.width).toBeCloseTo(1.5, 5)
    expect(after.height).toBeCloseTo(before.height, 5)
    expect(pageBoxSize(host, 1).width).toBeCloseTo(before.width, 5)
    expect(q('pdf-ink-margin-edge-0')).not.toBeNull()

    await act(async () => {
      expect(await edit.services.saveNow(), toasts.join('\n')).toBe(true)
    })
    const boxes = await pageBoxes(fake.saved.at(-1)!)
    expect(boxes[0]).toMatchObject({ mediaBox: [0, 0, 600, 500], original: true })
    expect(boxes[1]).toMatchObject({ mediaBox: [0, 0, 400, 500], original: false })
  }, 60_000)

  it('grows every page at the bottom by the wide step, turned pages on their shown bottom', async () => {
    const { doc, edit } = await startDoc(await textPdf(['A', 'B']))
    mountWorkspace(doc)
    openOrganizer()
    click('pdf-pages-pick-1')
    click('pdf-pages-rotate')
    click('pdf-pages-margin')
    click('pdf-ink-margin-side-bottom')
    click('pdf-ink-margin-scope-all')
    click('pdf-ink-margin-step-1')
    click('pdf-ink-margin-apply')
    expect([...(edit.store.getSnapshot().margins ?? [])]).toEqual([
      [0, { pageIndex: 0, side: 'bottom', amount: 500 }],
      // turned a quarter: 400 points tall as shown
      [1, { pageIndex: 1, side: 'bottom', amount: 400 }],
    ])
  }, 60_000)

  it('is blocked while redaction marks are pending', async () => {
    const { doc, edit, toasts } = await startDoc(await textPdf(['A']))
    mountWorkspace(doc)
    openOrganizer()
    act(() => edit.services.setPendingRedactions(1))
    click('pdf-pages-margin')
    expect(q('pdf-ink-margin-sheet')).toBeNull()
    expect(toasts.at(-1)).toBe(tk('pdfRedactStructureBlocked'))
    // the frame refuses the op itself too
    expect(
      edit.services.dispatch([
        { op: 'setPageMargin', margin: { pageIndex: 0, side: 'right', amount: 10 } },
      ]).failures,
    ).toHaveLength(1)
    expect(edit.store.getSnapshot().margins?.size ?? 0).toBe(0)
  }, 60_000)
})

describe('remove margin', () => {
  it('after reopening, lists what is in the margin and deletes it with the margin as one step', async () => {
    const { doc, edit, fake, toasts } = await startDoc(await grownPdf({ ink: true }))
    mountWorkspace(doc)
    openOrganizer()
    click('pdf-pages-margin')
    await settle(() => q('pdf-ink-margin-remove') !== null)
    click('pdf-ink-margin-remove')
    await settle(() => q('pdf-ink-margin-remove-dialog') !== null)
    expect(q('pdf-ink-margin-remove-message')?.textContent).toBe(
      tk('pdfInkPagesRemoveAsk', { list: tk('pdfInkPagesCountPen', { n: 1 }) }),
    )
    // the confirm is the one filled button, cancel a text button
    expect(q('pdf-ink-margin-remove-confirm')?.className).toContain('mobile-btn-primary')
    expect(q('pdf-ink-margin-remove-cancel')?.className).not.toContain('mobile-btn-primary')
    click('pdf-ink-margin-remove-confirm')
    expect(q('pdf-ink-margin-remove-dialog')).toBeNull()
    const snap = edit.store.getSnapshot()
    expect(snap.annotDeletes.map((d) => d.annot.type)).toEqual(['ink'])
    expect(snap.margins?.get(0)).toEqual({ pageIndex: 0, remove: true })
    expect(q('pdf-ink-margin-cover-0')).not.toBeNull()

    act(() => void edit.store.undo())
    expect(edit.store.getSnapshot().annotDeletes).toEqual([])
    expect(edit.store.getSnapshot().margins?.size ?? 0).toBe(0)
    act(() => void edit.store.redo())

    await act(async () => {
      expect(await edit.services.saveNow(), toasts.join('\n')).toBe(true)
    })
    const boxes = await pageBoxes(fake.saved.at(-1)!)
    expect(boxes[0]).toEqual({ mediaBox: [0, 0, 400, 500], original: false, subtypes: [] })
  }, 60_000)

  it('asks nothing when the margin is empty, and refuses what it cannot delete', async () => {
    const empty = await startDoc(await grownPdf())
    mountWorkspace(empty.doc)
    openOrganizer()
    click('pdf-pages-margin')
    await settle(() => q('pdf-ink-margin-remove') !== null)
    click('pdf-ink-margin-remove')
    await settle(() => empty.edit.store.getSnapshot().margins?.size === 1)
    expect(q('pdf-ink-margin-remove-dialog')).toBeNull()
    expect(empty.edit.store.getSnapshot().margins?.get(0)).toEqual({ pageIndex: 0, remove: true })
    for (const { root, host } of roots.splice(0)) {
      act(() => root.unmount())
      host.remove()
    }

    // a form field in the margin (here a signature field) is not deleted: the margin stays
    const field = await startDoc(await grownPdf({ widget: true }))
    mountWorkspace(field.doc)
    openOrganizer()
    click('pdf-pages-margin')
    await settle(() => q('pdf-ink-margin-remove') !== null)
    click('pdf-ink-margin-remove')
    await settle(() => field.toasts.length > 0)
    expect(field.toasts.at(-1)).toBe(
      tk('pdfInkPagesRemoveBlocked', { list: tk('pdfInkPagesCountFormField', { n: 1 }) }),
    )
    expect(q('pdf-ink-margin-remove-dialog')).toBeNull()
    expect(field.edit.store.getSnapshot().margins?.size ?? 0).toBe(0)
    expect(field.edit.store.getSnapshot().annotDeletes).toEqual([])
  }, 60_000)

  it('lists a picture signature and a link in the margin and deletes them with it', async () => {
    const { doc, edit, fake, toasts } = await startDoc(
      await grownPdf({ ink: true, stamp: true, link: true }),
    )
    mountWorkspace(doc)
    openOrganizer()
    click('pdf-pages-margin')
    await settle(() => q('pdf-ink-margin-remove') !== null)
    click('pdf-ink-margin-remove')
    await settle(() => q('pdf-ink-margin-remove-dialog') !== null)
    const list = [
      tk('pdfInkPagesCountPen', { n: 1 }),
      tk('pdfInkPagesCountSignature', { n: 1 }),
      tk('pdfInkPagesCountLink', { n: 1 }),
    ].join(tk('pdfInkPagesListJoin'))
    expect(q('pdf-ink-margin-remove-message')?.textContent).toBe(
      tk('pdfInkPagesRemoveAsk', { list }),
    )

    // cancel changes nothing
    click('pdf-ink-margin-remove-cancel')
    expect(q('pdf-ink-margin-remove-dialog')).toBeNull()
    expect(edit.store.getSnapshot().annotDeletes).toEqual([])
    expect(edit.store.getSnapshot().margins?.size ?? 0).toBe(0)

    click('pdf-ink-margin-remove')
    await settle(() => q('pdf-ink-margin-remove-dialog') !== null)
    click('pdf-ink-margin-remove-confirm')
    const snap = edit.store.getSnapshot()
    expect(snap.annotDeletes.map((d) => d.annot.type)).toEqual(['ink', 'stamp', 'link'])
    expect(snap.margins?.get(0)).toEqual({ pageIndex: 0, remove: true })

    // one undo takes back the deletes and the margin together
    act(() => void edit.store.undo())
    expect(edit.store.getSnapshot().annotDeletes).toEqual([])
    expect(edit.store.getSnapshot().margins?.size ?? 0).toBe(0)
    act(() => void edit.store.redo())

    await act(async () => {
      expect(await edit.services.saveNow(), toasts.join('\n')).toBe(true)
    })
    const boxes = await pageBoxes(fake.saved.at(-1)!)
    expect(boxes[0]).toEqual({ mediaBox: [0, 0, 400, 500], original: false, subtypes: [] })
  }, 60_000)

  it('hides the removal where another app changed the page size', async () => {
    const { doc, edit } = await startDoc(await grownPdf({ changeBox: true }))
    mountWorkspace(doc)
    openOrganizer()
    click('pdf-pages-margin')
    // the file's read (the sheet started it) has come back: the entry stays hidden
    await act(async () => {
      const read = await loadSavedMargins(edit.services, edit.getModel())
      expect(read.get(0)?.marginBoxChanged).toBe(true)
    })
    expect(q('pdf-ink-margin-sheet')).not.toBeNull()
    expect(q('pdf-ink-margin-remove')).toBeNull()
  }, 60_000)
})

describe('note pages', () => {
  it('inserts a page of the picked paper after the current page, sized like it', async () => {
    const { doc, edit, toasts } = await startDoc(await textPdf(['A', 'B']))
    mountWorkspace(doc)
    openOrganizer()
    click('pdf-pages-note')
    expect(q('pdf-ink-note-sheet')).not.toBeNull()
    // lined the first time
    expect(q('pdf-ink-note-paper-lined')?.getAttribute('aria-checked')).toBe('true')
    expect(q('pdf-ink-note-where')?.textContent).toBe(tk('pdfInkPagesNoteWhere', { n: 1 }))
    click('pdf-ink-note-paper-grid')
    click('pdf-ink-note-insert')
    expect(q('pdf-ink-note-sheet')).toBeNull()
    const snap = edit.store.getSnapshot()
    expect(snap.blankPages.map((b) => b.input)).toEqual([
      { pageIndex: 2, width: 400, height: 500, paper: 'grid' },
    ])
    expect(snap.order).toEqual([0, 2, 1])
    // no "save to write on it": the page shows at once, in its place, with its paper
    expect(toasts).toEqual([])
    expect(shownPages()).toEqual(['0', '2', '1'])
    const note = pageEl(2)
    expect(note.dataset.pending).toBe('true')
    expect(note.querySelector<HTMLElement>('[data-testid="pdf-note-paper"]')?.dataset.paper).toBe(
      'grid',
    )
    expect(note.querySelectorAll('line').length).toBeGreaterThan(0)
    expect(pageBoxSize(document.body, 2)).toEqual(pageBoxSize(document.body, 0))
    // remembered on this device
    openOrganizer()
    click('pdf-pages-note')
    expect(q('pdf-ink-note-paper-grid')?.getAttribute('aria-checked')).toBe('true')
    click('pdf-ink-note-paper-blank')
    click('pdf-ink-note-insert')
    expect(edit.store.getSnapshot().blankPages.map((b) => b.input.paper)).toEqual(['grid', 'blank'])
    // the second one went after the current page too, before the first one
    expect(shownPages()).toEqual(['0', '3', '2', '1'])
    expect(pageEl(3).querySelector('[data-testid="pdf-note-paper"] svg')).toBeNull()
  }, 60_000)

  it('is written on with the pen before the save, and the save puts the Ink on that page', async () => {
    inkCanvases()
    const { doc, edit, fake, toasts } = await startDoc(await textPdf(['A', 'B']))
    mountWorkspace(doc)
    insertNote('lined')
    expect(shownPages()).toEqual(['0', '2', '1'])
    choosePreset(2)
    const layer = q('pdf-ink-write-layer-2')!
    expect(layer).not.toBeNull()
    penStroke(layer, [
      [40, 60],
      [90, 80],
      [140, 55],
      [190, 85],
    ])
    const drawings = edit.store.getSnapshot().drawings.map((d) => d.input)
    expect(drawings).toHaveLength(1)
    expect(drawings[0]).toMatchObject({ kind: 'ink', pageIndex: 2 })
    await act(async () => {
      expect(await edit.services.saveNow(), toasts.join('\n')).toBe(true)
    })
    // the note page is the second page of the file, with its lines and the Ink on it
    const boxes = await pageBoxes(fake.saved.at(-1)!)
    expect(boxes.map((b) => b.subtypes)).toEqual([[], ['Ink'], []])
    expect(boxes[1]!.mediaBox).toEqual([0, 0, 400, 500])
    const saved = await PDFDocument.load(fake.saved.at(-1)!, { updateMetadata: false })
    const ink = saved.getPage(1).node.lookup(PDFName.of('Annots'), PDFArray).lookup(0, PDFDict)
    const rect = ink.lookup(PDFName.of('Rect'), PDFArray).asArray()
    // written near the top of the page (PDF y up): the stroke stayed where it was drawn
    expect((rect[3] as PDFNumber).asNumber()).toBeGreaterThan(300)
    // after the reload the page is an ordinary page of the file
    await settle(() => !document.querySelector('.m-pdf-page[data-pending]'))
    expect(shownPages()).toEqual(['0', '1', '2'])
  }, 60_000)

  it('takes the eraser, the pen’s side button and the lasso like any page', async () => {
    const { doc, edit } = await startDoc(await textPdf(['A', 'B']))
    mountWorkspace(doc)
    insertNote('grid')
    const drawings = () => edit.store.getSnapshot().drawings
    const writeTwo = () => {
      choosePreset(2)
      const layer = q('pdf-ink-write-layer-2')!
      penStroke(layer, line([40, 60], [240, 60]), false, 1)
      penStroke(layer, line([40, 160], [240, 160]), false, 2)
      expect(drawings().map((d) => d.input.pageIndex)).toEqual([2, 2])
    }
    writeTwo()
    // the eraser tool on the note page takes the first stroke
    pressTool('pdf-tool-eraser')
    const eraser = q('pdf-ink-erase-layer-2')!
    expect(eraser).not.toBeNull()
    penStroke(eraser, line([140, 30], [140, 100]), false, 3)
    expect(drawings()).toHaveLength(1)
    act(() => void edit.store.undo())
    expect(drawings()).toHaveLength(2)
    // the pen with its side button held erases there too, then writes again
    choosePreset(2)
    const layer = q('pdf-ink-write-layer-2')!
    penStroke(layer, line([140, 130], [140, 190]), true, 4)
    await settle(() => drawings().length === 1)
    penStroke(layer, line([40, 260], [240, 260]), false, 5)
    expect(drawings()).toHaveLength(2)
    // the lasso picks strokes of the note page
    pressTool('pdf-tool-lasso')
    const lasso = q('pdf-ink-lasso-layer-2')!
    expect(lasso).not.toBeNull()
    const loop: [number, number][] = [
      [20, 20],
      [300, 20],
      [300, 300],
      [20, 300],
      [20, 20],
    ]
    penStroke(
      lasso,
      loop.flatMap((pt, i) => (i === 0 ? [pt] : line(loop[i - 1]!, pt, 8).slice(1))),
      false,
      6,
    )
    expect(q('pdf-ink-lasso-frame-2')).not.toBeNull()
  }, 90_000)

  it('moves and deletes like any page in the organizer, and undo takes it away', async () => {
    // a tablet keeps the page indicator while editing
    Object.defineProperty(window, 'innerWidth', { value: 1000, configurable: true })
    const { doc, edit } = await startDoc(await textPdf(['A', 'B', 'C']))
    mountWorkspace(doc)
    insertNote('grid')
    expect(shownPages()).toEqual(['0', '3', '1', '2'])
    // the page indicator counts the shown pages
    expect(q('pdf-page-chip')?.textContent).toBe('1 / 4')
    // no page says it moved: each shows where it will be
    expect(document.querySelector('[data-testid^="pdf-pages-moved-"]')).toBeNull()
    act(() => {
      edit.services.dispatch([{ op: 'setPageOrder', order: [0, 1, 2, 3] }])
    })
    expect(shownPages()).toEqual(['0', '1', '2', '3'])
    expect(document.querySelector('[data-testid^="pdf-pages-moved-"]')).toBeNull()
    act(() => {
      edit.services.dispatch([{ op: 'setPageOrder', order: [3, 0, 1, 2] }])
    })
    expect(shownPages()).toEqual(['3', '0', '1', '2'])
    act(() => {
      edit.services.dispatch([{ op: 'deletePage', pageIndex: 3 }])
    })
    expect(shownPages()).toEqual(['0', '1', '2'])
    act(() => void edit.store.undo())
    expect(shownPages()).toEqual(['3', '0', '1', '2'])
    act(() => void edit.store.undo())
    act(() => void edit.store.undo())
    expect(shownPages()).toEqual(['0', '3', '1', '2'])
    act(() => void edit.store.undo())
    expect(edit.store.getSnapshot().blankPages).toEqual([])
    expect(shownPages()).toEqual(['0', '1', '2'])
    expect(document.querySelector('.m-pdf-page[data-pending]')).toBeNull()
  }, 60_000)

  it('takes the size of a page with a pending margin, and every paper reaches the save', async () => {
    const { doc, edit, fake, toasts } = await startDoc(await textPdf(['A']))
    mountWorkspace(doc)
    openOrganizer()
    click('pdf-pages-margin')
    click('pdf-ink-margin-apply')
    for (const paper of ['lined', 'blank'] as const) {
      openOrganizer()
      click('pdf-pages-note')
      click(`pdf-ink-note-paper-${paper}`)
      click('pdf-ink-note-insert')
    }
    expect(edit.store.getSnapshot().blankPages.map((b) => b.input)).toEqual([
      { pageIndex: 1, width: 600, height: 500, paper: 'lined' },
      { pageIndex: 2, width: 600, height: 500, paper: 'blank' },
    ])
    await act(async () => {
      expect(await edit.services.saveNow(), toasts.join('\n')).toBe(true)
    })
    const boxes = await pageBoxes(fake.saved.at(-1)!)
    expect(boxes.map((b) => b.mediaBox)).toEqual([
      [0, 0, 600, 500],
      [0, 0, 600, 500],
      [0, 0, 600, 500],
    ])
  }, 60_000)

  it('is blocked while redaction marks are pending', async () => {
    const { doc, edit, toasts } = await startDoc(await textPdf(['A']))
    mountWorkspace(doc)
    openOrganizer()
    act(() => edit.services.setPendingRedactions(2))
    click('pdf-pages-note')
    expect(q('pdf-ink-note-sheet')).toBeNull()
    expect(toasts.at(-1)).toBe(tk('pdfRedactStructureBlocked'))
    expect(edit.store.getSnapshot().blankPages).toEqual([])
  }, 60_000)
})
