// @vitest-environment node
/**
 * Split-view copy pairs (decision 0036): while the same map is open in two
 * panes, a save from one copy must not silently clobber a write the sibling
 * pane made in the meantime. A manual save asks first and cancel keeps the
 * disk copy; an automatic save defers silently. Without a copy pair the save
 * behaves exactly as before, and the bytes written are untouched by the guard.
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

type Handler = (event: unknown, ...args: unknown[]) => unknown
const handlers = new Map<string, Handler>()
const showMessageBox = vi.fn()
const showSaveDialog = vi.fn()

interface FakeContents {
  id: number
  sent: Array<[string, ...unknown[]]>
  destroyed: boolean
  windowOpenHandler: ((details: { url: string }) => { action: string }) | null
  listeners: Map<string, (...args: unknown[]) => void>
  isDestroyed(): boolean
  setWindowOpenHandler(handler: (details: { url: string }) => { action: string }): void
  loadURL(url: string): Promise<void>
  getURL(): string
  send(channel: string, ...args: unknown[]): void
  on(event: string, listener: (...args: unknown[]) => void): void
  once(event: string, listener: (...args: unknown[]) => void): void
}

let nextId = 1
function fakeContents(): FakeContents {
  const contents: FakeContents = {
    id: nextId++,
    sent: [],
    destroyed: false,
    windowOpenHandler: null,
    listeners: new Map(),
    isDestroyed: () => contents.destroyed,
    setWindowOpenHandler: (handler) => {
      contents.windowOpenHandler = handler
    },
    loadURL: async () => {},
    getURL: () => '',
    send: (channel, ...args) => {
      contents.sent.push([channel, ...args])
    },
    on: (event, listener) => {
      contents.listeners.set(event, listener)
    },
    once: (event, listener) => {
      contents.listeners.set(event, listener)
    },
  }
  return contents
}

vi.mock('electron', () => ({
  app: {
    on: vi.fn(),
    whenReady: () => new Promise(() => {}),
    getPath: (name: string) => join(tmpdir(), `mindmap-test-${name}`),
    getLocale: () => 'en-US',
  },
  dialog: {
    showSaveDialog: (...args: unknown[]) => showSaveDialog(...args),
    showMessageBox: (...args: unknown[]) => showMessageBox(...args),
  },
  shell: { openExternal: vi.fn() },
  protocol: { handle: vi.fn(), registerSchemesAsPrivileged: vi.fn() },
  net: {},
  BrowserWindow: { fromWebContents: () => null, getFocusedWindow: () => null },
  WebContentsView: class {
    webContents = fakeContents()
  },
  ipcMain: {
    handle: (channel: string, fn: Handler) => handlers.set(channel, fn),
    on: (channel: string, fn: Handler) => handlers.set(channel, fn),
    removeHandler: vi.fn(),
  },
}))

import { setOpenPathProbe } from '@genoffice/electron-utils'
import { withDocumentWriteLock } from '@genoffice/electron-utils/atomic-write'
import { onDocumentWritten, type DocumentWritten } from '@genoffice/electron-utils/document-saved'
import { createXmindDocument } from '@genoffice/xmind-engine'
import {
  configureMindmapRuntime,
  createMindmapView,
  mindmapFileRenamed,
  setMindmapFileSavedHook,
} from '../src/main/mindmap-main'
import { MINDMAP_CHANNELS } from '../src/shared/ipc'
import type { OpenFileResult, SaveMindmapResult } from '../src/shared/ipc'

let dir: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'genoffice-mindmap-save-conflict-'))
  showMessageBox.mockReset()
  showSaveDialog.mockReset()
})

afterEach(() => {
  setOpenPathProbe(null)
  rmSync(dir, { recursive: true, force: true })
})

async function mapBytes(rootTitle: string): Promise<Uint8Array> {
  const document = await createXmindDocument({ sheetTitle: 'Sheet 1', rootTitle })
  return document.save()
}

const view = (openPath: string): FakeContents =>
  createMindmapView(openPath).webContents as unknown as FakeContents

const open = (contents: FakeContents, path: string) =>
  handlers.get(MINDMAP_CHANNELS.openFile)!({ sender: contents }, path) as Promise<OpenFileResult>

const save = (contents: FakeContents, request: unknown) =>
  handlers.get(MINDMAP_CHANNELS.save)!({ sender: contents }, request) as Promise<SaveMindmapResult>

const externalWrite = async (path: string): Promise<Buffer> => {
  const bytes = Buffer.from(await mapBytes('Changed by the other pane'))
  writeFileSync(path, bytes)
  return bytes
}

/** A view whose renderer opened the file, which records the disk state */
async function openedView(path: string): Promise<FakeContents> {
  const contents = view(path)
  expect((await open(contents, path)).status).toBe('ok')
  return contents
}

