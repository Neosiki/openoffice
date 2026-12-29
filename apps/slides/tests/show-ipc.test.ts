// The show's settings, the ink it leaves and the actions of objects, from the window to the file.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

const handlers = vi.hoisted(() => new Map<string, (...args: never[]) => unknown>())
/** What the file question was answered with, what was asked, and what was opened */
const desk = vi.hoisted(() => ({ answer: 0, asked: [] as string[], opened: [] as string[] }))

vi.mock('electron', () => ({
  app: {
    getPath: () => tmpdir(),
    getName: () => 'slides-test',
    getVersion: () => '0',
    whenReady: () => Promise.resolve(),
  },
  dialog: {
    showMessageBox: async (...args: Array<{ message?: string }>) => {
      desk.asked.push(args.at(-1)!.message!)
      return { response: desk.answer }
    },
  },
  clipboard: { writeBuffer: () => {} },
  ipcMain: {
    handle: (channel: string, fn: (...args: never[]) => unknown) => handlers.set(channel, fn),
    on: (channel: string, fn: (...args: never[]) => unknown) => handlers.set(channel, fn),
    removeHandler: () => {},
  },
  BrowserWindow: class {
    static fromWebContents = () => null
    static getFocusedWindow = () => null
  },
  webContents: { getAllWebContents: () => [], fromId: () => ({ send: () => {} }) },
  Menu: { buildFromTemplate: () => ({}), setApplicationMenu: () => {} },
  session: {
    defaultSession: { protocol: { handle: () => {} }, setDisplayMediaRequestHandler: () => {} },
  },
  nativeImage: {},
  shell: {
    openPath: async (path: string) => {
      desk.opened.push(path)
      return ''
    },
  },
  desktopCapturer: { getSources: async () => [] },
  WebContentsView: class {},
}))
// The shaping chain loads a harfbuzz wasm that cannot resolve in the unit-test env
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
  openPptx,
  patchSlideXml,
  savePptx,
} from '@genoffice/pptx-engine'
import type { PictureRenderNode, RenderSlide } from '@genoffice/pptx-render'
import { registerSlidesIpc } from '../src/main/slides-main'
import { sessions, type Session } from '../src/main/session-state'
import type { DeckShowSetup, SlideActions } from '../src/shared/ipc'

const WC = 1
const PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
let session: Session
const dir = mkdtempSync(join(tmpdir(), 'show-ipc-'))
function call<T>(channel: string, ...args: unknown[]): T {
  const handler = handlers.get(channel) as (...args: unknown[]) => unknown
  return handler({ sender: { id: WC } }, ...args) as T
}
const setup = () => call<DeckShowSetup>('slides:get-show-setup')
const shape = () => session.opened.deck.slides[0]!.elements.at(-1)!.id
const labels = {
  ask: 'open {name}?',
  warn: '',
  open: '',
  cancel: '',
  missing: 'gone',
  blocked: 'no',
}

beforeAll(() => registerSlidesIpc())
afterAll(() => rmSync(dir, { recursive: true, force: true }))
beforeEach(async () => {
  sessions.clear()
  Object.assign(desk, { answer: 0, asked: [], opened: [] })
  const opened = await openPptx(await createBlankPptx())
  addElement(opened.deck.slides[0]!, {
    kind: 'rect',
    offset: { x: 0, y: 0, cx: 900000, cy: 900000 },
    fillColor: '#111111',
  })
  session = {
    path: join(dir, 'deck.pptx'),
    fitWidthPx: 1280,
    undoStack: [],
    redoStack: [],
    opened,
  }
  sessions.set(WC, session)
})

describe('Set Up Show', () => {
  it('goes into the file in one step, and says so only when something changed', async () => {
    const next = { ...setup(), loop: true, penColor: '0000FF', mediaControls: false }
    expect(call('slides:set-show-setup', next)).toBe(true)
    expect(session.undoStack).toHaveLength(1)
    expect(call('slides:set-show-setup', next)).toBe(false)
    session.opened = await openPptx(await savePptx(session.opened))
    expect(setup()).toEqual(next)
  })

  it('keeps the custom shows, and forgets one that is taken away', () => {
    expect(call('slides:set-custom-shows', [{ id: 0, name: 'A', slideIndexes: [0] }])).toBe(true)
    expect(call('slides:set-show-setup', { ...setup(), customShow: 0 })).toBe(true)
    expect(call('slides:set-custom-shows', [])).toBe(true)
    expect(setup().customShow).toBeNull()
  })
})

describe('the ink of a show', () => {
  it('lands on its slides as ink objects, in one step', () => {
    const stroke = { points: [100, 100, 300, 200], color: 'FF0000', tool: 'pen' as const }
    const slides = call<RenderSlide[]>('slides:add-ink-to-slides', {
      fitWidthPx: 1280,
      slides: [{ slideIndex: 0, ink: { base64: PNG, strokes: [stroke] } }],
    })
    const ink = slides[0]!.nodes.at(-1) as PictureRenderNode
    expect(ink.ink).toHaveLength(1)
    expect(Math.round(ink.box.x + ink.ink![0]!.points[0]!)).toBe(100)
    expect(session.undoStack).toHaveLength(1)
    expect(patchSlideXml(session.opened.deck.slides[0]!)).toContain('contentPart')
  })
})

describe('Action Settings', () => {
  const set = (link: object, side: 'click' | 'hover' = 'click') =>
    call<{ slide: RenderSlide } | null>('slides:set-actions', {
      slideIndex: 0,
      sourceId: shape(),
      [side]: { link },
    })
  const open = (target: string) => call<Promise<boolean>>('slides:open-action-file', target, labels)

  it('writes what a click and the pointer do, and reads it back for the show', () => {
    expect(set({ kind: 'action', action: 'nextslide' })).not.toBeNull()
    expect(set({ kind: 'url', url: 'https://example.com' }, 'hover')).not.toBeNull()
    const [actions] = call<SlideActions[]>('slides:get-slide-actions', 0)
    expect(actions!.click!.link).toMatchObject({ kind: 'action', action: 'nextslide' })
    expect(actions!.hover!.link).toMatchObject({ kind: 'url' })
  })

  it('refuses a target that would run in the page or reach another machine', () => {
    expect(set({ kind: 'url', url: 'javascript:alert(1)' })).toBeNull()
    expect(set({ kind: 'file', target: 'file://server/share/a.docx' })).toBeNull()
    expect(session.undoStack).toHaveLength(0)
  })

  it('opens a file beside the deck only after a yes', async () => {
    writeFileSync(join(dir, 'a.txt'), 'x')
    desk.answer = 1
    expect(await open('a.txt')).toBe(false)
    expect(desk.opened).toEqual([])
    desk.answer = 0
    expect(await open('a.txt')).toBe(true)
    expect(desk.asked).toEqual(['open a.txt?', 'open a.txt?'])
    expect(desk.opened).toEqual([join(dir, 'a.txt')])
  })

  it('never opens a program, whatever the answer, nor what is not there', async () => {
    writeFileSync(join(dir, 'a.bat'), 'x')
    expect(await open('a.bat')).toBe(false)
    expect(await open('b.docx')).toBe(false)
    expect(desk.asked).toEqual(['no', 'gone'])
    expect(desk.opened).toEqual([])
  })
})
