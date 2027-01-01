// A 3D model from the window to the file: inserted, looked at, turned, and undone.
import { tmpdir } from 'node:os'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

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

import { createBlankPptx, openPptx, patchSlideXml, solidPng } from '@genoffice/pptx-engine'
import type { RenderSlide } from '@genoffice/pptx-render'
import { registerSlidesIpc } from '../src/main/slides-main'
import { sessions, type Session } from '../src/main/session-state'
import type { Model3dState } from '../src/shared/ipc'

const WC = 1
/** A .glb holding only the JSON chunk `{}` */
const GLB = new Uint8Array(Buffer.from('Z2xURgIAAAAYAAAABAAAAEpTT057fSAg', 'base64'))
const PNG = Buffer.from(solidPng(2, 2, [1, 2, 3])).toString('base64')
let session: Session

function call<T>(channel: string, ...args: unknown[]): T {
  const handler = handlers.get(channel) as (...args: unknown[]) => unknown
  return handler({ sender: { id: WC } }, ...args) as T
}
const xml = () => patchSlideXml(session.opened.deck.slides[0]!)
const state = (id: string) => call<Model3dState>('slides:model3d-state', 0, id)
const insert = () =>
  call<{ slide: RenderSlide; sourceId: string }>('slides:add-model3d', {
    slideIndex: 0,
    bytes: GLB,
    name: 'chair',
    posterBase64: PNG,
    frame: { cx: 3000000, cy: 2000000 },
    viewport: 5000000,
    fitWidthPx: 1280,
  }).sourceId

beforeAll(() => registerSlidesIpc())
beforeEach(async () => {
  sessions.clear()
  const opened = await openPptx(await createBlankPptx())
  session = { path: '', fitWidthPx: 1280, undoStack: [], redoStack: [], opened }
  sessions.set(WC, session)
})

describe('a 3D model', () => {
  it('goes in the middle of the slide, and is read back as it is seen', () => {
    const id = insert()
    const { cx, cy } = session.opened.deck.size
    expect(state(id)).toMatchObject({
      frame: { x: (cx - 3000000) / 2, y: (cy - 2000000) / 2, cx: 3000000, cy: 2000000 },
      view: { rot: { ax: 0, ay: 0, az: 0 }, viewport: 5000000 },
      slideWidth: cx,
      newViewport: Math.round((cx * 4) / 9),
    })
    expect(call<Uint8Array>('slides:model3d-data', 0, id)).toEqual(GLB)
  })

  it('is turned in one step, with the frame it then has', () => {
    const id = insert()
    const { view, frame } = state(id)
    const before = xml()
    const op = {
      slideIndex: 0,
      sourceId: id,
      rot: { ax: 0, ay: 1800000, az: 0 },
      camera: view.camera,
      viewport: view.viewport,
      frame: { ...frame, x: frame.x - 100000, cx: frame.cx + 200000 },
      posterBase64: PNG,
    }
    call('slides:set-model3d-view', op)
    expect(session.undoStack).toHaveLength(2)
    expect(state(id)).toMatchObject({ frame: op.frame, view: { rot: op.rot, viewport: 5000000 } })
    call('slides:undo')
    expect(xml()).toBe(before)
  })

  it('is drawn anew in the same step as the pull that reshaped its frame', () => {
    const id = insert()
    const { view, frame } = state(id)
    const steps = session.undoStack.length
    call('slides:set-model3d-view', {
      slideIndex: 0,
      sourceId: id,
      ...view,
      frame,
      posterBase64: PNG,
      sameStep: true,
    })
    expect(session.undoStack).toHaveLength(steps)
  })

  it('is not taken for one when it is something else, or of another deck', () => {
    expect(state('nothing')).toBeNull()
    expect(call('slides:model3d-data', 0, 'nothing')).toBeNull()
    sessions.clear()
    expect(call('slides:screen-sources')).toEqual({ status: 'denied', sources: [] })
  })
})
