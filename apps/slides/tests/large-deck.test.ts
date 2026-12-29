/**
 * A deck with more pictures and films than memory should take: they stay in its file. The deck is
 * opened, edited, saved, protected and recovered like any other, and its film plays all the time.
 */
import {
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

const hoisted = vi.hoisted(() => ({
  userDataDir: '',
  handlers: new Map<string, (...args: never[]) => unknown>(),
  serve: null as ((request: Request) => Promise<Response>) | null,
  /** a folder in which no file can take the place of another, as in some network folders */
  noRename: '',
  refused: 0,
}))
const showMessageBox = vi.fn(async (..._args: unknown[]) => ({ response: 0 }))
const showSaveDialog = vi.fn(async (..._args: unknown[]) => ({ canceled: true, filePath: '' }))

vi.mock('electron', () => ({
  app: {
    getPath: (name: string) => (name === 'userData' ? hoisted.userDataDir : tmpdir()),
    getName: () => 'slides-test',
    getVersion: () => '0',
    getAppPath: () => tmpdir(),
    getLocale: () => 'en-US',
    getSystemLocale: () => 'en-US',
    isPackaged: false,
    whenReady: () => Promise.resolve(),
    on: () => {},
    once: () => {},
  },
  dialog: {
    showMessageBox: (...args: unknown[]) => showMessageBox(...args),
    showSaveDialog: (...args: unknown[]) => showSaveDialog(...args),
  },
  clipboard: { writeBuffer: () => {} },
  ipcMain: {
    handle: (channel: string, fn: (...args: never[]) => unknown) =>
      hoisted.handlers.set(channel, fn),
    on: (channel: string, fn: (...args: never[]) => unknown) => hoisted.handlers.set(channel, fn),
    removeHandler: () => {},
  },
  BrowserWindow: class {
    static getFocusedWindow(): null {
      return null
    }
    static fromWebContents(): null {
      return null
    }
  },
  webContents: { getAllWebContents: () => [], fromId: () => null },
  Menu: { buildFromTemplate: () => ({}), setApplicationMenu: () => {} },
  session: {
    defaultSession: {
      protocol: {
        handle: (_scheme: string, serve: (request: Request) => Promise<Response>) =>
          (hoisted.serve = serve),
      },
      setDisplayMediaRequestHandler: () => {},
    },
  },
  nativeImage: {},
  shell: {},
  desktopCapturer: { getSources: async () => [] },
  WebContentsView: class {},
}))
// The shaping chain loads a harfbuzz wasm that cannot resolve in the unit-test env.
vi.mock('../src/main/shaped-metrics', () => ({
  shapedMetricsReady: async () => {},
  refineComplexWidths: async () => false,
  complexScriptOf: () => null,
  initShapedMetrics: () => {},
  gtMeasure: (t: string) => ({ width: t.length * 8 }),
  gtVersion: () => 0,
  shapedFamily: () => null,
  shapedMeasure: () => ({ width: 0 }),
}))

vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>()
  const rename = async (from: string, to: string) => {
    if (!hoisted.noRename || !to.startsWith(hoisted.noRename)) return actual.rename(from, to)
    hoisted.refused++
    throw Object.assign(new Error('EEXIST: file already exists, rename'), { code: 'EEXIST' })
  }
  return { ...actual, default: { ...actual, rename }, rename }
})

import {
  addMedia,
  createBlankPptx,
  openPptx,
  savePptx,
  type PictureElement,
} from '@genoffice/pptx-engine'
import { savePptxToFile } from '@genoffice/pptx-engine/package-file'
import { setUiLang } from '@genoffice/i18n'
import { createRecoveryStore, sharedPathGrants } from '@genoffice/electron-utils'
import { isEncryptedOoxml } from '@genoffice/electron-utils/office-encryption'
import {
  letGoOfDeckFile,
  registerSlidesIpc,
  runSlidesRecoveryPass,
  slidesIsDirty,
} from '../src/main/slides-main'
import { queueSlidesSeedFor } from '../src/main/seed-queue'
import { sessions, type Session } from '../src/main/session-state'

