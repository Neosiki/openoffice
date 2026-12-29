// What the main process does for the table tools: commands on a table as one undo step, a column
// fitted to its text, the pictures of the style gallery, and text scaled along with the table.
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

import {
  BUILTIN_TABLE_STYLES,
  addTable,
  createBlankPptx,
  openPptx,
  savePptx,
  type TableElement,
} from '@genoffice/pptx-engine'
import type { RenderSlide, TableRenderNode } from '@genoffice/pptx-render'
import { registerSlidesIpc } from '../src/main/slides-main'
import { sessions, type Session } from '../src/main/session-state'
import type { DeckView, TableOp, TableStyleSample } from '../src/shared/ipc'

const WC = 1
let session: Session
let id: string
const table = () =>
  session.opened.deck.slides[0]!.elements.find((el) => el.type === 'table') as TableElement
function call<T>(channel: string, ...args: unknown[]): T {
  const handler = handlers.get(channel) as (...args: unknown[]) => unknown
  return handler({ sender: { id: WC } }, ...args) as T
}
const edit = (...ops: TableOp[]) =>
  call<{ slide: RenderSlide; sourceId: string } | null>('slides:edit-table', {
    slideIndex: 0,
    sourceId: id,
    ops,
  })
const node = (slide: RenderSlide) => slide.nodes.find((n) => n.type === 'table') as TableRenderNode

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
  id = addTable(session.opened, 0, {
    rows: 3,
    cols: 3,
    offset: { x: 914400, y: 914400, cx: 6858000, cy: 1097280 },
  })!.elementId
  for (const [col, text] of ['a', 'much longer', 'c'].entries())
    call('slides:edit-table-cell', {
      slideIndex: 0,
      sourceId: id,
      row: 0,
      col,
      paragraphs: [{ runs: [{ text, fontSize: 12 }] }],
    })
  session.undoStack = []
})

describe('commands on a table', () => {
  it('runs several as one step to undo', async () => {
    const r = edit(
      { op: 'setTableColWidth', col: 0, wEmu: 1828800 },
      { op: 'setTableColWidth', col: 1, wEmu: 2743200 },
    )
    expect(r?.sourceId).toBe(table().id)
    expect(table().colWidths.slice(0, 2)).toEqual([1828800, 2743200])
    expect(session.undoStack).toHaveLength(1)
    const saved = await openPptx(await savePptx(session.opened))
    const again = saved.deck.slides[0]!.elements.find((el) => el.type === 'table') as TableElement
    expect(again.colWidths).toEqual(table().colWidths)
  })

  it('answers with the table as it is known after the command', () => {
    const r = edit({ op: 'tableStructure', kind: 'insert-row', index: 0, before: true, count: 2 })!
    expect(node(r.slide).gridY).toHaveLength(6)
    expect(node(r.slide).sourceId).toBe(r.sourceId)
    id = r.sourceId
    expect(edit({ op: 'setTableStyle', lastRow: true })).toMatchObject({
      slide: { nodes: [{ styleFlags: { lastRow: true } }] },
    })
  })

  it('goes back to what an edit was made on, whatever was picked since', () => {
    const view = (cell: number): DeckView => ({
      slide: 'ppt/slides/slide1.xml',
      ids: ['e_2'],
      cells: [{ row: cell, col: 0 }],
    })
    const shown = () => call<DeckView | null>('slides:history-view')
    call('slides:note-view', view(0))
    id = edit({ op: 'tableStructure', kind: 'insert-row', index: 0, before: false })!.sourceId
    call('slides:note-view', view(1))
    edit({ op: 'setTableStyle', lastRow: true })
    call('slides:note-view', view(2))
    call('slides:undo')
    expect(shown()).toEqual(view(1))
    call('slides:undo')
    expect(shown()).toEqual(view(0))
    call('slides:redo')
    expect(shown()).toEqual(view(0))
    call('slides:redo')
    expect(shown()).toEqual(view(1))
    call('slides:undo')
    expect(shown()).toEqual(view(1))
  })

  it('takes nothing for a table that is not there', () => {
    id = 'nothing'
    expect(edit({ op: 'setTableStyle', bandRow: false })).toBeNull()
    expect(session.undoStack).toHaveLength(0)
  })

  it('makes a column as wide as its longest line, the others and the table with it', () => {
    const before = [...table().colWidths]
    const slide = call<RenderSlide>('slides:fit-table-column', {
      slideIndex: 0,
      sourceId: id,
      col: 1,
    })
    const after = table().colWidths
    expect(after[1]).toBeLessThan(before[1]!)
    expect([after[0], after[2]]).toEqual([before[0], before[2]])
    expect(node(slide).gridX).toHaveLength(4)
    expect(table().transform.offset.cx).toBe(after.reduce((sum, w) => sum + w, 0))
  })

  it('scales the text of a table along with its size where that is asked for', () => {
    const size = () => table().rows[0]![0]!.text!.paragraphs[0]!.runs[0]!.fontSize
    const grow = (by: number, more: object = {}) => {
      const { offset } = table().transform
      const px = (emu: number) => (emu / session.opened.deck.size.cx) * 1280
      return call('slides:edit-transform', {
        slideIndex: 0,
        sourceId: table().id,
        xPx: px(offset.x),
        yPx: px(offset.y),
        wPx: px(offset.cx) * by,
        hPx: px(offset.cy) * by,
        rotationDeg: 0,
        fitWidthPx: 1280,
        ...more,
      })
    }
    grow(1.5)
    expect(size()).toBe(12)
    grow(1.5, { scaleText: true })
    expect(size()).toBe(18)
    // the frames of a drag have the table grown already when it ends
    grow(1.5, { preview: true })
    expect(size()).toBe(18)
    grow(4 / 3, { scaleText: true })
    expect(size()).toBe(36)
    expect(session.undoStack).toHaveLength(3)
  })
})

describe('the pictures of the style gallery', () => {
  const samples = (flags = {}) =>
    call<TableStyleSample[]>('slides:table-style-samples', { slideIndex: 0, flags })

  it('has one of each built-in style, five by five', () => {
    const all = samples({ firstRow: true, bandRow: true })
    expect(all.map(({ id: style }) => style)).toEqual(BUILTIN_TABLE_STYLES.map((s) => s.id))
    for (const { cells, across, down } of all) {
      expect(cells).toHaveLength(25)
      expect([across.length, down.length]).toEqual([6, 5])
    }
  })

  it('draws them with the options that are on', () => {
    const own = table().styleId
    const plain = samples().find((s) => s.id === own)!
    const header = samples({ firstRow: true }).find((s) => s.id === own)!
    expect(header.cells[0]).toMatchObject({ bold: true, ink: '#FFFFFF' })
    expect(header.cells[0]!.fill).not.toBe(plain.cells[0]!.fill)
    expect(header.cells[5]).toEqual(plain.cells[5])
  })

  it('leaves the deck alone', async () => {
    const before = table().styleId
    samples({ lastCol: true })
    expect(session.undoStack).toHaveLength(0)
    expect(table().styleId).toBe(before)
    expect(session.opened.deck.slides[0]!.elements).toHaveLength(1)
  })
})
