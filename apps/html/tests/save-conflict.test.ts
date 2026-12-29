// @vitest-environment node
/**
 * Split-view copy pairs (decision 0036): while the same document is open in two
 * panes, a save from one copy must not silently clobber a write the sibling
 * pane made in the meantime. A manual save asks first and cancel keeps the
 * disk copy; an automatic save (the app's own autosave) defers silently.
 * Without a copy pair the save behaves exactly as before.
 */
import { mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/** every whole-file read the main process makes, by path */
const fileReads = vi.fn()
vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>()
  const readFile = ((...args: Parameters<typeof actual.readFile>) => {
    fileReads(args[0])
    return actual.readFile(...args)
  }) as typeof actual.readFile
  return { ...actual, default: { ...actual, readFile }, readFile }
})

type IpcHandler = (event: { sender: FakeWebContents }, ...args: unknown[]) => unknown

interface FakeWebContents {
  id: number
  listeners: Map<string, () => void>
  isDestroyed: ReturnType<typeof vi.fn>
  loadFile: ReturnType<typeof vi.fn>
  loadURL: ReturnType<typeof vi.fn>
  once: ReturnType<typeof vi.fn>
  send: ReturnType<typeof vi.fn>
  setWindowOpenHandler: ReturnType<typeof vi.fn>
}

const handlers = new Map<string, IpcHandler>()
const showMessageBox = vi.fn()
const showSaveDialog = vi.fn()
const webContents: FakeWebContents[] = []
let nextWebContentsId = 1

function makeWebContents(): FakeWebContents {
  const listeners = new Map<string, () => void>()
  const contents: FakeWebContents = {
    id: nextWebContentsId++,
    listeners,
    isDestroyed: vi.fn(() => false),
    loadFile: vi.fn(),
    loadURL: vi.fn(),
    once: vi.fn((event: string, listener: () => void) => listeners.set(event, listener)),
    send: vi.fn(),
    setWindowOpenHandler: vi.fn(),
  }
  webContents.push(contents)
  return contents
}

vi.mock('electron', () => ({
  app: {
    getPath: vi.fn(() => tmpdir()),
    on: vi.fn(),
    quit: vi.fn(),
    whenReady: vi.fn(() => new Promise(() => {})),
  },
  BrowserWindow: class {
    static fromWebContents() {
      return null
    }
    static getFocusedWindow() {
      return null
    }
  },
  dialog: {
    showMessageBox: (...args: unknown[]) => showMessageBox(...args),
    showSaveDialog: (...args: unknown[]) => showSaveDialog(...args),
  },
  ipcMain: {
    handle: vi.fn((channel: string, handler: IpcHandler) => handlers.set(channel, handler)),
    on: vi.fn((channel: string, handler: IpcHandler) => handlers.set(channel, handler)),
    removeHandler: vi.fn(),
  },
  net: { fetch: vi.fn() },
  protocol: {
    handle: vi.fn(),
    registerSchemesAsPrivileged: vi.fn(),
  },
  shell: { openExternal: vi.fn() },
  WebContentsView: class {
    webContents = makeWebContents()
  },
}))

import { setOpenPathProbe } from '@genoffice/electron-utils'
import { withDocumentWriteLock } from '@genoffice/electron-utils/atomic-write'
import { onDocumentWritten, type DocumentWritten } from '@genoffice/electron-utils/document-saved'
import {
  configureHtmlRuntime,
  createHtmlView,
  htmlFileRenamed,
  setHtmlFileSavedHook,
} from '../src/main/html-main'
import { HTML_CHANNELS } from '../src/shared/ipc'
import type { SaveHtmlResult } from '../src/shared/ipc'

const temporaryDirectories: string[] = []

async function createDocument(): Promise<string> {
  const directory = mkdtempSync(join(tmpdir(), 'html-save-conflict-'))
  temporaryDirectories.push(directory)
  const documentPath = join(directory, 'page.html')
  writeFileSync(documentPath, '<p>Original</p>')
  return documentPath
}

