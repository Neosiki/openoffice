// The Playback tab, from the window to the file, and what the show is told of a slide's media.
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

const handlers = vi.hoisted(() => new Map<string, (...args: never[]) => unknown>())
/** Where the save question was answered to */
const desk = vi.hoisted(() => ({ path: '' }))

vi.mock('electron', () => ({
  app: {
    getPath: () => tmpdir(),
    getName: () => 'slides-test',
    getVersion: () => '0',
    whenReady: () => Promise.resolve(),
  },
  dialog: {
    showSaveDialog: async () => ({ canceled: !desk.path, filePath: desk.path }),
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
  addMedia,
  createBlankPptx,
  groupElements,
  openPptx,
  type OpenedPptx,
} from '@genoffice/pptx-engine'
import { registerSlidesIpc } from '../src/main/slides-main'
import { sessions, type Session } from '../src/main/session-state'
import type { RenderSlide } from '@genoffice/pptx-render'
import type {
  AnimationItem,
  DeckShowSetup,
  MediaData,
  MediaPlaybackInfo,
  SaveMediaResult,
  ShowTiming,
} from '../src/shared/ipc'

const WC = 1
const BOX = { x: 0, y: 0, cx: 1000000, cy: 1000000 }
let session: Session
let opened: OpenedPptx
const dir = mkdtempSync(join(tmpdir(), 'media-ipc-'))
function call<T>(channel: string, ...args: unknown[]): T {
  const handler = handlers.get(channel) as (...args: unknown[]) => unknown
  return handler({ sender: { id: WC } }, ...args) as T
}
const slide = () => session.opened.deck.slides[0]!
const add = (kind: 'video' | 'audio', name: string): string =>
  addMedia(opened, 0, {
    kind,
    name,
    bytes: new Uint8Array([7, 8, 9]),
    ext: kind === 'video' ? 'mp4' : 'mp3',
    offset: BOX,
  })!.elementId
const info = (id: string) => call<MediaPlaybackInfo | null>('slides:get-media-playback', 0, id)
const timing = () => call<ShowTiming[]>('slides:get-show-timings')[0]!

beforeAll(() => registerSlidesIpc())
afterAll(() => rmSync(dir, { recursive: true, force: true }))
beforeEach(async () => {
  opened = await openPptx(await createBlankPptx())
  session = { path: null, opened, fitWidthPx: 960, undoStack: [], redoStack: [] } as never
  sessions.set(WC, session)
})

describe('the Playback tab', () => {
  it('sets the options and the start of a video in one step', () => {
    const id = add('video', 'clip.mp4')
    expect(
      call('slides:set-media-playback', {
        slideIndex: 0,
        sourceIds: [id],
        loop: true,
        trimStartMs: 250,
        start: 'auto',
        lengthMs: 3000,
      }),
    ).toBe(true)
    expect(info(id)).toMatchObject({
      kind: 'video',
      start: 'auto',
      editable: true,
      embedded: true,
      playback: { loop: true, trimStartMs: 250, volume: 0.8 },
    })
    expect(session.undoStack).toHaveLength(1)
    const list = call<AnimationItem[]>('slides:get-animations', 0)
    expect(list.map((a) => [a.effect, a.trigger])).toEqual([['mediaPlay', 'afterPrev']])
  })

  it('says of media in a group how it plays, and leaves it as it is', () => {
    const video = add('video', 'clip.mp4')
    const box = addElement(slide(), { kind: 'rect', offset: { ...BOX, x: 2000000 } }).id
    groupElements(opened, 0, [video, box])
    const group = slide().elements.find((e) => e.type === 'group')
    const member = group?.type === 'group' ? group.children.find((c) => c.type === 'picture') : null
    expect(info(member!.id)).toMatchObject({ kind: 'video', editable: false })
    expect(call<MediaData>('slides:media-data', 0, member!.id)).toMatchObject({ kind: 'video' })
    expect(
      call('slides:set-media-playback', { slideIndex: 0, sourceIds: [member!.id], loop: true }),
    ).toBe(false)
  })

  it('knows nothing of a shape', () => {
    const box = addElement(slide(), { kind: 'rect', offset: BOX }).id
    expect(info(box)).toBeNull()
    expect(call('slides:media-data', 0, box)).toBeNull()
  })

  it('writes the file the deck holds where it is asked to', async () => {
    const id = add('audio', '소리: 하나')
    desk.path = ''
    expect(await call<Promise<SaveMediaResult>>('slides:save-media', 0, id)).toEqual({ ok: false })
    desk.path = join(dir, 'out.mp3')
    expect(await call<Promise<SaveMediaResult>>('slides:save-media', 0, id)).toMatchObject({
      ok: true,
    })
    expect([...readFileSync(desk.path)]).toEqual([7, 8, 9])
  })
})

describe('what the show is told', () => {
  it('names the media that are off the slide while they do not play', () => {
    add('video', 'a.mp4')
    add('audio', 'b.mp3')
    // adding one names the others anew
    const [seen, hidden] = slide()
      .elements.slice(-2)
      .map((e) => e.id) as [string, string]
    expect(timing().hiddenMediaIds).toBeUndefined()
    call('slides:set-media-playback', {
      slideIndex: 0,
      sourceIds: [hidden],
      hideWhenStopped: true,
      slides: 999,
    })
    expect(timing().hiddenMediaIds).toEqual([hidden])
    expect(call<MediaData>('slides:media-data', 0, hidden).playback.slides).toBe(999)
    expect(call<MediaData>('slides:media-data', 0, seen).playback.slides).toBe(1)
  })
})

describe('a recorded show', () => {
  const wavBase64 = Buffer.from('RIFF----WAVE').toString('base64')
  it('leaves each slide its narration and its time in one step, and clearing takes the sound alone', () => {
    const slides = [{ slideIndex: 0, wavBase64, durationMs: 1200, advanceMs: 1300 }]
    expect(call<RenderSlide[]>('slides:save-recording', { slides })).toHaveLength(1)
    expect(session.undoStack).toHaveLength(1)
    const [id] = timing().narrationIds!
    expect(timing()).toMatchObject({ advanceMs: 1300, hiddenMediaIds: [id] })
    expect(call<DeckShowSetup>('slides:get-show-setup')).toMatchObject({
      showNarration: true,
      useTimings: true,
    })
    expect(call('slides:clear-narration', [0])).toHaveLength(1)
    expect(timing().narrationIds).toBeUndefined()
    expect(timing().advanceMs).toBe(1300)
    // nothing is left to clear: no step of its own
    expect(call('slides:clear-narration', [0])).toBeNull()
    expect(session.undoStack).toHaveLength(2)
  })

  it('of slides that are gone leaves nothing', () => {
    const slides = [{ slideIndex: 9, wavBase64, durationMs: 1, advanceMs: 1 }]
    expect(call('slides:save-recording', { slides })).toBeNull()
  })
})
