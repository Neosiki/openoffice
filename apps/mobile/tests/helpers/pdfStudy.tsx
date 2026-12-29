/** An open PDF with its real engine over a phone in memory (`voicePhone.ts`), and the hands of a person. */
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { vi } from 'vitest'
import { PDFDocument, PDFName, StandardFonts } from 'pdf-lib'
import type { ActiveDocState } from '@genoffice/mobile-bridge/session-state'
import { FILE_WHOLE_BYTES } from '@genoffice/mobile-bridge/file-content'
import { createMobileClient, type MobileDocSession } from '@genoffice/mobile-bridge/transport'
import type { ToastRequest } from '../../src/renderer/components/Toast'
import type { EditorHost } from '../../src/renderer/editors/editorKind'
import {
  startPdfEditDocument,
  type PdfEditDocument,
  type PdfEditDocumentOptions,
} from '../../src/renderer/editors/pdf/edit'
import { setSharedPdfEngine } from '../../src/renderer/editors/pdf/engine'
import { setEngineAssetLoader } from '../../src/renderer/editors/pdf/engine/assets'
import { BUNDLED_FONTS } from '../../src/renderer/editors/pdf/engine/fontTable'
import { createInThreadPdfEngine } from '../../src/renderer/editors/pdf/engine/inThread'
import type { PdfOpenedDocument } from '../../src/renderer/editors/pdf/view/model'
import { openPdfModel } from '../../src/renderer/editors/pdf/view/openPdf'
import { pcUnlockProbe } from '../../src/renderer/editors/pdf/view/pcEngineHooks'
import { MobileLocaleProvider } from '../../src/renderer/i18n'
import { translateMobile } from '../../src/renderer/i18n/strings'
import { BackStackProvider } from '../../src/renderer/shell/backStack'
import type { RecoveryDevice } from './recoveryDevice'
import { VoicePhone } from './voicePhone'

const mobileRequire = createRequire(join(resolve(__dirname, '../..'), 'package.json'))
const FONT_DIR = resolve(__dirname, '../../src/renderer/assets/fonts')
const roots: { root: Root; host: HTMLElement }[] = []
const opened: PdfOpenedDocument[] = []
const docs: PdfEditDocument[] = []

export const q = (testId: string) =>
  document.querySelector<HTMLElement>(`[data-testid="${testId}"]`)
export const click = (testId: string) =>
  act(async () => {
    const el = q(testId)
    if (!el) throw new Error(`not there: ${testId}`)
    el.click()
  })
export const settle = (ms = 20) => act(() => new Promise<void>((done) => setTimeout(done, ms)))
/** Lets the screen go on until `check` passes. */
export const until = (check: () => void, timeout = 10_000) =>
  vi.waitFor(
    async () => {
      await settle()
      check()
    },
    { timeout },
  )

export async function textPdf(pages: readonly string[]): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  for (const text of pages)
    doc.addPage([400, 500]).drawText(text, { x: 40, y: 400, size: 14, font })
  return doc.save({ useObjectStreams: false })
}

/** A PDF that is too large to go with its command: a stream that nothing makes smaller. */
export async function bigPdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.load(await textPdf(['One', 'Two']))
  const noise = new Uint8Array(FILE_WHOLE_BYTES * 2.5)
  let x = 1
  for (let i = 0; i < noise.length; i++) {
    x = (Math.imul(x, 1_103_515_245) + 12_345) >>> 0
    noise[i] = x >>> 24
  }
  const ref = doc.context.register(doc.context.stream(noise))
  doc.catalog.set(PDFName.of('IeumTestNoise'), ref)
  return doc.save({ useObjectStreams: false })
}

const session: MobileDocSession = {
  sessionId: 's1',
  docKey: 'k1',
  name: 'lecture.pdf',
  ext: 'pdf',
  format: 'pdf',
  writable: true,
  ephemeral: false,
}
export const docState = (dirty = true): ActiveDocState => ({
  session,
  dirty,
  encrypted: false,
  distribution: false,
  trackingDropped: false,
  isUntitled: false,
})

export interface StudyOptions extends Pick<PdfEditDocumentOptions, 'now' | 'pending'> {
  /** Where the recovery copies go; without one they go nowhere. */
  readonly device?: RecoveryDevice
  readonly host?: Partial<EditorHost>
}

