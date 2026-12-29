// The slide, notes and handout masters as the main process edits them, undo in their views, and what
// their pages show.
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
  createBlankPptx,
  openPptx,
  pageMasterPath,
  pageMasterPlaceholders,
  savePptx,
} from '@genoffice/pptx-engine'
import type { RenderSlide } from '@genoffice/pptx-render'
import { registerSlidesIpc } from '../src/main/slides-main'
import { sessions, type Session } from '../src/main/session-state'
import type {
  HandoutPages,
  MasterEditTransformOp,
  MasterEnterResult,
  MasterViewKind,
  NotesPages,
} from '../src/shared/ipc'

const WC = 1
let session: Session
function call<T>(channel: string, ...args: unknown[]): T {
  const handler = handlers.get(channel) as (...args: unknown[]) => unknown
  return handler({ sender: { id: WC } }, ...args) as T
}
const enter = (view: MasterViewKind) => call<MasterEnterResult>('slides:master-enter', 1280, view)
const step = (by: -1 | 1) => call<MasterEnterResult | null>('slides:master-step', by)
const archive = () => session.opened.archive
const placeholders = (slide: RenderSlide) =>
  slide.nodes.map((n) => ('placeholder' in n ? n.placeholder : undefined))
const bytes = () => [...archive().entries.keys()].map((k) => [k, archive().readText(k)])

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

describe('a page master the deck does not have', () => {
  it('is shown as PowerPoint makes it, and the deck stays as it was until it is edited', () => {
    const before = bytes()
    const { items } = enter('notes')
    expect(placeholders(items[0]!.slide)).toEqual(['hdr', 'dt', 'sldImg', 'body', 'ftr', 'sldNum'])
    expect([items[0]!.slide.widthPx, items[0]!.slide.heightPx]).toEqual([540, 720])
    expect(bytes()).toEqual(before)
    call('slides:master-close')
    expect(bytes()).toEqual(before)
    expect(session.undoStack).toHaveLength(0)
  })

  it('is written with the first edit, in the one step that takes both back', async () => {
    const { items } = enter('handout')
    const header = items[0]!.slide.nodes[0]!
    const paragraphs = [{ runs: [{ text: 'Class 3' }] }]
    call('slides:master-edit-text', { sourceId: header.sourceId, paragraphs })
    expect(pageMasterPath(archive(), 'handout')).not.toBeNull()
    expect(session.undoStack).toHaveLength(1)
    const saved = await openPptx(await savePptx(session.opened))
    expect(saved.archive.readText(pageMasterPath(saved.archive, 'handout')!)).toContain('Class 3')
    step(-1)
    expect(pageMasterPath(archive(), 'handout')).toBeNull()
    expect(step(-1)).toBeNull()
    expect(step(1)!.items).toHaveLength(1)
    expect(pageMasterPath(archive(), 'handout')).not.toBeNull()
    expect(step(1)).toBeNull()
  })

  it('takes a drag as one step, previews and all', () => {
    const { items } = enter('notes')
    const { sourceId, box } = items[0]!.slide.nodes[3]!
    const drag = (x: number, preview?: boolean) =>
      call<RenderSlide>('slides:master-edit-transform', {
        sourceId,
        xPx: x,
        yPx: box.y,
        wPx: box.w,
        hPx: box.h,
        rotationDeg: 0,
        fitWidthPx: 540,
        ...(preview ? { preview } : {}),
      } satisfies MasterEditTransformOp)
    drag(10, true)
    drag(20, true)
    expect(drag(30).nodes[3]!.box.x).toBeCloseTo(30, 1)
    expect(session.undoStack).toHaveLength(1)
    expect(step(-1)!.items[0]!.slide.nodes[3]!.box.x).toBeCloseTo(box.x, 1)
  })
})