describe('opening a map', () => {
  it('reads the file once: its content also gives the recorded disk state', async () => {
    const path = join(dir, 'map.xmind')
    const original = Buffer.from(await mapBytes('Original'))
    writeFileSync(path, original)
    fileReads.mockClear()
    const contents = await openedView(path)
    expect(fileReads.mock.calls.filter(([read]) => read === path)).toHaveLength(1)

    setOpenPathProbe((each) => each === path)
    const mine = { bytes: await mapBytes('Edited here'), mode: 'save', auto: true }
    // another pane's write: the recorded state is there, and an automatic save stands down
    await externalWrite(path)
    expect(await save(contents, mine)).toEqual({ ok: false, error: 'external-modified' })
    // the file as it was read, written again: the recorded state is that content's
    writeFileSync(path, original)
    expect(await save(contents, mine)).toEqual({ ok: true, path })
    expect(showMessageBox).not.toHaveBeenCalled()
  })
})

describe('a save with no copy pair is unchanged', () => {
  it('does not ask anything even when another program changed the disk', async () => {
    const path = join(dir, 'map.xmind')
    writeFileSync(path, await mapBytes('Original'))
    const contents = await openedView(path)
    await externalWrite(path)

    const edited = await mapBytes('Edited here')
    expect(await save(contents, { bytes: edited, mode: 'save' })).toEqual({ ok: true, path })
    expect(readFileSync(path).equals(Buffer.from(edited))).toBe(true)
    expect(showMessageBox).not.toHaveBeenCalled()
  })
})