const FIT = 1280
const MB = 1024 * 1024
const FILM_BYTES = 65 * MB
/** Of the film: where it is no other bytes are the same */
const at = (place: number, length = 1000) =>
  new Uint8Array(Uint32Array.from({ length: length / 4 }, (_, i) => place / 4 + i).buffer)

let dir: string
let deck: string
let original: string
let nextId = 1

const view = () => ({ id: nextId++, isDestroyed: () => false, once() {}, on() {}, send() {} })
type View = ReturnType<typeof view>

function call<T = unknown>(sender: View, channel: string, ...args: unknown[]): Promise<T> {
  if (channel === 'slides:open-path') sharedPathGrants().grant(sender.id, [args[0] as string])
  const fn = hoisted.handlers.get(channel) as (...a: unknown[]) => unknown
  return Promise.resolve(fn({ sender }, ...args)) as Promise<T>
}

async function openDeck(path = deck): Promise<{ tab: View; session: Session }> {
  const tab = view()
  await call(tab, 'slides:open-path', path, FIT)
  return { tab, session: sessions.get(tab.id)! }
}

async function filmUrl(tab: View): Promise<string> {
  const slide = sessions.get(tab.id)!.opened.deck.slides[0]!
  const film = slide.elements.find((el) => (el as PictureElement).media)!
  const media = await call<{ kind: string; dataUrl: string }>(tab, 'slides:media-data', 0, film.id)
  expect(media.kind).toBe('video')
  return media.dataUrl
}

async function play(url: string, range?: string) {
  const request = new Request(url, range ? { headers: { Range: range } } : {})
  const response = await hoisted.serve!(request)
  return { response, bytes: new Uint8Array(await response.arrayBuffer()) }
}

const addText = (tab: View, text: string) =>
  call(tab, 'slides:add-element', {
    slideIndex: 0,
    kind: 'textbox',
    xPx: 10,
    yPx: 10,
    wPx: 200,
    hPx: 40,
    fitWidthPx: FIT,
    text,
  })

const isLetGo = (path: string): boolean => {
  if (process.platform !== 'win32') return true
  writeFileSync(`${path}.other`, 'another')
  try {
    renameSync(`${path}.other`, path)
    return true
  } catch {
    return false
  }
}

beforeAll(async () => {
  registerSlidesIpc()
  setUiLang('en')
  original = join(mkdtempSync(join(tmpdir(), 'large-deck-')), 'original.pptx')
  const opened = await openPptx(await createBlankPptx())
  addMedia(opened, 0, {
    kind: 'video',
    bytes: at(0, FILM_BYTES),
    ext: 'mp4',
    offset: { x: 0, y: 0, cx: 3_000_000, cy: 2_000_000 },
  })
  await savePptxToFile(opened, original)
  return () => rmSync(join(original, '..'), { recursive: true, force: true })
})

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'large-deck-'))
  hoisted.userDataDir = mkdtempSync(join(tmpdir(), 'large-deck-user-'))
  deck = join(dir, 'deck.pptx')
  writeFileSync(deck, readFileSync(original))
  showMessageBox.mockClear()
})

afterEach(async () => {
  hoisted.noRename = ''
  // each view shows a new deck, which closes the file of the one before
  for (const id of [...sessions.keys()]) {
    const tab = { ...view(), id }
    const small = join(dir, `small${id}.pptx`)
    writeFileSync(small, await createBlankPptx())
    await call(tab, 'slides:open-path', small, FIT)
  }
  sessions.clear()
  rmSync(dir, { recursive: true, force: true })
  rmSync(hoisted.userDataDir, { recursive: true, force: true })
})

