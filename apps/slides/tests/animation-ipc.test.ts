// What the main process tells the Animations tab and the show: a preview that leaves the deck
// alone, and the settings each slide is turned by.
import { tmpdir } from 'node:os'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

const handlers = new Map<string, (...args: never[]) => unknown>()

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
    on: () => {},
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
  openPptx,
  readShowSetup,
  setShowSetup,
  setSlideAdvanceTime,
  setSlideTransition,
  setSlideTransitionOptions,
} from '@genoffice/pptx-engine'
import { registerSlidesIpc } from '../src/main/slides-main'
import { sessions, type Session } from '../src/main/session-state'
import type { AnimationItem, SetAnimationsOp, ShowTiming } from '../src/shared/ipc'

const WC = 1
let session: Session
let boxId: string
const slide = () => session.opened.deck.slides[0]!
function call<T>(channel: string, ...args: unknown[]): T {
  const handler = handlers.get(channel) as (...args: unknown[]) => unknown
  return handler({ sender: { id: WC } }, ...args) as T
}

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
  boxId = addElement(slide(), {
    kind: 'textbox',
    offset: { x: 914400, y: 914400, cx: 3657600, cy: 1828800 },
    paragraphs: [{ runs: [{ text: 'One' }] }, { runs: [{ text: 'Two' }] }],
  }).id
})

const effect = (patch: Partial<AnimationItem> = {}): Omit<AnimationItem, 'targetName'> => ({
  sourceId: boxId,
  effect: 'fade',
  trigger: 'onClick',
  durationMs: 500,
  delayMs: 0,
  ...patch,
})
const op = (...items: Array<Omit<AnimationItem, 'targetName'>>): SetAnimationsOp => ({
  slideIndex: 0,
  items,
})

describe('slides:preview-animations', () => {
  it('hands back the effects as the show would play them, and leaves the deck as it was', () => {
    const before = slide().bodySuffix
    const [spin] = call<AnimationItem[]>(
      'slides:preview-animations',
      op(effect({ effect: 'spin' })),
    )
    expect(spin).toMatchObject({ sourceId: boxId, effect: 'spin', durationMs: 500 })
    expect(slide().bodySuffix).toBe(before)
    expect(session.undoStack).toHaveLength(0)
    expect(call<AnimationItem[]>('slides:get-animations', 0)).toEqual([])
  })

  it('plays only what is asked for, not what the slide already has', () => {
    expect(call('slides:set-animations', op(effect(), effect({ effect: 'spin' })))).toBe(true)
    const shown = call<AnimationItem[]>('slides:preview-animations', op(effect({ effect: 'zoom' })))
    expect(shown.map((a) => a.effect)).toEqual(['zoom'])
    expect(call<AnimationItem[]>('slides:get-animations', 0).map((a) => a.effect)).toEqual([
      'fade',
      'spin',
    ])
  })

  it('leaves out an effect on an object that is not there', () => {
    expect(call('slides:preview-animations', op(effect({ sourceId: 'gone' })))).toEqual([])
    expect(call('slides:preview-animations', { slideIndex: 7, items: [effect()] })).toEqual([])
  })
})

describe('the steps of an effect laid out by paragraph', () => {
  it('come back from the file as they were set, the background first', () => {
    const steps = [
      effect({ background: true }),
      effect({ paragraph: 0 }),
      effect({ paragraph: 1, trigger: 'withPrev' }),
    ]
    call('slides:set-animations', op(...steps))
    expect(
      call<AnimationItem[]>('slides:get-animations', 0).map((a) => [
        a.background ?? a.paragraph,
        a.trigger,
      ]),
    ).toEqual([
      [true, 'onClick'],
      [0, 'onClick'],
      [1, 'withPrev'],
    ])
  })
})

describe('what a show is run by', () => {
  it('each slide says how it is come into, how long it stays and whether a click turns it', () => {
    expect(call<ShowTiming[]>('slides:get-show-timings')).toEqual([
      {
        advanceMs: null,
        advanceOnClick: true,
        transition: { kind: 'none', variant: null, durationMs: null },
      },
    ])
    setSlideTransition(slide(), 'push')
    setSlideTransitionOptions(slide(), {
      variant: 'fromLeft',
      durationMs: 1500,
      advanceOnClick: false,
    })
    setSlideAdvanceTime(slide(), 4000)
    expect(call<ShowTiming[]>('slides:get-show-timings')[0]).toMatchObject({
      advanceMs: 4000,
      advanceOnClick: false,
      transition: { kind: 'push', variant: 'fromLeft', durationMs: 1500 },
    })
  })

  it('the file says whether its timings are used and whether it starts over', () => {
    expect(call('slides:get-show-setup')).toMatchObject({ useTimings: true, loop: false })
    setShowSetup(session.opened, {
      ...readShowSetup(session.opened),
      useTimings: false,
      loop: true,
    })
    expect(call('slides:get-show-setup')).toMatchObject({ useTimings: false, loop: true })
  })
})