describe('a copy pair holds this map (the path is open in another pane)', () => {
  it('defers an automatic save silently, keeping the sibling pane’s bytes', async () => {
    const path = join(dir, 'map.xmind')
    writeFileSync(path, await mapBytes('Original'))
    const contents = await openedView(path)
    const sibling = await externalWrite(path)
    setOpenPathProbe((each) => each === path)

    const edited = await mapBytes('Edited here')
    expect(await save(contents, { bytes: edited, mode: 'save', auto: true })).toEqual({
      ok: false,
      error: 'external-modified',
    })
    expect(showMessageBox).not.toHaveBeenCalled()
    expect(readFileSync(path).equals(sibling)).toBe(true)
  })

  it('asks before a manual save, and cancel keeps the disk copy', async () => {
    const path = join(dir, 'map.xmind')
    writeFileSync(path, await mapBytes('Original'))
    const contents = await openedView(path)
    const sibling = await externalWrite(path)
    setOpenPathProbe((each) => each === path)
    showMessageBox.mockResolvedValue({ response: 1, checkboxChecked: false })

    const edited = await mapBytes('Edited here')
    expect(await save(contents, { bytes: edited, mode: 'save' })).toEqual({
      ok: false,
      error: 'external-modified',
    })
    expect(showMessageBox).toHaveBeenCalledTimes(1)
    expect(showMessageBox.mock.calls[0]![0]).toMatchObject({ type: 'warning' })
    expect(readFileSync(path).equals(sibling)).toBe(true)
  })

  it('writes byte for byte when the user overwrites, and the next save asks nothing', async () => {
    const path = join(dir, 'map.xmind')
    writeFileSync(path, await mapBytes('Original'))
    const contents = await openedView(path)
    await externalWrite(path)
    setOpenPathProbe((each) => each === path)
    showMessageBox.mockResolvedValue({ response: 0, checkboxChecked: false })

    const edited = await mapBytes('Edited here')
    expect(await save(contents, { bytes: edited, mode: 'save' })).toEqual({ ok: true, path })
    expect(readFileSync(path).equals(Buffer.from(edited))).toBe(true)

    // the record was refreshed on save: the disk still matches it, so no second question
    const again = await mapBytes('Edited again')
    expect(await save(contents, { bytes: again, mode: 'save' })).toEqual({ ok: true, path })
    expect(readFileSync(path).equals(Buffer.from(again))).toBe(true)
    expect(showMessageBox).toHaveBeenCalledTimes(1)
  })

  it('asks nothing while the disk still matches this copy’s own record', async () => {
    const path = join(dir, 'map.xmind')
    writeFileSync(path, await mapBytes('Original'))
    const contents = await openedView(path)
    setOpenPathProbe((each) => each === path)

    const edited = await mapBytes('Edited here')
    expect(await save(contents, { bytes: edited, mode: 'save' })).toEqual({ ok: true, path })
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
    setMindmapFileSavedHook(() => {})
    configureMindmapRuntime({ preloadPath: '' })
  })

  const savedMap = async (): Promise<{ path: string; contents: FakeContents }> => {
    const path = join(dir, 'map.xmind')
    writeFileSync(path, await mapBytes('Original'))
    return { path, contents: await openedView(path) }
  }
  const untitled = () => createMindmapView().webContents as unknown as FakeContents

  it('an ordinary save and an automatic one, each as what it was', async () => {
    const { path, contents } = await savedMap()
    const bytes = await mapBytes('Edited')
    await save(contents, { bytes, mode: 'save' })
    expect(await told()).toEqual([{ path, webContentsId: contents.id, auto: false }])
    await save(contents, { bytes, mode: 'save', auto: true })
    expect(await told()).toEqual([{ path, webContentsId: contents.id, auto: true }])
  })

  it('Save As, under the new path', async () => {
    const { contents } = await savedMap()
    const filePath = join(dir, 'copy.xmind')
    showSaveDialog.mockResolvedValue({ canceled: false, filePath })
    await save(contents, { bytes: await mapBytes('Edited'), mode: 'saveAs' })
    expect(await told()).toEqual([{ path: filePath, webContentsId: contents.id, auto: false }])
  })

  it('a first save, where the shell moved the new file to', async () => {
    const contents = untitled()
    const moved = join(dir, 'moved.xmind')
    showSaveDialog.mockResolvedValue({ canceled: false, filePath: join(dir, 'new.xmind') })
    setMindmapFileSavedHook((wc, saved) => {
      renameSync(saved, moved)
      mindmapFileRenamed(wc, saved, moved)
    })
    await save(contents, { bytes: await mapBytes('New'), mode: 'save' })
    expect(await told()).toEqual([{ path: moved, webContentsId: contents.id, auto: false }])
  })

  it('a first save the project folder took', async () => {
    const made = join(dir, 'made.xmind')
    configureMindmapRuntime({
      preloadPath: '',
      writeNewDocument: async (_id, _name, bytes) => {
        writeFileSync(made, bytes)
        return made
      },
    })
    const contents = untitled()
    const bytes = await mapBytes('Made')
    await handlers.get(MINDMAP_CHANNELS.saveIntoProject)!({ sender: contents }, { bytes })
    expect(await told()).toEqual([{ path: made, webContentsId: contents.id, auto: false }])
  })

  it('nothing for a save that was cancelled, declined, failed or an export', async () => {
    const { path, contents } = await savedMap()
    const bytes = await mapBytes('Edited')
    showSaveDialog.mockResolvedValue({ canceled: true })
    await save(contents, { bytes, mode: 'saveAs' })
    showSaveDialog.mockResolvedValue({ canceled: false, filePath: join(dir, 'map.pdf') })
    expect(await save(contents, { bytes, mode: 'saveAs' })).toHaveProperty('export')
    await externalWrite(path)
    setOpenPathProbe((each) => each === path)
    showMessageBox.mockResolvedValue({ response: 1 })
    await save(contents, { bytes, mode: 'save' })
    await save(contents, { bytes, mode: 'save', auto: true })
    setOpenPathProbe(null)
    rmSync(dir, { recursive: true, force: true })
    expect(await save(contents, { bytes, mode: 'save' })).toMatchObject({ ok: false })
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

  const openedMap = async (): Promise<{ path: string; contents: FakeContents }> => {
    const path = join(dir, 'map.xmind')
    writeFileSync(path, await mapBytes('Original'))
    return { path, contents: await openedView(path) }
  }

  it('an automatic save that waited for another writer leaves what that one wrote', async () => {
    const { path, contents } = await openedMap()
    const theirs = Buffer.from(await mapBytes('Another writer'))
    const other = otherWriter(path, () => writeFileSync(path, theirs))
    const saving = save(contents, { bytes: await mapBytes('Mine'), mode: 'save', auto: true })
    await pause()
    other.finish()
    expect(await saving).toEqual({ ok: false, error: 'external-modified' })
    expect(readFileSync(path).equals(theirs)).toBe(true)
    expect(showMessageBox).not.toHaveBeenCalled()
  })

  it('a manual save asks about it, and keeps nobody waiting while it asks', async () => {
    const { path, contents } = await openedMap()
    showMessageBox.mockImplementation(async () => {
      // hangs when the question is asked with the lock in hand
      await withDocumentWriteLock(path, async () => {})
      return { response: 0 }
    })
    const theirs = await mapBytes('Another writer')
    const mine = await mapBytes('Mine')
    const other = otherWriter(path, () => writeFileSync(path, theirs))
    const saving = save(contents, { bytes: mine, mode: 'save' })
    await pause()
    other.finish()
    expect(await saving).toEqual({ ok: true, path })
    expect(showMessageBox).toHaveBeenCalledTimes(1)
    expect(readFileSync(path).equals(Buffer.from(mine))).toBe(true)
  })

  it('a save that follows another of the same copy asks nothing', async () => {
    const { path, contents } = await openedMap()
    const second = await mapBytes('Second')
    const other = otherWriter(path, () => {})
    const saves = [save(contents, { bytes: await mapBytes('First'), mode: 'save', auto: true })]
    await pause()
    saves.push(save(contents, { bytes: second, mode: 'save' }))
    await pause()
    other.finish()
    expect(await Promise.all(saves)).toEqual([
      { ok: true, path },
      { ok: true, path },
    ])
    expect(readFileSync(path).equals(Buffer.from(second))).toBe(true)
    expect(showMessageBox).not.toHaveBeenCalled()
  })
})
