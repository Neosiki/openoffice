// Grid and guides kept in the deck, and how the arrow keys go into its history.
import { tmpdir } from 'node:os'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

const handlers = vi.hoisted(() => new Map<string, (...args: never[]) => unknown>())

vi.mock('electron', () => ({
  app: {
    getPath: () => tmpdir(),
    getName: () => 'slides-test',
    getVersion: () => '0',
    whenReady: () => Promise.resolve(),
  },
  dialog: {},
  clipboard: { writeBuffer: () => {} },
  ipcMain: {
    handle: (channel: string, fn: (...args: never[]) => unknown) => handlers.set(channel, fn),
    on: (channel: string, fn: (...args: never[]) => unknown) => handlers.set(channel, fn),
    removeHandler: () => {},
  },
  BrowserWindow: class {},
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
  addTable,
  createBlankPptx,
  openPptx,
  readViewSettings,
  savePptx,
} from '@genoffice/pptx-engine'
import type { RenderSlide } from '@genoffice/pptx-render'
import { registerSlidesIpc } from '../src/main/slides-main'
import { sessions, type Session } from '../src/main/session-state'
import type { DeckViewSettings, InheritedGuides } from '../src/shared/ipc'

const WC = 1
let session: Session
function call<T>(channel: string, ...args: unknown[]): T {
  const handler = handlers.get(channel) as (...args: unknown[]) => unknown
  return handler({ sender: { id: WC } }, ...args) as T
}
const settings = () => call<DeckViewSettings>('slides:get-view-settings')

beforeAll(() => registerSlidesIpc())
beforeEach(async () => {
  sessions.clear()
  session = {
    path: '',
    fitWidthPx: 1280,
    undoStack: [],
    redoStack: [],
    opened: await openPptx(await createBlankPptx()),
  }
  sessions.set(WC, session)
})
afterEach(() => vi.useRealTimers())

describe('grid and guides of the deck', () => {
  const guides = [
    { axis: 'v', pos: 0.25, color: '#FF0000' },
    { axis: 'h', pos: 0.5 },
  ]

  it('are written into the file and read back from it', async () => {
    expect(
      call('slides:set-view-settings', { guides, snapToGrid: true, gridSpacingEmu: 72000 }),
    ).toBe(true)
    expect(session.metaDirty).toBe(true)
    session.opened = await openPptx(await savePptx(session.opened))
    const now = settings()
    expect(now).toMatchObject({ snapToGrid: true, gridSpacingEmu: 72000 })
    expect(now.gridSpacing).toBeCloseTo(72000 / session.opened.deck.size.cx)
    expect(now.guides?.map(({ axis, pos, color }) => [axis, pos, color])).toEqual([
      ['v', 0.25, '#FF0000'],
      ['h', 0.5, '#A4A3A4'],
    ])
    expect(call('slides:set-view-settings', { snapToGrid: true })).toBe(false)
  })

  it('stay as they are when an edit before them is undone, as in PowerPoint', () => {
    call('slides:set-hidden', { slideIndex: 0, hidden: true })
    call('slides:set-view-settings', { guides })
    expect(session.undoStack).toHaveLength(1)
    session.metaDirty = false
    expect(call<RenderSlide[]>('slides:undo')[0]!.hidden).toBeFalsy()
    expect(readViewSettings(session.opened).guides).toHaveLength(2)
    expect(session.metaDirty).toBe(true)
  })

  it('shows a slide those of its layout and master', () => {
    expect(call<InheritedGuides>('slides:inherited-guides', 0)).toEqual({ layout: [], master: [] })
  })
})

describe('presses of an arrow key', () => {
  let id: string
  const press = (nudge: string, x: number) =>
    call<RenderSlide | null>('slides:edit-transform-multi', {
      slideIndex: 0,
      fitWidthPx: 1280,
      items: [{ sourceId: id, xPx: x, yPx: 10, wPx: 100, hPx: 50, rotationDeg: 0 }],
      nudge,
      resized: false,
    })
  beforeEach(() => {
    vi.useFakeTimers()
    const offset = { x: 0, y: 95250, cx: 952500, cy: 476250 }
    id = addTable(session.opened, 0, { rows: 1, cols: 1, offset })!.elementId
  })
  const undos = () => session.undoStack.length

  it('that follow at once are one undo step; another key or a pause starts the next', () => {
    press('right', 1)
    press('right', 2)
    press('right', 3)
    expect(undos()).toBe(1)
    press('down', 3)
    expect(undos()).toBe(2)
    vi.advanceTimersByTime(1500)
    press('down', 4)
    expect(undos()).toBe(3)
    call('slides:undo')
    call('slides:undo')
    call('slides:undo')
    expect(session.opened.deck.slides[0]!.elements.at(-1)!.transform.offset.x).toBe(0)
  })

  it('do not join a step that something else came after', () => {
    press('right', 1)
    call('slides:set-hidden', { slideIndex: 0, hidden: true })
    press('right', 2)
    expect(undos()).toBe(3)
  })
})