describe('a large deck', () => {
  it('plays its film from any place without reading it whole', async () => {
    const { tab, session } = await openDeck()
    const read = vi.spyOn(session.opened.archive.entries, 'get')
    const url = await filmUrl(tab)

    const { response, bytes } = await play(url, `bytes=${40 * MB}-${40 * MB + 999}`)
    expect(response.status).toBe(206)
    expect(response.headers.get('Content-Range')).toBe(
      `bytes ${40 * MB}-${40 * MB + 999}/${FILM_BYTES}`,
    )
    expect(response.headers.get('Content-Type')).toBe('video/mp4')
    expect(bytes).toEqual(at(40 * MB))
    expect((await play(url, 'bytes=-1000')).bytes).toEqual(at(FILM_BYTES - 1000))
    expect((await play(url, `bytes=${FILM_BYTES}-`)).response.status).toBe(416)

    // a player asks for all that is left, and takes as much as it plays
    const rest = new Request(url, { headers: { Range: `bytes=${20 * MB}-` } })
    const open = await hoisted.serve!(rest)
    expect(open.headers.get('Content-Length')).toBe(String(FILM_BYTES - 20 * MB))
    const reader = open.body!.getReader()
    const first = (await reader.read()).value!
    expect(first.length).toBeLessThan(2 * MB)
    expect(new Uint8Array(first.subarray(0, 1000))).toEqual(at(20 * MB))
    await reader.cancel()
    expect(read.mock.calls.flat().filter((path) => /mp4$/.test(path))).toEqual([])
  })

  it('is saved again and again, and its film plays on', async () => {
    const { tab, session } = await openDeck()
    const url = await filmUrl(tab)
    const range = `bytes=${30 * MB}-${30 * MB + 999}`
    for (const text of ['Once', 'Twice']) {
      await addText(tab, text)
      expect(await call(tab, 'slides:save')).toMatchObject({ ok: true, path: deck })
      expect(slidesIsDirty(tab.id)).toBe(false)
      expect((await play(url, range)).bytes).toEqual(at(30 * MB))
      const saved = await openPptx(readFileSync(deck))
      const path = [...saved.archive.entries.keys()].find((p) => /mp4$/.test(p))!
      expect(saved.archive.readText(saved.deck.slides[0]!.path)).toContain(text)
      expect(Buffer.compare(saved.archive.readBytes(path)!, at(0, FILM_BYTES))).toBe(0)
    }
    // the slide with the film is deleted, saved, and brought back
    await call(tab, 'slides:add-blank-slide', { sourceIndex: 0, before: false, fitWidthPx: FIT })
    await call(tab, 'slides:delete-slide', 0)
    await call(tab, 'slides:save')
    expect(statSync(deck).size).toBeLessThan(MB)
    await call(tab, 'slides:undo')
    expect((await play(await filmUrl(tab), range)).bytes).toEqual(at(30 * MB))
    await call(tab, 'slides:save')
    expect(statSync(deck).size).toBeGreaterThan(FILM_BYTES)
    expect(session.opened.deck.slides).toHaveLength(2)
  })

  it('is saved where no file can take the place of another', async () => {
    hoisted.noRename = dir
    const { tab } = await openDeck()
    const url = await filmUrl(tab)
    for (const text of ['Once', 'Twice']) {
      await addText(tab, text)
      expect(await call(tab, 'slides:save')).toMatchObject({ ok: true, path: deck })
      expect((await play(url, 'bytes=0-999')).bytes).toEqual(at(0))
      const { archive, deck: model } = await openPptx(readFileSync(deck))
      const path = [...archive.entries.keys()].find((p) => /mp4$/.test(p))!
      expect(archive.readText(model.slides[0]!.path)).toContain(text)
      expect(Buffer.compare(archive.readBytes(path)!, at(0, FILM_BYTES))).toBe(0)
    }
    expect(hoisted.refused).toBe(2)
    expect(readdirSync(dir)).toEqual(['deck.pptx'])
  })

  it('lets go of its file when the view shows another deck', async () => {
    const other = join(dir, 'other.pptx')
    writeFileSync(other, await createBlankPptx())
    for (const show of [
      (tab: View) => call(tab, 'slides:open-path', other, FIT),
      (tab: View) => call(tab, 'slides:new-blank', FIT),
    ]) {
      writeFileSync(deck, readFileSync(original))
      const { tab } = await openDeck()
      if (process.platform === 'win32') expect(isLetGo(deck)).toBe(false)
      await show(tab)
      expect(isLetGo(deck)).toBe(true)
    }
  })

  it('lets go of its file when it is asked to, and its film plays on', async () => {
    const { tab } = await openDeck()
    if (process.platform === 'win32') expect(isLetGo(deck)).toBe(false)
    letGoOfDeckFile(deck)
    expect(isLetGo(deck)).toBe(true)
    const { bytes } = await play(await filmUrl(tab), 'bytes=1048576-1049575')
    expect(bytes).toEqual(at(MB))
  })

  it('has its file open as long as something copied from it can be pasted', async () => {
    const { tab } = await openDeck()
    await call(tab, 'slides:copy-slides', { slideIndexes: [0] })
    await call(tab, 'slides:new-blank', FIT)
    if (process.platform === 'win32') expect(isLetGo(deck)).toBe(false)
    await call(tab, 'slides:paste-slide', { afterIndex: 0, fitWidthPx: FIT })
    const film = [...sessions.get(tab.id)!.opened.archive.entries.keys()].find((p) =>
      /mp4$/.test(p),
    )
    expect(film).toBeDefined()

    // the pasted slide is gone, and something else is copied
    await call(tab, 'slides:new-blank', FIT)
    await call(tab, 'slides:copy-slides', { slideIndexes: [0] })
    expect(isLetGo(deck)).toBe(true)
  })

  it('has its film in no recovery copy, and in what is recovered', async () => {
    const { tab } = await openDeck()
    await addText(tab, 'Not saved')
    await runSlidesRecoveryPass()
    const store = createRecoveryStore({ userDataDir: hoisted.userDataDir })
    const copy = store.copyPath({ kind: 'slides', filePath: deck })
    expect(statSync(copy).size).toBeLessThan(MB)

    // the app comes up again after a crash
    sessions.clear()
    const { tab: again, session } = await openDeck()
    expect(slidesIsDirty(again.id)).toBe(true)
    const { deck: model, archive } = session.opened
    expect(archive.readText(model.slides[0]!.path)).toContain('Not saved')
    expect((await play(await filmUrl(again), 'bytes=0-999')).bytes).toEqual(at(0))
    expect(showMessageBox).toHaveBeenCalledTimes(1)
    expect(await call(again, 'slides:save')).toMatchObject({ ok: true })
    expect(statSync(deck).size).toBeGreaterThan(FILM_BYTES)
  })

  it('says so when the deck of a recovery copy is gone, and gives back the rest', async () => {
    const { tab } = await openDeck()
    await addText(tab, 'Not saved')
    await runSlidesRecoveryPass()
    const store = createRecoveryStore({ userDataDir: hoisted.userDataDir })
    const identity = { kind: 'slides' as const, filePath: deck }
    const copy = readFileSync(store.copyPath(identity))
    sessions.clear()

    const fresh = view()
    queueSlidesSeedFor(fresh as never, copy, {
      askPathOnFirstSave: true,
      recoveryId: identity,
      recoveredFrom: join(dir, 'gone.pptx'),
    })
    await call(fresh, 'slides:consume-pending-open', FIT)
    const { archive, deck: model } = sessions.get(fresh.id)!.opened
    expect(archive.readText(model.slides[0]!.path)).toContain('Not saved')
    expect(showMessageBox).toHaveBeenCalledTimes(1)
    // the film and its poster
    expect(JSON.stringify(showMessageBox.mock.calls[0])).toContain('2 of them')
  })

  it('is protected with a password without its film on the disk as it is', async () => {
    const { tab, session } = await openDeck()
    const url = await filmUrl(tab)
    await call(tab, 'slides:request-password', 'secret')
    expect(await call(tab, 'slides:save')).toMatchObject({ ok: true })
    expect(isEncryptedOoxml(readFileSync(deck))).toBe(true)
    expect(isLetGo(deck)).toBe(true)
    expect((await play(url, 'bytes=0-999')).bytes).toEqual(at(0))
    expect((await savePptx(session.opened)).length).toBeGreaterThan(FILM_BYTES)
  })

  it('is not written out for a version that would be too large to keep', async () => {
    const { tab } = await openDeck()
    expect(await call(tab, 'slides:template-bytes', 20 * MB)).toBeNull()
  })
})