describe('the notes and handout pages', () => {
  it('show and hide placeholders and turn, one page for both', () => {
    enter('handout')
    const without = call<RenderSlide>('slides:master-set-placeholder', {
      placeholder: 'dt',
      visible: false,
    })
    expect(placeholders(without)).toEqual(['hdr', 'ftr', 'sldNum'])
    expect(pageMasterPlaceholders(archive(), 'handout')).toEqual(['hdr', 'ftr', 'sldNum'])
    const turned = call<RenderSlide>('slides:master-set-orientation', 'landscape')
    expect([turned.widthPx, turned.heightPx]).toEqual([960, 720])
    expect(enter('notes').items[0]!.slide.widthPx).toBe(960)
    expect(call('slides:handout-setup')).toMatchObject({ orientation: 'landscape' })
  })

  it('carry the header, footer, date and page number of Notes and Handouts', () => {
    const settings = { header: 'H', footer: 'F & G', date: '2026-12-28', pageNumber: true }
    expect(call('slides:apply-page-header-footer', settings)).toBe(true)
    expect(call('slides:get-page-header-footer')).toMatchObject(settings)
    const notes = call<NotesPages>('slides:notes-pages', [0])
    expect(notes.fromMaster).toBe(true)
    expect(notes.texts[0]!.map((x) => x.text)).toEqual(['H', '2026-12-28', 'F & G', '1'])
    const { texts } = call<HandoutPages>('slides:handout-pages', 2)
    expect(texts.map((page) => page.at(-1)!.text)).toEqual(['1', '2'])
  })

  it('of a deck without a notes master are where PowerPoint would put them', () => {
    const { frames, fromMaster, texts } = call<NotesPages>('slides:notes-pages', [0])
    expect(fromMaster).toBe(false)
    expect(frames.body).toEqual({ x: 685800, y: 4400550, cx: 5486400, cy: 3600450 })
    expect(texts).toEqual([[]])
  })
})

/** a rectangle on the part that is open: the masters of a blank deck are bare */
const insert = () =>
  call<{ slide: RenderSlide; sourceId: string }>('slides:master-insert-object', {
    kind: 'rect',
    xPx: 100,
    yPx: 100,
    wPx: 200,
    hPx: 100,
    fitWidthPx: 1280,
  })

describe('undo in the master views', () => {
  it('stops at what was done before them, and goes on where a view was left for another', () => {
    call('slides:set-hidden', { slideIndex: 0, hidden: true })
    enter('slide')
    expect(step(-1)).toBeNull()
    const sourceIds = [insert().sourceId]
    expect(call<RenderSlide>('slides:master-delete-element', { sourceIds }).nodes).toHaveLength(0)
    enter('notes')
    step(-1)
    expect(enter('slide').items[0]!.slide.nodes).toHaveLength(1)
    expect(step(-1)!.items[0]!.slide.nodes).toHaveLength(0)
    expect(step(-1)).toBeNull()
    expect(call<RenderSlide[]>('slides:master-close')[0]!.hidden).toBe(true)
  })

  it('stays on the layout that was open, and presses of an arrow key are one step', () => {
    const { items } = enter('slide')
    const layout = items[1]!
    call('slides:master-open', layout.partPath)
    const { slide, sourceId } = insert()
    const { box } = slide.nodes.find((n) => n.sourceId === sourceId)!
    for (const x of [1, 2, 3])
      call('slides:master-nudge', {
        nudge: 'right',
        items: [
          {
            sourceId,
            xPx: box.x + x,
            yPx: box.y,
            wPx: box.w,
            hPx: box.h,
            rotationDeg: 0,
            fitWidthPx: 1280,
          },
        ],
      })
    expect(session.undoStack).toHaveLength(2)
    const back = step(-1)!
    expect(back.items[back.open]!.partPath).toBe(layout.partPath)
    const node = back.items[back.open]!.slide.nodes.find((n) => !n.decoration)!
    expect(node.box.x).toBeCloseTo(box.x, 1)
  })

  it('keeps the guides of a master and of a layout apart', () => {
    const { items } = enter('slide')
    call('slides:master-set-guides', [{ axis: 'v', pos: 0.25 }])
    call('slides:master-open', items[1]!.partPath)
    call('slides:master-set-guides', [{ axis: 'h', pos: 0.75 }])
    const { own, master } = call<{ own: unknown[]; master: unknown[] }>('slides:master-guides')
    expect(own).toMatchObject([{ axis: 'h', pos: 0.75, color: '#FBAE40' }])
    expect(master).toMatchObject([{ axis: 'v', pos: 0.25, color: '#F26B43' }])
    call('slides:master-close')
    expect(call('slides:inherited-guides', 0)).toMatchObject({ master: [{ axis: 'v' }] })
  })
})