afterEach(() => {
  setOpenPathProbe(null)
  vi.restoreAllMocks()
  showMessageBox.mockReset()
  for (const contents of webContents.splice(0)) contents.listeners.get('destroyed')?.()
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { recursive: true, force: true })
  }
})

/** The renderer's open read; records the disk state this copy last saw */
const read = (contents: FakeWebContents, path: string) =>
  handlers.get(HTML_CHANNELS.readFile)!({ sender: contents }, path) as Promise<string>

const save = (contents: FakeWebContents, request: unknown) =>
  handlers.get(HTML_CHANNELS.save)!({ sender: contents }, request) as Promise<SaveHtmlResult>

async function openedView(path: string): Promise<FakeWebContents> {
  const view = createHtmlView(path)
  const contents = view.webContents as unknown as FakeWebContents
  expect(await read(contents, path)).toBe('<p>Original</p>')
  return contents
}

describe('opening a document', () => {
  it('reads the file once: its content also gives the recorded disk state', async () => {
    const path = await createDocument()
    fileReads.mockClear()
    const contents = await openedView(path)
    expect(fileReads.mock.calls.filter(([read]) => read === path)).toHaveLength(1)

    setOpenPathProbe((each) => each === path)
    const mine = { text: '<p>Mine</p>', imageSources: [], mode: 'save', auto: true }
    // another pane's write: the recorded state is there, and an automatic save stands down
    writeFileSync(path, '<p>Changed elsewhere</p>')
    expect(await save(contents, mine)).toEqual({ ok: false, error: 'external-modified' })
    // the file as it was read, written again: the recorded state is that content's
    writeFileSync(path, '<p>Original</p>')
    expect(await save(contents, mine)).toMatchObject({ ok: true, path })
    expect(showMessageBox).not.toHaveBeenCalled()
  })
})

describe('a save with no copy pair is unchanged', () => {
  it('does not ask anything even when another program changed the disk', async () => {
    const path = await createDocument()
    const contents = await openedView(path)
    writeFileSync(path, '<p>Changed elsewhere</p>')

    expect(
      await save(contents, { text: '<p>Mine</p>', imageSources: [], mode: 'save' }),
    ).toMatchObject({ ok: true, path })
    expect(readFileSync(path, 'utf8')).toBe('<p>Mine</p>')
    expect(showMessageBox).not.toHaveBeenCalled()
  })
})

describe('a copy pair holds this document (the path is open in another pane)', () => {
  it('defers an automatic save silently, keeping the sibling pane’s bytes', async () => {
    const path = await createDocument()
    const contents = await openedView(path)
    writeFileSync(path, '<p>Changed elsewhere</p>')
    setOpenPathProbe((each) => each === path)

    expect(
      await save(contents, { text: '<p>Mine</p>', imageSources: [], mode: 'save', auto: true }),
    ).toEqual({ ok: false, error: 'external-modified' })
    expect(showMessageBox).not.toHaveBeenCalled()
    expect(readFileSync(path, 'utf8')).toBe('<p>Changed elsewhere</p>')
  })

  it('asks before a manual save, and cancel keeps the disk copy', async () => {
    const path = await createDocument()
    const contents = await openedView(path)
    writeFileSync(path, '<p>Changed elsewhere</p>')
    setOpenPathProbe((each) => each === path)
    showMessageBox.mockResolvedValue({ response: 1, checkboxChecked: false })

    expect(await save(contents, { text: '<p>Mine</p>', imageSources: [], mode: 'save' })).toEqual({
      ok: false,
      error: 'external-modified',
    })
    expect(showMessageBox).toHaveBeenCalledTimes(1)
    expect(showMessageBox.mock.calls[0]![0]).toMatchObject({ type: 'warning' })
    expect(readFileSync(path, 'utf8')).toBe('<p>Changed elsewhere</p>')
  })

  it('writes when the user overwrites, and the next save asks nothing', async () => {
    const path = await createDocument()
    const contents = await openedView(path)
    writeFileSync(path, '<p>Changed elsewhere</p>')
    setOpenPathProbe((each) => each === path)
    showMessageBox.mockResolvedValue({ response: 0, checkboxChecked: false })

    expect(
      await save(contents, { text: '<p>Mine</p>', imageSources: [], mode: 'save' }),
    ).toMatchObject({ ok: true, path })
    expect(readFileSync(path, 'utf8')).toBe('<p>Mine</p>')

    // the record was refreshed on save: the disk still matches it, so no second question
    expect(
      await save(contents, { text: '<p>Mine again</p>', imageSources: [], mode: 'save' }),
    ).toMatchObject({ ok: true, path })
    expect(readFileSync(path, 'utf8')).toBe('<p>Mine again</p>')
    expect(showMessageBox).toHaveBeenCalledTimes(1)
  })

  it('asks nothing while the disk still matches this copy’s own record', async () => {
    const path = await createDocument()
    const contents = await openedView(path)
    setOpenPathProbe((each) => each === path)

    expect(
      await save(contents, { text: '<p>Mine</p>', imageSources: [], mode: 'save' }),
    ).toMatchObject({ ok: true, path })
    expect(showMessageBox).not.toHaveBeenCalled()
  })
})

