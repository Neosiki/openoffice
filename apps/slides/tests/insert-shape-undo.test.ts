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
// The shaping chain loads a harfbuzz wasm that cannot resolve in the unit-test env;
// nothing measured here renders text.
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

import { createBlankPptx, openPptx } from '@genoffice/pptx-engine'
import { registerSlidesIpc } from '../src/main/slides-main'
import { sessions, type Session } from '../src/main/session-state'
import { insertShapeAt, setAsDefault } from '../src/renderer/insert-actions'
import type { ActionCtx } from '../src/renderer/action-context'
import type { RenderSlide } from '@genoffice/pptx-render'

const WC = 1
const event = { sender: { id: WC } } as never

/** Forward a renderer call straight into the real main-process handler. */
function ipc(channel: string, ...args: unknown[]): unknown {
  const fn = handlers.get(channel)
  if (!fn) throw new Error(`handler not registered: ${channel}`)
  return (fn as (...a: unknown[]) => unknown)(event, ...args)
}

let session: Session
let applied: RenderSlide | null

beforeAll(() => {
  // registerSlidesIpc is guarded by a module-level flag, so it must run exactly once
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
  applied = null

  // The calls land on the real handlers, so the history stack under test is the one
  // the user would actually undo.
  vi.stubGlobal('window', {
    slidesApi: {
      insertObject: (op: unknown) => ipc('slides:insert-object', op),
      setObjectDefault: (...args: unknown[]) => ipc('slides:set-object-default', ...args),
    },
  })
})

function ctx(): ActionCtx {
  return {
    slide: session.opened.deck.slides[0],
    current: 0,
    applySlide: (_i: number, updated: RenderSlide) => {
      applied = updated
    },
    setSelectedIds: () => {},
    setDirty: () => {},
  } as unknown as ActionCtx
}

function nodeCount(): number {
  return applied ? applied.nodes.length : 0
}

describe('drawing a line right-to-left is one undo step', () => {
  it('adds the line, flipped, as a single undoable insert', async () => {
    await insertShapeAt(ctx(), 'lineArrow', { x: 400, y: 100, w: 200, h: 0, flipH: true })

    expect(nodeCount()).toBe(1)
    expect(session.undoStack).toHaveLength(1)
    expect(session.opened.deck.slides[0]!.elements[0]!.transform.flipH).toBe(true)

    ipc('slides:undo')

    // one undo must drop the line outright, not merely un-flip it
    expect(session.opened.deck.slides[0]!.elements).toHaveLength(0)
    expect(session.undoStack).toHaveLength(0)
  })

  it('collapses a bottom-to-top drag into one undo step too', async () => {
    await insertShapeAt(ctx(), 'lineArrow', { x: 100, y: 400, w: 0, h: 200, flipV: true })

    expect(nodeCount()).toBe(1)
    expect(session.undoStack).toHaveLength(1)
    ipc('slides:undo')
    expect(session.opened.deck.slides[0]!.elements).toHaveLength(0)
  })

  it('keeps a plain unflipped shape insert at one undo step', async () => {
    await insertShapeAt(ctx(), 'rect', { x: 10, y: 10, w: 100, h: 100 })

    expect(nodeCount()).toBe(1)
    expect(session.undoStack).toHaveLength(1)
    ipc('slides:undo')
    expect(session.opened.deck.slides[0]!.elements).toHaveLength(0)
  })
})

const THEME = 'ppt/theme/theme1.xml'
const lastElement = () => session.opened.deck.slides[0]!.elements.at(-1)!

/** New text boxes of the deck have text of that size, and do or do not follow it. */
function keepTextBox(sz: number, body: string): void {
  const { archive } = session.opened
  const def =
    `<a:objectDefaults><a:txDef><a:spPr><a:noFill/></a:spPr>${body}<a:lstStyle><a:defPPr algn="l">` +
    `<a:defRPr sz="${sz}"/></a:defPPr></a:lstStyle></a:txDef></a:objectDefaults>`
  const xml = archive.readText(THEME)!.replace('</a:themeElements>', `$&${def}`)
  archive.entries.set(THEME, Buffer.from(xml, 'utf8'))
}

/** The box of the last element, in points. */
const boxPt = () => {
  const { x, y, cx, cy } = lastElement().transform.offset
  return [x, y, cx, cy].map((emu) => Math.round(emu / 1270) / 10)
}

describe('a new text box closes on its one line', () => {
  // 1280 px across a 13.33 in slide: 96 px to the inch
  const inch = { x: 96, y: 96, w: 96, h: 96, click: true }
  const drawn = { x: 96, y: 96, w: 192, h: 288 }

  it('after a click also across, after a drag only down', async () => {
    await insertShapeAt(ctx(), 'textbox', inch)
    const [x, y, w, h] = boxPt()
    expect([x, y, w]).toEqual([72, 72, 14.5])
    expect(h).toBeGreaterThan(24)
    expect(h).toBeLessThan(34)
    await insertShapeAt(ctx(), 'textbox', drawn)
    expect(boxPt()).toEqual([72, 72, 144, h])
    expect(session.undoStack).toHaveLength(2)
  })

  it('as high as the text the deck starts one with', async () => {
    await insertShapeAt(ctx(), 'textbox', drawn)
    const plain = boxPt()[3]!
    keepTextBox(3600, '<a:bodyPr><a:spAutoFit/></a:bodyPr>')
    await insertShapeAt(ctx(), 'textbox', drawn)
    // the insets, above and below, do not grow with it
    expect((boxPt()[3]! - 7.2) / (plain - 7.2)).toBeCloseTo(2, 1)
  })

  it('unless the deck has text boxes that stay as they are drawn', async () => {
    keepTextBox(1800, '<a:bodyPr anchor="b"><a:noAutofit/></a:bodyPr>')
    await insertShapeAt(ctx(), 'textbox', drawn)
    expect(boxPt()).toEqual([72, 72, 144, 216])
    await insertShapeAt(ctx(), 'textbox', inch)
    expect(boxPt()).toEqual([72, 72, 72, 72])
  })
})

describe('what the deck starts a new shape with', () => {
  const at = { x: 0, y: 0, w: 96, h: 96 }

  it('is what the ghost under the pointer looks like', () => {
    const look = ipc('slides:new-object-look', 0, 'rect')
    expect(look).toMatchObject({ type: 'shape', fill: { kind: 'solid', color: '#C43E1C' } })
    expect(ipc('slides:new-object-look', 0, 'lineArrow')).toMatchObject({
      stroke: { tailEnd: { type: 'triangle' } },
    })
    expect(session.opened.deck.slides[0]!.elements).toHaveLength(0)
    expect(session.undoStack).toHaveLength(0)
  })

  it('is set by a shape, and unset by undo', async () => {
    await insertShapeAt(ctx(), 'rect', at)
    const el = lastElement()
    el.anchor.originalXml = el.anchor.originalXml.replace(
      '</a:prstGeom>',
      '$&<a:solidFill><a:srgbClr val="112233"/></a:solidFill>',
    )
    await setAsDefault(ctx(), el.id)
    expect(session.metaDirty).toBe(true)
    await insertShapeAt(ctx(), 'ellipse', at)
    expect(lastElement()).toMatchObject({ fill: { type: 'solid', color: '#112233' } })
    ipc('slides:undo')
    ipc('slides:undo')
    await insertShapeAt(ctx(), 'ellipse', at)
    expect(lastElement()).toMatchObject({ fill: { type: 'solid', color: '#C43E1C' } })
  })
})
