// The whole app is thrown away while a PDF has unsaved changes, and begun anew on the same phone:
// the document comes back from the home as it was, and is saved as it would have been.
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMobileClient, type MobileDocSession } from '@genoffice/mobile-bridge/transport'
import type { SavePdfRequest } from '../../pdf/src/shared/ipc'
import type { DrawingInput } from '../../pdf/src/shared/ipc'
import { MobileApp } from '../src/renderer/App'
import type { EditorKind } from '../src/renderer/editors/editorKind'
import type { Op, PdfEditDocument, PdfEditSession } from '../src/renderer/editors/pdf/edit'
import { setSharedPdfEngine } from '../src/renderer/editors/pdf/engine'
import { createInThreadPdfEngine } from '../src/renderer/editors/pdf/engine/inThread'
import { stroke } from './helpers/everyEdit'
import {
  docState,
  openStudy,
  setUpStudy,
  tearDownStudy,
  textPdf,
  until as waitUntil,
} from './helpers/pdfStudy'
import { RecoveryDevice } from './helpers/recoveryDevice'

// the first screen of a machine that is busy with other tests takes its time
vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 })
const until = (check: () => void) => waitUntil(check, 40_000)

/** The edit session of the document that opened last. */
const open = vi.hoisted(() => ({ session: null as unknown }))
vi.mock('../src/renderer/editors/registry', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/renderer/editors/registry')>()
  return {
    ...actual,
    findEditorKind: (format: Parameters<typeof actual.findEditorKind>[0]): EditorKind | null => {
      const kind = actual.findEditorKind(format)
      if (kind?.id !== 'pdf') return kind
      return {
        ...kind,
        recoveryFormat: (f) => kind.recoveryFormat(f),
        async open(request) {
          const opened = await kind.open(request)
          return {
            ...opened,
            start(host) {
              const doc = opened.start(host)
              open.session = (doc as PdfEditDocument).editSession
              return doc
            },
          }
        },
      }
    },
  }
})
const session = () => open.session as PdfEditSession

const PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='

/** What stays when the app ends. */
class Phone {
  device = new RecoveryDevice()
  readonly files = new Map<string, Uint8Array>()
  why: unknown
  /** What each save was made of */
  readonly saves: { source: Uint8Array; request: SavePdfRequest }[] = []
  private made = 0

  constructor(bytes: Uint8Array) {
    this.files.set('lecture', bytes)
    this.device.document = (id) => this.files.get(id)
  }

  session(id: string, over: Partial<MobileDocSession> = {}): MobileDocSession {
    return {
      sessionId: id,
      docKey: `key-${id}`,
      name: `${id}.pdf`,
      ext: 'pdf',
      format: 'pdf',
      writable: true,
      ephemeral: false,
      ...over,
    }
  }

  async answer(command: string, args: Record<string, unknown>): Promise<unknown> {
    const said = await this.device.answer(command, args)
    if (said !== undefined) return said
    const write = (id: string) => {
      const bytes = args.bytesBase64
        ? new Uint8Array(Buffer.from(String(args.bytesBase64), 'base64'))
        : this.device.staged.get((args.parts as { id: string }).id)!
      this.files.set(id, bytes)
    }
    switch (command) {
      case 'mobile_get_app_prefs':
      case 'mobile_set_app_prefs':
        return {
          lang: 'ko',
          theme: 'system',
          hwpDefaultFormat: 'hwp',
          aiEnabled: false,
          firstRunDone: true,
          tipsSeen: [],
        }
      case 'mobile_get_ai_settings':
        return {
          selectedProvider: 'auto',
          modelByProvider: {},
          configuredProviders: {},
          chatgptVisible: false,
          subscriptionNoticeVersion: 0,
        }
      case 'mobile_chatgpt_status':
        return { state: 'hidden' }
      case 'mobile_list_recent_docs': {
        const { docKey, name, format } = this.session('lecture')
        return [{ id: 'lecture', docKey, name, format, openedAt: 1, writable: true }]
      }
      case 'mobile_open_recent_doc':
        return this.session(String(args.id))
      case 'mobile_read_pdf_bytes':
        return this.files.get(String(args.sessionId))!.slice().buffer
      case 'mobile_create_untitled_session':
        return this.session(`new-${++this.made}`, { writable: false })
      case 'mobile_save_file_bytes':
        write(String(args.sessionId))
        this.device.discard(`key-${String(args.sessionId)}`)
        return { ok: true }
      case 'mobile_save_as_file_bytes': {
        const id = `saved-${++this.made}`
        write(id)
        return this.session(id)
      }
      case 'mobile_consume_pending_open_intent':
      case 'mobile_home_interrupted_saf_write':
      case 'mobile_home_get_thumbnail':
      case 'mobile_app_update_check':
        return null
      case 'mobile_hwp_backup_list':
      case 'mobile_home_list_favorites':
      case 'mobile_home_list_groups':
      case 'mobile_home_list_folders':
      case 'mobile_home_take_incoming':
      case 'mobile_voice_folders':
        return []
      case 'mobile_home_recent_meta':
        return {}
      default:
        return { ok: true }
    }
  }
}