describe('telling the rest of the app of a save', () => {
  const written: DocumentWritten[] = []
  let off = () => {}
  /** a note reaches its listeners only after the save has answered */
  const told = async () => {
    await new Promise((resolve) => setImmediate(resolve))
    return written.splice(0)
  }

  beforeEach(() => {
    off = onDocumentWritten((each) => written.push(each))
  })
  afterEach(() => {
    off()
    showSaveDialog.mockReset()
    setHtmlFileSavedHook(() => {})
    configureHtmlRuntime({ preloadPath: '' })
  })

  it('an ordinary save and an automatic one, each as what it was', async () => {
    const path = await createDocument()
    const contents = await openedView(path)
    await save(contents, { text: '<p>Mine</p>', imageSources: [], mode: 'save' })
    expect(await told()).toEqual([{ path, webContentsId: contents.id, auto: false }])
    await save(contents, { text: '<p>Again</p>', imageSources: [], mode: 'save', auto: true })
    expect(await told()).toEqual([{ path, webContentsId: contents.id, auto: true }])
  })

  it('Save As, under the new path', async () => {
    const path = await createDocument()
    const contents = await openedView(path)
    const filePath = join(temporaryDirectories.at(-1)!, 'copy.html')
    showSaveDialog.mockResolvedValue({ canceled: false, filePath })
    await save(contents, { text: '<p>Mine</p>', imageSources: [], mode: 'saveAs' })
    expect(await told()).toEqual([{ path: filePath, webContentsId: contents.id, auto: false }])
  })

  it('a first save, where the shell moved the new file to', async () => {
    await createDocument()
    const folder = temporaryDirectories.at(-1)!
    const contents = createHtmlView(null).webContents as unknown as FakeWebContents
    const filePath = join(folder, 'new.html')
    const moved = join(folder, 'moved.html')
    showSaveDialog.mockResolvedValue({ canceled: false, filePath })
    setHtmlFileSavedHook((wc, saved) => {
      renameSync(saved, moved)
      htmlFileRenamed(wc, saved, moved)
    })
    await save(contents, { text: '<p>New</p>', imageSources: [], mode: 'save' })
    expect(await told()).toEqual([{ path: moved, webContentsId: contents.id, auto: false }])
  })

  it('a first save the project folder took', async () => {
    await createDocument()
    const made = join(temporaryDirectories.at(-1)!, 'made.html')
    configureHtmlRuntime({
      preloadPath: '',
      writeNewDocument: async (_id, _name, bytes) => {
        writeFileSync(made, bytes)
        return made
      },
    })
    const contents = createHtmlView(null).webContents as unknown as FakeWebContents
    await save(contents, {
      text: '<p>Made</p>',
      imageSources: [],
      mode: 'save',
      suggestedName: 'made',
    })
    expect(await told()).toEqual([{ path: made, webContentsId: contents.id, auto: false }])
  })

  it('nothing for a save that was cancelled, declined or failed', async () => {
    const path = await createDocument()
    const contents = await openedView(path)
    showSaveDialog.mockResolvedValue({ canceled: true })
    await save(contents, { text: '<p>Mine</p>', imageSources: [], mode: 'saveAs' })
    writeFileSync(path, '<p>Changed elsewhere</p>')
    setOpenPathProbe((each) => each === path)
    showMessageBox.mockResolvedValue({ response: 1 })
    await save(contents, { text: '<p>Mine</p>', imageSources: [], mode: 'save' })
    await save(contents, { text: '<p>Mine</p>', imageSources: [], mode: 'save', auto: true })
    setOpenPathProbe(null)
    rmSync(temporaryDirectories.at(-1)!, { recursive: true, force: true })
    expect(
      await save(contents, { text: '<p>Mine</p>', imageSources: [], mode: 'save' }),
    ).toMatchObject({ ok: false })
    expect(await told()).toEqual([])
  })
})

