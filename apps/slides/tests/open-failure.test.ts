/**
 * A file that does not open: the view is told why, no deck takes its place, and the file stays
 * queued so that "Open again" reads it once more.
 */
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import JSZip from 'jszip'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const handlers = new Map<string, (...args: never[]) => unknown>()

vi.mock('electron', () => {
  let nextId = 1
  /** Whatever a view asks of its webContents while being set up answers nothing */
  const fakeContents = (): object =>
    new Proxy({ id: nextId++, isDestroyed: () => false } as Record<string, unknown>, {
      get: (own, key: string) => own[key] ?? (() => undefined),
    })
  return {
    app: {
      getPath: () => tmpdir(),
      getName: () => 'slides-test',
      getVersion: () => '0',
      whenReady: () => Promise.resolve(),
      addRecentDocument: () => {},
    },
    dialog: { showMessageBox: async () => ({ response: 0 }) },
    clipboard: { writeBuffer: () => {} },
    ipcMain: {
      handle: (channel: string, fn: (...args: never[]) => unknown) => handlers.set(channel, fn),
      on: () => {},
      removeHandler: () => {},
    },
    BrowserWindow: class {
      static getFocusedWindow = (): null => null
      static getAllWindows = (): never[] => []
    },
    webContents: { getAllWebContents: () => [], fromId: () => null },
    Menu: { buildFromTemplate: () => ({}), setApplicationMenu: () => {} },
    session: {
      defaultSession: { protocol: { handle: () => {} }, setDisplayMediaRequestHandler: () => {} },
    },
    nativeImage: {},
    shell: {},
    desktopCapturer: { getSources: async () => [] },
    WebContentsView: class {
      webContents = fakeContents()
      setBackgroundColor(): void {}
    },
  }
})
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

import { createBlankPptx, openPptx } from '@genoffice/pptx-engine'
import { createSlidesView } from '../src/main/slides-main'
import { openFailureReason } from '../src/main/open-failure'
import { sessions } from '../src/main/session-state'
import { fileSizeText } from '../src/renderer/components/OpenFailed'
import type { OpenFailure, OpenResult } from '../src/shared/ipc'

const failureOf = (bytes: Uint8Array): Promise<unknown> =>
  openPptx(bytes).then(
    () => 'opened',
    (error: unknown) => openFailureReason(error),
  )

/** The size a part claims in the zip directory; the reader refuses it before inflating anything */
async function claiming(bytes: Uint8Array, part: string, size: number): Promise<Uint8Array> {
  const out = Buffer.from(bytes)
  for (let i = 0; (i = out.indexOf('PK\x01\x02', i, 'latin1')) >= 0; i += 46) {
    const name = out.toString('utf8', i + 46, i + 46 + out.readUInt16LE(i + 28))
    if (name === part) out.writeUInt32LE(size, i + 24)
  }
  return new Uint8Array(out)
}

describe('openFailureReason', () => {
  it('tells a package over the limits from a damaged one', async () => {
    const deck = await createBlankPptx()
    expect(await failureOf(deck)).toBe('opened')
    const huge = await claiming(deck, 'ppt/presentation.xml', 600 * 1024 * 1024)
    expect(await failureOf(huge)).toBe('too-large')
    expect(await failureOf(new TextEncoder().encode('%PDF-1.7 not a deck'))).toBe('damaged')
    expect(await failureOf(deck.slice(0, deck.length / 2))).toBe('damaged')
    const word = new JSZip()
    word.file('word/document.xml', '<w:document/>')
    expect(await failureOf(await word.generateAsync({ type: 'uint8array' }))).toBe('damaged')
  })

  it('reads the codes the file system answers with', () => {
    const coded = (code: string): Error => Object.assign(new Error(code), { code })
    expect(openFailureReason(coded('ENOENT'))).toBe('missing')
    expect(openFailureReason(coded('EBUSY'))).toBe('blocked')
    expect(openFailureReason(coded('EACCES'))).toBe('blocked')
    expect(openFailureReason(coded('ERR_FS_FILE_TOO_LARGE'))).toBe('too-large')
    expect(openFailureReason(new RangeError('Array buffer allocation failed'))).toBe('too-large')
  })
})

describe('opening a tab on a file that does not open', () => {
  let dir: string
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'slides-open-failure-'))
    sessions.clear()
  })
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  const open = (view: ReturnType<typeof createSlidesView>) =>
    (
      handlers.get('slides:consume-pending-open') as unknown as (
        e: { sender: unknown },
        width: number,
      ) => Promise<OpenResult | OpenFailure | null>
    )({ sender: view.webContents }, 1280)

  it('says why, opens nothing in its place, and opens the file once it is mended', async () => {
    const path = join(dir, 'Lesson.pptx')
    writeFileSync(path, 'not a deck')
    const view = createSlidesView(path)
    expect(await open(view)).toEqual({
      failed: true,
      name: 'Lesson.pptx',
      sizeBytes: 10,
      reason: 'damaged',
    })
    expect(sessions.has(view.webContents.id)).toBe(false)

    const good = join(dir, 'good.pptx')
    writeFileSync(good, await createBlankPptx())
    copyFileSync(good, path)
    expect(await open(view)).toMatchObject({ path })
    expect(sessions.get(view.webContents.id)?.path).toBe(path)
    // opened: nothing is queued any more, the session answers
    expect(await open(view)).toMatchObject({ path })
  })

  it('reports a file that is gone instead of a blank deck under its name', async () => {
    const view = createSlidesView(join(dir, 'moved.pptx'))
    expect(await open(view)).toEqual({
      failed: true,
      name: 'moved.pptx',
      sizeBytes: null,
      reason: 'missing',
    })
  })

  it('reports a file it declined to read (a renamed .ppt) and keeps it for another try', async () => {
    const path = join(dir, 'old.pptx')
    writeFileSync(path, Buffer.from('d0cf11e0a1b11ae1'.padEnd(1024, '0'), 'hex'))
    const view = createSlidesView(path)
    expect(await open(view)).toMatchObject({ reason: 'declined' })
    expect(await open(view)).toMatchObject({ reason: 'declined' })
  })

  it('still starts a blank deck when no file was asked for', async () => {
    expect(await open(createSlidesView())).toBeNull()
  })
})

it('writes the size the way file explorers do', () => {
  expect(fileSizeText(10)).toBe('1 MB')
  expect(fileSizeText(624 * 1024 * 1024)).toBe('624 MB')
  expect(fileSizeText(4.05 * 1024 ** 3)).toBe('4.0 GB')
  expect(fileSizeText(null)).toBe('?')
})
