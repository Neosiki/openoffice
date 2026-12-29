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
  clipboard: {},
  ipcMain: {
    handle: (channel: string, fn: (...args: never[]) => unknown) => handlers.set(channel, fn),
    on: () => {},
    removeHandler: () => {},
  },
  BrowserWindow: class {},
  webContents: { getAllWebContents: () => [], fromId: () => null },
  Menu: { buildFromTemplate: () => ({}), setApplicationMenu: () => {} },
  session: {
    defaultSession: { protocol: { handle: () => {} }, setDisplayMediaRequestHandler: () => {} },
  },
  nativeImage: {},
  shell: {},
  desktopCapturer: { getSources: async () => [] },
  WebContentsView: class {},
}))
vi.mock('../src/main/shaped-metrics', () => ({
  shapedMetricsReady: async () => {},
  refineComplexWidths: async () => {},
  complexScriptOf: () => null,
  initShapedMetrics: () => {},
  gtMeasure: () => null,
  gtVersion: () => 0,
  shapedFamily: () => null,
  shapedMeasure: () => null,
}))

import {
  addElement,
  createBlankPptx,
  groupElements,
  materializeSlide,
  openPptx,
  type GroupElement,
  type SlideElement,
  type TextElement,
} from '@genoffice/pptx-engine'
import { applySessionTxn, registerSlidesIpc } from '../src/main/slides-main'
import { sessions, type Session } from '../src/main/session-state'

const WC = 1
const event = { sender: { id: WC } } as never
const ipc = (channel: string, ...args: unknown[]): unknown =>
  (handlers.get(channel) as (...a: unknown[]) => unknown)(event, ...args)

const PT = 12700
const LINE = 18 * 1.2 * PT
let session: Session

beforeAll(() => {
  registerSlidesIpc()
})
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

const slide = () => session.opened.deck.slides[0]!
function box(autoFit: 'shrink' | 'resize', anchor: 't' | 'ctr' = 't', y = 200): TextElement {
  const el = addElement(slide(), {
    kind: 'textbox',
    offset: { x: 100 * PT, y: y * PT, cx: 300 * PT, cy: 60 * PT },
    paragraphs: [{ runs: [{ text: 'one', fontSize: 18 }] }],
    bodyPr: { autoFit, anchor },
  }) as TextElement
  return el
}
const type = (sourceId: string, lines: number, groupId?: string) =>
  ipc('slides:edit-text', {
    slideIndex: 0,
    sourceId,
    paragraphs: Array.from({ length: lines }, () => ({
      runs: [{ text: 'one', fontSize: 18, srcRun: 0 }],
      srcPara: 0,
    })),
    ...(groupId ? { groupId } : {}),
  })
const at = (el: SlideElement) => ({ ...el.transform.offset })
const live = (id: string) => slide().elements.find((e) => e.id === id) as TextElement

describe('editing the text of a box', () => {
  it('makes one that follows its text as tall as the text, around the side it is held to', () => {
    const top = box('resize')
    const middle = box('resize', 'ctr', 350)
    const centre = at(middle).y + at(middle).cy / 2
    for (const el of [top, middle]) type(el.id, 6)
    const { y, cy } = at(live(top.id))
    expect(y).toBe(200 * PT)
    expect(cy).toBeGreaterThan(6 * LINE)
    expect(cy).toBeLessThan(6 * LINE + 10 * PT)
    expect(at(live(middle.id)).y + at(live(middle.id)).cy / 2).toBeCloseTo(centre, -2)
    // the new size is part of the edit: one step back undoes both
    ipc('slides:undo')
    expect(at(live(middle.id)).cy).toBe(60 * PT)
  })

  it('shrinks text that no longer fits, and lets it grow back', () => {
    const el = box('shrink')
    type(el.id, 6)
    expect(live(el.id).text!.fontScale).toBeLessThan(1)
    expect(live(el.id).anchor.originalXml).toMatch(/<a:normAutofit fontScale="\d+"/)
    expect(at(live(el.id)).cy).toBe(60 * PT)
    type(el.id, 1)
    expect(live(el.id).anchor.originalXml).toContain('<a:normAutofit/>')
  })

  it('does both to the members of a group, whose frame goes along', () => {
    const ids = [box('resize').id, box('shrink', 't', 300).id]
    groupElements(session.opened, 0, ids)
    const group = () => slide().elements.find((e) => e.type === 'group') as GroupElement
    const before = at(group())
    for (const i of [0, 1]) type(group().children[i]!.id, 9, group().id)
    const [grown, shrunk] = group().children as TextElement[]
    expect(at(grown!).cy).toBeGreaterThan(9 * LINE)
    expect(at(group()).cy).toBeGreaterThan(before.cy)
    expect(shrunk!.text!.fontScale).toBeLessThan(1)
    expect(group().anchor.originalXml).toMatch(/<a:normAutofit fontScale="\d+"/)
  })
})

describe('giving a box another size', () => {
  const drag = (el: TextElement, w: number, h: number, dx = 0) => {
    const px = (emu: number) => (emu / 9525) * (1280 / (session.opened.deck.size.cx / 9525))
    const o = at(el)
    return ipc('slides:edit-transform', {
      slideIndex: 0,
      sourceId: el.id,
      xPx: px(o.x) + dx,
      yPx: px(o.y),
      wPx: px(o.cx) * w,
      hPx: px(o.cy) * h,
      rotationDeg: 0,
      fitWidthPx: 1280,
    })
  }

  it('fits the text to it, or it to the text', () => {
    const shrinks = box('shrink')
    type(shrinks.id, 2)
    expect(live(shrinks.id).text!.fontScale).toBeUndefined()
    drag(live(shrinks.id), 1, 0.4)
    expect(live(shrinks.id).text!.fontScale).toBeLessThan(1)
    const follows = box('resize')
    drag(live(follows.id), 1, 5)
    expect(at(live(follows.id)).cy).toBeLessThan(2 * LINE)
  })

  it('leaves a box alone that only moves', () => {
    const el = box('resize')
    drag(live(el.id), 1, 1, 50)
    expect(at(live(el.id)).cy).toBe(60 * PT)
  })
})

describe('a batch of AI edits', () => {
  it('fits the text of a new box and of one it types into', () => {
    const el = box('shrink')
    const long = Array.from({ length: 8 }, () => ({ runs: [{ text: 'one', fontSize: 18 }] }))
    const r = applySessionTxn(session, {
      ops: [
        { op: 'setText', target: { slide: 0, el: el.id }, paragraphs: long },
        {
          op: 'addElement',
          target: { slide: 0 },
          kind: 'textbox',
          offset: { x: 0, y: 0, cx: 300 * PT, cy: 60 * PT },
          paragraphs: long,
          bodyPr: { autoFit: 'shrink' },
        },
      ],
    } as never)
    expect(r!.applied).toBe(true)
    const texts = slide().elements.map((e) => (e as TextElement).text!)
    expect(texts).toHaveLength(2)
    for (const text of texts) expect(text.fontScale).toBeLessThan(1)
  })
})

describe('a change of level', () => {
  it('refits the box although the slide is read again', () => {
    const el = box('resize')
    materializeSlide(session.opened, 0)
    const id = slide().elements[0]!.id
    expect(id).not.toBe(el.id)
    ipc('slides:edit-text', {
      slideIndex: 0,
      sourceId: id,
      paragraphs: Array.from({ length: 6 }, () => ({
        runs: [{ text: 'one', fontSize: 18, srcRun: 0 }],
        srcPara: 0,
        level: 1,
      })),
    })
    expect(at(slide().elements[0]!).cy).toBeGreaterThan(6 * LINE)
  })
})