describe('the write lock', () => {
  /** another writer of this app: has the lock until `finish`, then leaves its bytes */
  const otherWriter = (path: string, write: () => void) => {
    let finish!: () => void
    const turn = new Promise<void>((resolve) => {
      finish = resolve
    })
    const done = withDocumentWriteLock(path, async () => {
      await turn
      write()
    })
    return { finish, done }
  }
  const pause = () => new Promise((resolve) => setTimeout(resolve, 30))

  it('an automatic save that waited for another writer leaves what that one wrote', async () => {
    const path = await createDocument()
    const contents = await openedView(path)
    const other = otherWriter(path, () => writeFileSync(path, '<p>Another writer</p>'))
    const saving = save(contents, {
      text: '<p>Mine</p>',
      imageSources: [],
      mode: 'save',
      auto: true,
    })
    await pause()
    other.finish()
    expect(await saving).toEqual({ ok: false, error: 'external-modified' })
    expect(readFileSync(path, 'utf8')).toBe('<p>Another writer</p>')
    expect(showMessageBox).not.toHaveBeenCalled()
  })

  it('a manual save asks about it, and keeps nobody waiting while it asks', async () => {
    const path = await createDocument()
    const contents = await openedView(path)
    showMessageBox.mockImplementation(async () => {
      // hangs when the question is asked with the lock in hand
      await withDocumentWriteLock(path, async () => {})
      return { response: 0 }
    })
    const other = otherWriter(path, () => writeFileSync(path, '<p>Another writer</p>'))
    const saving = save(contents, { text: '<p>Mine</p>', imageSources: [], mode: 'save' })
    await pause()
    other.finish()
    expect(await saving).toMatchObject({ ok: true, path })
    expect(showMessageBox).toHaveBeenCalledTimes(1)
    expect(readFileSync(path, 'utf8')).toBe('<p>Mine</p>')
  })

  it('a save still waiting when its tab closes writes nothing', async () => {
    const path = await createDocument()
    const contents = await openedView(path)
    const other = otherWriter(path, () => {})
    const saving = save(contents, {
      text: '<p>Mine</p>',
      imageSources: [],
      mode: 'save',
      auto: true,
    })
    await pause()
    contents.listeners.get('destroyed')!()
    other.finish()
    expect(await saving).toMatchObject({ ok: false })
    expect(readFileSync(path, 'utf8')).toBe('<p>Original</p>')
  })

  it('a save that follows another of the same copy asks nothing', async () => {
    const path = await createDocument()
    const contents = await openedView(path)
    const other = otherWriter(path, () => {})
    const first = save(contents, {
      text: '<p>First</p>',
      imageSources: [],
      mode: 'save',
      auto: true,
    })
    await pause()
    const second = save(contents, { text: '<p>Second</p>', imageSources: [], mode: 'save' })
    await pause()
    other.finish()
    expect(await first).toMatchObject({ ok: true })
    expect(await second).toMatchObject({ ok: true })
    expect(readFileSync(path, 'utf8')).toBe('<p>Second</p>')
    expect(showMessageBox).not.toHaveBeenCalled()
  })
})