export async function openStudy(
  bytes: Uint8Array,
  phone = new VoicePhone(),
  { device, host: hostOver, ...options }: StudyOptions = {},
) {
  const saved: Uint8Array[] = []
  const toasts: ToastRequest[] = []
  const dirty: boolean[] = []
  const client = {
    ...createMobileClient(phone.transport),
    saveFileBytes: async (_id: string, b64: string) => {
      saved.push(new Uint8Array(Buffer.from(b64, 'base64')))
      return {}
    },
    saveAsFileBytes: async (params: { bytesBase64: string }) => {
      saved.push(new Uint8Array(Buffer.from(params.bytesBase64, 'base64')))
      return { ...session, sessionId: 's2', docKey: 'k2' }
    },
    recoveryDiscard: async (docKey: string) => {
      device?.discard(docKey)
      return { ok: true }
    },
    ...(device && { transport: device.transport }),
  } as unknown as EditorHost['client']
  const host: EditorHost = {
    client,
    markDirty: (now) => dirty.push(now),
    updateSession: () => {},
    setNotice: () => {},
    showToast: (input) => toasts.push(typeof input === 'string' ? { message: input } : input),
    contentChanged: () => {},
    refreshHome: async () => {},
    openSession: async () => {},
    translate: (key, params) => translateMobile('ko', key, params),
    windowClass: () => 'compact',
    ...hostOver,
  }
  const model = await openPdfModel({
    bytes,
    fileName: session.name,
    writable: true,
    isUntitled: options.pending !== undefined,
    fromRecovery: options.pending !== undefined,
    askPassword: async () => null,
    unlockProbe: pcUnlockProbe,
  })
  opened.push(model)
  const doc = startPdfEditDocument(host, model, {
    session,
    unlockProbe: pcUnlockProbe,
    ...options,
  })
  docs.push(doc)
  return { doc, edit: doc.editSession, phone, saved, toasts, dirty, host }
}

export function mount(node: ReactNode): { show: (next: ReactNode) => void } {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  roots.push({ root, host })
  const show = (next: ReactNode) =>
    act(() =>
      root.render(
        <BackStackProvider>
          <MobileLocaleProvider lang="ko">{next}</MobileLocaleProvider>
        </BackStackProvider>,
      ),
    )
  show(node)
  return { show }
}

export function mountStudy(doc: PdfEditDocument, mode: 'view' | 'edit', onBack = () => {}) {
  const page = (now: 'view' | 'edit') => (
    <doc.Workspace
      frame={{
        docTitle: session.name,
        docFormat: 'pdf',
        saveState: 'saved',
        mode: now,
        canEdit: true,
        aiEnabled: false,
        noticeBanner: null,
        onBack,
        onEnterEdit: () => {},
        onDone: () => {},
        onExitEdit: () => {},
        onSave: () => {},
        onSaveAs: () => {},
        onShare: () => {},
        onOpenBackups: () => {},
        aiPanelContent: null,
      }}
      mode={now}
      canEdit
      lang="ko"
      theme="light"
    />
  )
  const { show } = mount(page(mode))
  return { to: (next: 'view' | 'edit') => show(page(next)) }
}

/** One stroke of the pen on a page; `between` happens while it is down. */
export function penStroke(
  layer: Element,
  points: readonly (readonly [number, number])[],
  between = () => {},
): void {
  const say = (type: string, [x, y]: readonly [number, number]) =>
    act(() => {
      layer.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          cancelable: true,
          pointerId: 7,
          pointerType: 'pen',
          clientX: x,
          clientY: y,
          pressure: 0.5,
          button: type === 'pointermove' ? -1 : 0,
          buttons: type === 'pointerup' ? 0 : 1,
        }),
      )
    })
  say('pointerdown', points[0]!)
  between()
  for (const point of points.slice(1)) say('pointermove', point)
  say('pointerup', points.at(-1)!)
}

export function setUpStudy(): void {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  const files: Record<string, string> = {
    'pdfium.wasm': '@embedpdf/pdfium/pdfium.wasm',
    'hb-subset.wasm': 'harfbuzzjs/hb-subset.wasm',
  }
  setEngineAssetLoader(async (asset) => {
    const font = BUNDLED_FONTS.find((f) => f.asset === asset)
    if (font) return new Uint8Array(readFileSync(join(FONT_DIR, font.woff2)))
    const file = files[asset]
    if (!file) throw new Error(`asset not used by these tests: ${asset}`)
    return new Uint8Array(readFileSync(mobileRequire.resolve(file)))
  })
  setSharedPdfEngine(createInThreadPdfEngine())
  window.localStorage.clear()
  if (!Element.prototype.setPointerCapture) Element.prototype.setPointerCapture = () => {}
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
}

export async function tearDownStudy(): Promise<void> {
  for (const { root, host } of roots.splice(0)) {
    act(() => root.unmount())
    host.remove()
  }
  for (const doc of docs.splice(0)) {
    opened.push(doc.editSession.getModel())
    doc.dispose?.()
  }
  for (const model of opened.splice(0)) await model.destroy().catch(() => {})
  setEngineAssetLoader(null)
  setSharedPdfEngine(null)
  vi.restoreAllMocks()
}