interface RunningApp {
  readonly root: Root
  readonly div: HTMLElement
  ended: boolean
}
let app: RunningApp | null = null

const byId = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`)
const press = (element: Element | null | undefined) =>
  act(async () => {
    expect(element).toBeTruthy()
    ;(element as HTMLElement).click()
  })

async function begin(phone: Phone): Promise<void> {
  const div = document.createElement('div')
  document.body.appendChild(div)
  const own: RunningApp = { root: createRoot(div), div, ended: false }
  app = own
  const client = createMobileClient({
    // an app that ended asks for nothing more, and hears of nothing
    invoke: async <T,>(command: string, args: Record<string, unknown> = {}) => {
      if (own.ended) return new Promise<T>(() => {})
      const said = (await phone.answer(command, args)) as T
      return own.ended ? new Promise<T>(() => {}) : said
    },
    listen: async () => () => {},
  })
  await act(async () => own.root.render(<MobileApp client={client} />))
  await until(() => expect(byId('mobile-home-screen')).not.toBeNull())
}

/** The system ends the app: nobody gets to say goodbye. */
function end(): void {
  if (!app) return
  app.ended = true
  const { root, div } = app
  act(() => root.unmount())
  div.remove()
  app = null
  open.session = null
}

async function openLecture(): Promise<void> {
  const row = [...document.querySelectorAll('button')].find((b) =>
    b.textContent?.includes('lecture.pdf'),
  )
  await press(row)
  await until(() => expect(open.session).not.toBeNull())
}

async function restore(): Promise<void> {
  await press(byId('home-recovery-banner')?.querySelector('button'))
  await until(() => expect(open.session).not.toBeNull())
  await until(() => expect(byId('pdf-stage')).not.toBeNull())
}

/** The person goes to another app. */
async function leave(): Promise<void> {
  const seen = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
  await act(async () => void document.dispatchEvent(new Event('visibilitychange')))
  seen.mockReturnValue('visible')
}
const saveAs = async (phone: Phone): Promise<{ source: Uint8Array; request: SavePdfRequest }> => {
  const before = phone.saves.length
  // [Save] of a document in no file yet; Save As asks nothing where no annotation prompt is up
  session().setAnnotationPrompt(async () => 'keep')
  await act(async () => {
    const { services } = session()
    const now = services.getSession()
    const doc = {
      ...docState(),
      session: now,
      isUntitled: services.getModel().isUntitled,
    }
    expect(await session().save(doc, true), String(phone.why)).toBe(true)
  })
  expect(phone.saves).toHaveLength(before + 1)
  return phone.saves.at(-1)!
}

/** The pages on screen, in order, with their size. */
const pagesShown = () =>
  [...document.querySelectorAll<HTMLElement>('.m-pdf-page')].map((page) => [
    page.getAttribute('aria-label') ?? page.dataset.page ?? '',
    page.style.cssText,
  ])

const run = (ops: Op[]) =>
  act(async () => {
    const { failures } = session().services.dispatch(ops)
    expect(failures).toEqual([])
  })

const recording = (id: string) => ({
  id,
  name: `녹음 ${id}`,
  createdMs: 1_000,
  durationMs: 2_000,
  fileName: 'sound.opus',
  mime: 'audio/ogg',
  bytes: Uint8Array.from({ length: 4_000 }, (_, i) => (i * 7) & 255),
})

/** A file that has handwriting, bookmarks and a recording of this app in it. */
async function lecture(): Promise<Uint8Array> {
  const study = await openStudy(await textPdf(['One', 'Two', 'Three', 'Four']))
  study.edit.services.dispatch([
    { op: 'addDrawing', drawing: stroke(0, 1, 1_000) },
    { op: 'addDrawing', drawing: stroke(1, 2, 90_000) },
    { op: 'addBookmark', title: 'my place', pageIndex: 1, top: null },
    { op: 'addBookmark', title: 'another', pageIndex: 2, top: null },
    { op: 'addRecording', recording: recording('old') },
  ])
  await act(async () => expect(await study.doc.save!(docState(), false)).toBe(true))
  return study.saved[0]!
}

let phone: Phone
beforeEach(async () => {
  setUpStudy()
  document.body.innerHTML = ''
  phone = new Phone(await lecture())
  const engine = createInThreadPdfEngine()
  setSharedPdfEngine({
    ...engine,
    saveBytes: (source, request) => {
      phone.saves.push({ source, request })
      return engine.saveBytes(source, request).catch((err: unknown) => {
        phone.why = err
        throw err
      })
    },
  })
})
afterEach(async () => {
  end()
  await tearDownStudy()
})

async function changeEverything(): Promise<void> {
  const { services, getModel } = session()
  const bytes = getModel().originalBytes
  const [first] = await services.engine().readSavedAnnots(bytes, [0])
  const ink = first!.annots.find((a) => a.type === 'ink')!
  const { bookmarks } = await services.engine().readStudyParts(bytes)
  expect(bookmarks).toHaveLength(2)
  const add = (drawing: DrawingInput): Op => ({ op: 'addDrawing', drawing })
  // the whole contents are written anew then, the bookmarks of the file with them
  services.setRequestExtras({ savedBookmarks: bookmarks })
  await run([{ op: 'setOutline', outline: [{ title: '1장', pageIndex: 0, top: null }] }])
  await run([{ op: 'moveSavedAnnot', annot: ink, dx: 12.25, dy: -3.1 }])
  for (let i = 0; i < 3; i++) await run([add(stroke(1, 9, 500_000 + i * 400))])
  await run([
    add({
      kind: 'picture',
      pageIndex: 0,
      box: [20, 20, 90, 80],
      angle: 30,
      image: PNG,
      format: 'png',
    }),
    add({ kind: 'tape', pageIndex: 0, rect: [30, 200, 120, 220], color: [1, 0.9, 0.4] }),
    add({ kind: 'note', pageIndex: 0, at: [200, 300], color: [1, 0.8, 0.1], contents: '메모' }),
    add({
      kind: 'freetext',
      pageIndex: 1,
      rect: [40, 200, 200, 240],
      text: '글상자',
      fontSize: 14,
      color: [0, 0, 0],
      bold: false,
      font: 'arial',
    }),
  ])
  await run([
    {
      op: 'putTextEdit',
      input: {
        pageIndex: 1,
        rect: [40, 396, 70, 414],
        oldText: 'Two',
        newText: 'Too',
        fontSize: 14,
      },
    },
    {
      op: 'addFormField',
      field: { kind: 'text', name: 'name', pageIndex: 0, rect: [200, 100, 300, 120] },
    },
    { op: 'setPageMargin', margin: { pageIndex: 1, side: 'right', amount: 120 } },
    { op: 'insertBlankPage', after: 0, pageIndex: 4, width: 400, height: 500, paper: 'lined' },
    { op: 'deletePage', pageIndex: 3 },
    { op: 'rotatePages', pages: [2], dir: 90 },
    { op: 'addRecording', recording: recording('new') },
    { op: 'renameRecording', id: 'old', name: '지난 강의' },
  ])
  await run([add(stroke(4, 5, 700_000))])
}

describe('a PDF with unsaved changes when the app ends', () => {
  it('is saved after it was restored as it would have been before', async () => {
    await begin(phone)
    await openLecture()
    await changeEverything()
    await leave()
    await until(() => expect(phone.device.list()).toHaveLength(1))
    // what is on the phone at this moment; the same app goes on and saves
    const { copies } = phone.device
    const kept = new Map(copies)
    const edits = session().store.getSnapshot()
    const pages = pagesShown()
    expect(pages).toHaveLength(5)
    const without = await saveAs(phone)
    const expected = phone.files.get('saved-1')!
    end()

    phone.device = new RecoveryDevice()
    for (const [key, copy] of kept) phone.device.copies.set(key, copy)
    await begin(phone)
    await restore()
    expect(session().store.getSnapshot()).toEqual(edits)
    await until(() => expect(pagesShown()).toEqual(pages))
    const after = await saveAs(phone)
    expect(after.source).toEqual(without.source)
    expect(after.request).toStrictEqual(without.request)
    const file = [...phone.files.values()].at(-1)!
    expect(Math.abs(file.length - expected.length)).toBeLessThan(200)
    const read = await createInThreadPdfEngine().readStudyParts(file)
    expect(read).toEqual(await createInThreadPdfEngine().readStudyParts(expected))
    expect(read.bookmarks.map((b) => b.title)).toEqual(['my place', 'another'])
  })

  it('stays on the home until the restored one is in a file', async () => {
    await begin(phone)
    await openLecture()
    await run([{ op: 'addDrawing', drawing: stroke(0, 3, 1) }])
    await leave()
    await until(() => expect(phone.device.list()).toHaveLength(1))
    end()
    await begin(phone)
    await restore()
    const asked = phone.device.asked.length
    await leave()
    // the same again is not written
    expect(phone.device.asked.slice(asked).map((a) => a.command)).toEqual([])
    await run([{ op: 'addDrawing', drawing: stroke(0, 4, 9) }])
    await leave()
    await until(() => expect(phone.device.list()).toHaveLength(2))
    expect((await phone.device.pending('key-new-1')).edits.drawings).toHaveLength(2)
    end()
    await begin(phone)
    await restore()
    await press(byId('editor-save-btn'))
    await until(() => expect(phone.saves).toHaveLength(1))
    await until(() => expect(phone.device.whole('key-lecture')).toBeUndefined())
  })

  it('is kept while it is written on without a pause', async () => {
    await begin(phone)
    await openLecture()
    const now = vi.spyOn(Date, 'now')
    const from = 1_800_000_000_000
    now.mockReturnValue(from)
    await run([{ op: 'addDrawing', drawing: stroke(0, 1) }])
    now.mockReturnValue(from + 9_000)
    await run([{ op: 'addDrawing', drawing: stroke(0, 2) }])
    expect(phone.device.count('mobile_recovery_begin')).toBe(0)
    now.mockReturnValue(from + 10_000)
    await run([{ op: 'addDrawing', drawing: stroke(0, 3) }])
    now.mockRestore()
    await until(() => expect(phone.device.list()).toHaveLength(1))
    expect((await phone.device.pending('key-lecture')).edits.drawings).toHaveLength(3)
  })

  it('opens from a copy that is a whole file, as versions before wrote it', async () => {
    const bytes = phone.files.get('lecture')!
    phone.device.files.set('key-lecture', { format: 'pdf', title: 'lecture.pdf', bytes })
    await begin(phone)
    await restore()
    expect(session().getModel().originalBytes).toEqual(bytes)
    expect(session().services.hasPendingEdits()).toBe(true)
    expect(phone.device.count('mobile_recovery_read_edits')).toBe(0)
    await leave()
    expect(phone.device.count('mobile_recovery_begin')).toBe(0)
    await press(byId('editor-save-btn'))
    await until(() => expect(phone.device.list()).toEqual([]))
    expect([...phone.files.values()].at(-1)).toEqual(bytes)
  })

  it('says so and stays on the home when its log cannot be read', async () => {
    await begin(phone)
    await openLecture()
    await run([{ op: 'addDrawing', drawing: stroke(0, 3, 1) }])
    await leave()
    await until(() => expect(phone.device.list()).toHaveLength(1))
    end()
    phone.device.whole('key-lecture')!.edits = new Uint8Array(40)
    const said = vi.spyOn(console, 'error').mockImplementation(() => {})
    await begin(phone)
    await press(byId('home-recovery-banner')?.querySelector('button'))
    await until(() => expect(said).toHaveBeenCalled())
    expect(byId('home-recovery-banner')).not.toBeNull()
    expect(phone.device.list()).toHaveLength(1)
  })
})
