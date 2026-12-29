// Another deck beside the open one: what is taken over is what was seen, as one step.
import { mkdtempSync, renameSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

let picked = ''
const handlers = new Map<string, (...args: never[]) => unknown>()

vi.mock('electron', () => ({
  app: {
    getPath: () => tmpdir(),
    getName: () => 'slides-test',
    getVersion: () => '0',
    whenReady: () => Promise.resolve(),
  },
  dialog: { showOpenDialog: async () => ({ canceled: false, filePaths: [picked] }) },
  clipboard: { writeBuffer: () => {} },
  ipcMain: {
    handle: (channel: string, fn: (...args: never[]) => unknown) => handlers.set(channel, fn),
    on: () => {},
    removeHandler: () => {},
  },
  BrowserWindow: class {
    static getFocusedWindow() {}
  },
  webContents: { getAllWebContents: () => [], fromId: () => ({ send: () => {} }) },
  Menu: { buildFromTemplate: () => ({}), setApplicationMenu: () => {} },
  session: {
    defaultSession: { protocol: { handle: () => {} }, setDisplayMediaRequestHandler: () => {} },
  },
  nativeImage: {},
  shell: {},
  desktopCapturer: { getSources: async () => [] },
  WebContentsView: class {},
}))
// The shaping chain loads a harfbuzz wasm that cannot resolve in the unit-test env;
// the pieces a text is built in are counted, not measured
vi.mock('../src/main/shaped-metrics', () => ({
  shapedMetricsReady: async () => {},
  refineComplexWidths: async () => {},
  complexScriptOf: () => null,
  initShapedMetrics: () => {},
  gtMeasure: (t: string) => ({ width: t.length * 8 }),
  gtVersion: () => 0,
  shapedFamily: () => null,
  shapedMeasure: () => ({ width: 0 }),
}))

import {
  addElement,
  createBlankPptx,
  insertBlankSlide,
  openPptx,
  savePptx,
  type DeckComparison,
  type TextElement,
} from '@genoffice/pptx-engine'
import { registerSlidesIpc } from '../src/main/slides-main'
import { sessions, type Session } from '../src/main/session-state'
import type { CompareTaken, CompareTakeOp } from '../src/shared/ipc'

const WC = 1
const sender = { id: WC, isDestroyed: () => false }
const call = async <T>(channel: string, ...args: unknown[]): Promise<T> =>
  (await handlers.get(`slides:compare-${channel}`)!(
    ...([{ sender }, ...args] as unknown as never[]),
  )) as T

const text = (words: string) => [{ runs: [{ text: words }] }]
const box = { x: 0, y: 0, cx: 914400, cy: 914400 }
let base: Uint8Array
let session: Session

const open = async (): Promise<Session> => ({
  path: '',
  opened: await openPptx(base),
  fitWidthPx: 1280,
  undoStack: [],
  redoStack: [],
})
const read = () => call<DeckComparison | null>('read')
const take = (op: CompareTakeOp) => call<CompareTaken | null>('take', op)
const firstText = () =>
  (session.opened.deck.slides[0]!.elements[0] as TextElement).text!.paragraphs[0]!.runs[0]!.text

beforeAll(async () => {
  const opened = await openPptx(await createBlankPptx())
  opened.deck.slides[0]!.elements = []
  addElement(opened.deck.slides[0]!, { kind: 'rect', offset: box, paragraphs: text('One') })
  base = await savePptx(opened)
  const other = await openPptx(base)
  const shape = other.deck.slides[0]!.elements[0] as TextElement
  shape.text!.paragraphs = text('Two')
  shape.dirty = true
  insertBlankSlide(other, 0)
  addElement(other.deck.slides[1]!, { kind: 'rect', offset: box, paragraphs: text('Last') })
  picked = join(mkdtempSync(join(tmpdir(), 'compare-')), 'other.pptx')
  writeFileSync(picked, await savePptx(other))
  registerSlidesIpc()
})
beforeEach(async () => {
  sessions.set(WC, (session = await open()))
})

describe('the deck beside the open one', () => {
  it('is read, shown and taken over in one step', async () => {
    expect(await call('pick')).toEqual({ name: 'other.pptx' })
    const found = (await read())!
    expect(found.slides.map((s) => [s.mine, s.other, s.objects.length])).toEqual([
      [0, 0, 1],
      [undefined, 1, 0],
    ])
    expect(await call('slide', 1)).toMatchObject({ nodes: [{ type: 'shape' }] })
    expect(await call('slide', 9)).toBeNull()

    const r = (await take({ all: true }))!
    expect(r.order).toHaveLength(2)
    expect(r.slides.map((s) => s.partPath).sort()).toEqual([...r.order].sort())
    expect(firstText()).toBe('Two')
    expect(session.undoStack).toHaveLength(1)
    expect(session.metaDirty).toBe(true)
  })

  it('is not taken from a list that is out of date', async () => {
    await call('pick')
    await read()
    ;(session.opened.deck.slides[0]!.elements[0] as TextElement).transform.offset.x = 99999
    session.opened.deck.slides[0]!.elements[0]!.dirtyTransform = true
    expect(await take({ all: true })).toBeNull()
    expect(session.undoStack).toHaveLength(0)
    await read()
    expect(await take({ all: true })).not.toBeNull()
  })

  it('goes with the deck it was compared with, and lets go of its file', async () => {
    await call('pick')
    expect(await read()).not.toBeNull()
    sessions.set(WC, await open())
    expect(await read()).toBeNull()
    expect(await take({ all: true })).toBeNull()
    await call('end')
    // Windows moves no file that is open
    renameSync(picked, `${picked}.moved`)
    renameSync(`${picked}.moved`, picked)
  })

  it('can be an earlier version, and says when it is none', async () => {
    expect(await call('bytes', base, 'Monday')).toEqual({ name: 'Monday' })
    expect((await read())!.slides[0]).toMatchObject({ objects: [], aspects: [] })
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(await call('bytes', new Uint8Array([1, 2, 3]), 'Broken')).toEqual({
      name: 'Broken',
      failed: true,
    })
    // the one before is still there
    expect(await read()).not.toBeNull()
  })
})
