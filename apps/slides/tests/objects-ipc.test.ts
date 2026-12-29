// The Selection Pane, Lock and the colors of the theme, from the window to the file.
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
  addElement,
  createBlankPptx,
  groupElements,
  isLockedXml,
  openPptx,
  patchSlideXml,
} from '@genoffice/pptx-engine'
import type { RenderSlide } from '@genoffice/pptx-render'
import { registerSlidesIpc } from '../src/main/slides-main'
import { sessions, type Session } from '../src/main/session-state'
import type { SlideObjectRow } from '../src/shared/ipc'

const WC = 1
let session: Session
function call<T>(channel: string, ...args: unknown[]): T {
  const handler = handlers.get(channel) as (...args: unknown[]) => unknown
  return handler({ sender: { id: WC } }, ...args) as T
}
const rows = () => call<SlideObjectRow[]>('slides:list-objects', 0)
const xml = () => patchSlideXml(session.opened.deck.slides[0]!)
const locks = () => rows().map((r) => r.locked)

beforeAll(() => registerSlidesIpc())
beforeEach(async () => {
  sessions.clear()
  const opened = await openPptx(await createBlankPptx())
  const slide = opened.deck.slides[0]!
  for (const [i, kind] of ['rect', 'ellipse', 'rect'].entries())
    addElement(slide, {
      kind,
      offset: { x: i * 1000000, y: 0, cx: 900000, cy: 900000 },
      fillColor: '#111111',
    })
  session = { path: '', fitWidthPx: 1280, undoStack: [], redoStack: [], opened }
  sessions.set(WC, session)
})
afterEach(() => vi.useRealTimers())

describe('the Selection Pane', () => {
  it('lists the frontmost object first and moves one to a place in one step', () => {
    const [front, , back] = rows()
    call('slides:move-object', { slideIndex: 0, sourceId: back!.sourceId, toIndex: 2 })
    expect(rows()[0]!.sourceId).toBe(back!.sourceId)
    expect(rows()[1]!.sourceId).toBe(front!.sourceId)
    expect(session.undoStack).toHaveLength(1)
    expect(
      call('slides:move-object', { slideIndex: 0, sourceId: back!.sourceId, toIndex: 2 }),
    ).toBeNull()
  })

  it('hides several in one step, and shows them again', () => {
    const ids = rows().map((r) => r.sourceId)
    call('slides:set-objects-hidden', { slideIndex: 0, sourceIds: ids.slice(0, 2), hidden: true })
    expect(rows().map((r) => r.hidden)).toEqual([true, true, false])
    expect(session.undoStack).toHaveLength(1)
    const shown = rows().map((r) => r.sourceId)
    call('slides:set-objects-hidden', { slideIndex: 0, sourceIds: shown, hidden: false })
    expect(rows().some((r) => r.hidden)).toBe(false)
  })
})

describe('Lock', () => {
  it('goes into the file, onto what is drawn, and off again', () => {
    const [a, b] = rows()
    const drawn = call<RenderSlide>('slides:set-objects-locked', {
      slideIndex: 0,
      sourceIds: [a!.sourceId, b!.sourceId],
      locked: true,
    })
    expect(locks()).toEqual([true, true, false])
    expect(drawn.nodes.map((n) => !!n.locked)).toEqual([false, true, true])
    expect(xml().match(/<a:spLocks noGrp="1" noRot="1" noMove="1"/g)).toHaveLength(2)
    call('slides:set-objects-locked', {
      slideIndex: 0,
      sourceIds: rows().map((r) => r.sourceId),
      locked: false,
    })
    expect(locks()).toEqual([false, false, false])
  })

  it('takes the members of a group along, and frees them with it', () => {
    const ids = rows().map((r) => r.sourceId)
    groupElements(session.opened, 0, ids.slice(0, 2))
    const group = () => rows().find((r) => r.children)!
    const lock = (locked: boolean) =>
      call('slides:set-objects-locked', { slideIndex: 0, sourceIds: [group().sourceId], locked })
    lock(true)
    expect([group().locked, ...group().children!.map((c) => c.locked)]).toEqual([true, true, true])
    lock(false)
    expect([group().locked, ...group().children!.map((c) => c.locked)]).toEqual([
      false,
      false,
      false,
    ])
  })

  it('locks one member of a group alone', () => {
    groupElements(
      session.opened,
      0,
      rows()
        .map((r) => r.sourceId)
        .slice(0, 2),
    )
    const group = rows().find((r) => r.children)!
    const member = group.children![0]!
    const r = call<{ slide: RenderSlide; groupId: string }>('slides:edit-group-member', {
      slideIndex: 0,
      groupId: group.sourceId,
      members: [member.nvId],
      edit: { locked: true },
    })
    const now = rows().find((x) => x.sourceId === r.groupId)!
    expect([now.locked, ...now.children!.map((c) => c.locked)]).toEqual([false, true, false])
  })

  it('is not copied', () => {
    const [a] = rows()
    call('slides:set-objects-locked', { slideIndex: 0, sourceIds: [a!.sourceId], locked: true })
    const op = { slideIndex: 0, sourceIds: [rows()[0]!.sourceId], fitWidthPx: 1280 }
    call('slides:duplicate-elements', { ...op, dxPx: 10, dyPx: 10 })
    expect(locks()).toEqual([false, true, false, false])
    expect(isLockedXml(session.opened.deck.slides[0]!.elements.at(-1)!.anchor.originalXml)).toBe(
      false,
    )
  })
})

describe('the colors of the theme', () => {
  it('change what follows them, and nothing else', () => {
    const [front] = rows()
    const pick = { scheme: 'accent2', hex: '#123456' }
    call('slides:edit-fill', { slideIndex: 0, sourceId: front!.sourceId, fill: pick })
    expect(xml()).toContain('<a:solidFill><a:schemeClr val="accent2"/></a:solidFill>')
    const { colors, name } = call<{ name: string; colors: Record<string, string> }>(
      'slides:get-theme-colors',
    )
    const op = { name, colors: { ...colors, accent2: 'ABCDEF' }, fitWidthPx: 1280 }
    const [drawn] = call<RenderSlide[]>('slides:set-theme-colors', op)
    const color = (at: number) =>
      (drawn!.nodes[at] as never as { fill: { color: string } }).fill.color
    expect(color(2).toUpperCase()).toBe('#ABCDEF')
    expect(color(1).toUpperCase()).toBe('#111111')
    // the colors the deck has already are no step
    const steps = session.undoStack.length
    expect(call('slides:set-theme-colors', op)).toBeNull()
    expect(session.undoStack).toHaveLength(steps)
  })

  it('fill the grid of the pickers', () => {
    const grid = call<Array<Array<{ scheme: string; hex: string }>>>('slides:get-theme-palette', 0)
    expect(grid.map((r) => r.length)).toEqual([10, 10, 10, 10, 10, 10])
    expect(grid[0]!.map((c) => c.scheme).slice(0, 5)).toEqual([
      'bg1',
      'tx1',
      'bg2',
      'tx2',
      'accent1',
    ])
    expect(call('slides:get-theme-palette', null)).toBeNull()
  })
})
