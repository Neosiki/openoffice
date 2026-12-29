// @vitest-environment node
/** The edits of tape, pictures, bookmarks, contents and recordings; brush and recorded ink. */
import { describe, expect, it } from 'vitest'
import { runEditOps, type Op, type OpContext } from '../src/renderer/edit-ops'
import {
  savedAnnotsInUse,
  type EditSnapshot,
  type SavedOtherAnnot,
} from '../src/renderer/edit-state'
import { inkRewriteOf, restOf } from '../src/renderer/ink/ink-erase'
import { groupInkForSave, recordInkTiming } from '../src/renderer/ink/ink-group'
import {
  buildInkStroke,
  inkOutlineFromWidths,
  type InkDrawing,
  type PenSample,
} from '../src/renderer/ink/ink-stroke'
import type { DrawingInput, RecordingInput } from '../src/shared/ipc'
import type { SavedInkRead } from '../src/shared/saved-annots'

const empty = (): EditSnapshot => ({
  markups: [],
  annotDeletes: [],
  noteEdits: [],
  drawings: [],
  textEdits: [],
  textInserts: [],
  imageEdits: [],
  stampCfg: null,
  formEdits: new Map(),
  formFields: [],
  formWidgetEdits: new Map(),
  blankPages: [],
  rotations: new Map(),
  deleted: new Set(),
  order: null,
  metadata: null,
})

let next = 0
const run = (state: EditSnapshot, ops: Op[], over: Partial<OpContext> = {}) =>
  runEditOps(
    state,
    ops,
    {
      readOnly: false,
      pageCount: 3,
      deleted: state.deleted,
      claimedImages: new Set(),
      savedAnnotsInUse: savedAnnotsInUse(state),
      ...over,
    },
    () => `n${next++}`,
  )

/** The state after ops that must all be accepted */
const after = (state: EditSnapshot, ...ops: Op[]): EditSnapshot => {
  const { state: out, plan } = run(state, ops)
  expect(plan.failures).toEqual([])
  return out
}
const refusal = (state: EditSnapshot, op: Op): string => {
  const { plan, state: out } = run(state, [op])
  expect(out).toBe(state)
  return plan.failures[0]!.error
}

const tape = (over: object = {}): DrawingInput => ({
  kind: 'tape',
  pageIndex: 0,
  color: [1, 1, 0],
  rect: [10, 10, 60, 30],
  ...over,
})
const picture = (over: object = {}): DrawingInput => ({
  kind: 'picture',
  pageIndex: 0,
  image: 'AAAA',
  format: 'png',
  box: [100, 100, 180, 140],
  angle: 15,
  ...over,
})
const add = (drawing: DrawingInput, id: string): Op => ({ op: 'addDrawing', drawing, id })

describe('tape and pictures not saved yet', () => {
  it('move, and take another box', () => {
    const state = after(
      empty(),
      add(tape(), 't'),
      add(picture(), 'p'),
      { op: 'moveDrawing', id: 't', dx: 5, dy: -5 },
      { op: 'moveDrawing', id: 'p', dx: 5, dy: -5 },
    )
    expect(state.drawings[0]!.input).toMatchObject({ rect: [15, 5, 65, 25] })
    expect(state.drawings[1]!.input).toMatchObject({ box: [105, 95, 185, 135], angle: 15 })
    const resized = after(state, { op: 'setDrawingRect', id: 't', rect: [0, 0, 20, 10] })
    expect(resized.drawings[0]!.input).toMatchObject({ rect: [0, 0, 20, 10] })
  })

  it('patches a picture in place, so what lies over it stays over it', () => {
    const state = after(empty(), add(picture(), 'p'), add(tape(), 't'), {
      op: 'patchPicture',
      id: 'p',
      patch: { image: 'BBBB', format: 'jpeg', box: [100, 100, 140, 140] },
    })
    expect(state.drawings.map((d) => d.id)).toEqual(['p', 't'])
    expect(state.drawings[0]!.input).toEqual(
      picture({ image: 'BBBB', format: 'jpeg', box: [100, 100, 140, 140] }),
    )
  })

  it('go with their page', () => {
    const state = after(empty(), add(picture(), 'p'), add(tape({ pageIndex: 1 }), 't'), {
      op: 'deletePage',
      pageIndex: 0,
    })
    expect(state.drawings.map((d) => d.id)).toEqual(['t'])
  })

  it.each([
    [add(tape({ rect: [10, 10, 10, 30] }), 'x'), 'a width and a height'],
    [add(tape({ color: [2, 0, 0] }), 'x'), 'between 0 and 1'],
    [add(picture({ box: [1, 1, 1, 5] }), 'x'), '"drawing.box" must have a width and a height'],
    [add(picture({ angle: Number.NaN }), 'x'), '"drawing.angle" must be a number'],
    [add(picture({ image: '' }), 'x'), '"drawing.image"'],
    [add(picture({ format: 'gif' }), 'x'), 'png | jpeg'],
    [{ op: 'patchPicture', id: 'p', patch: { pageIndex: 1 } }, 'not pageIndex'],
    [{ op: 'patchPicture', id: 'p', patch: { box: [0, 0, 0, 0] } }, 'a width and a height'],
  ] as [Op, string][])('refuses %j', (op, why) => {
    expect(refusal(empty(), op)).toContain(why)
  })
})

describe('pictures in the file', () => {
  const saved: SavedOtherAnnot = { pageIndex: 0, objNum: 7, type: 'stamp', rect: [0, 0, 80, 40] }
  const place = (box: number[], angle: number): Op => ({
    op: 'placeSavedPicture',
    annot: saved,
    box,
    angle,
  })

  it('stand where they were put last', () => {
    const state = after(empty(), place([0, 0, 10, 10], 0), place([5, 5, 25, 15], 90))
    expect(state.pictureMoves).toHaveLength(1)
    expect(state.pictureMoves![0]).toMatchObject({ annot: saved, box: [5, 5, 25, 15], angle: 90 })
  })

  it('lose their new place when they are deleted or cropped', () => {
    const placed = after(empty(), place([0, 0, 10, 10], 0))
    const gone = after(placed, { op: 'deleteSavedAnnot', annot: saved })
    expect(gone.pictureMoves).toEqual([])
    expect(gone.annotDeletes).toHaveLength(1)
    const cropped = after(placed, {
      op: 'rewriteSavedAnnot',
      id: 'crop',
      annot: saved,
      drawings: [picture()],
    })
    expect(cropped.pictureMoves).toEqual([])
    expect(cropped.annotDeletes[0]).toMatchObject({ replaceKey: 'crop' })
    expect(cropped.drawings[0]!.input).toMatchObject({ kind: 'picture', replaces: 'crop' })
  })

  it('leave no bucket behind in an edit that has nothing to do with them', () => {
    const state = after(empty(), { op: 'deleteSavedAnnot', annot: saved })
    expect('pictureMoves' in state).toBe(false)
  })

  it('stay when they are locked, and become nothing but pictures', () => {
    const locked = { ...saved, locked: true as const }
    expect(refusal(empty(), { ...place([0, 0, 1, 1], 0), annot: locked })).toContain('locked')
    expect(
      refusal(empty(), { op: 'rewriteSavedAnnot', annot: saved, drawings: [tape()] }),
    ).toContain('drawings[0].kind must be picture')
    const ink = { pageIndex: 0, objNum: 3, type: 'ink' as const, rect: [0, 0, 1, 1] }
    expect(
      refusal(empty(), { op: 'rewriteSavedAnnot', annot: ink, drawings: [picture()] }),
    ).toContain('drawings[0].kind must be ink')
    expect(refusal(empty(), { ...place([0, 0, 1, 1], 0), annot: ink })).toContain('stamp')
  })
})

describe('bookmarks and contents', () => {
  it('are put, renamed and taken away, saved ones by their place and title', () => {
    const state = after(
      empty(),
      { op: 'addBookmark', id: 'a', title: 'A', pageIndex: 1, top: 200 },
      { op: 'addBookmark', id: 'b', title: 'B', pageIndex: 2 },
      { op: 'renameBookmark', id: 'a', title: 'First' },
      { op: 'removeBookmark', id: 'b' },
      { op: 'renameBookmark', saved: { index: 0, title: 'Old' }, title: 'New' },
      { op: 'renameBookmark', saved: { index: 1, title: 'Two' }, title: 'Zwei' },
      { op: 'removeBookmark', saved: { index: 1, title: 'Two' } },
    )
    expect(state.bookmarks).toEqual({
      added: [{ id: 'a', title: 'First', pageIndex: 1, top: 200 }],
      removed: [{ index: 1, title: 'Two' }],
      renamed: [{ index: 0, title: 'Old', to: 'New' }],
    })
    // back to what the file says: nothing left to write
    const back = after(state, {
      op: 'renameBookmark',
      saved: { index: 0, title: 'Old' },
      title: 'Old',
    })
    expect(back.bookmarks!.renamed).toEqual([])
  })

  it('refuse a blank title and a page that is not there', () => {
    expect(refusal(empty(), { op: 'addBookmark', title: '  ', pageIndex: 0 })).toContain('blank')
    expect(refusal(empty(), { op: 'addBookmark', title: 'A', pageIndex: 9 })).toContain('range')
    expect(refusal(empty(), { op: 'removeBookmark', saved: { index: -1, title: '' } })).toContain(
      'as read from the file',
    )
  })

  it('take the whole contents, checked entry by entry', () => {
    const outline = [
      { title: 'One', pageIndex: 0, children: [{ title: 'Part', pageIndex: 1 }] },
      { title: 'Two', pageIndex: 2, top: 100 },
    ]
    const state = after(empty(), { op: 'setOutline', outline })
    expect(state.outline).toEqual(outline)
    expect(after(state, { op: 'setOutline', outline: null }).outline).toBeNull()
    const bad = [{ title: 'One', pageIndex: 0, children: [{ title: 'Part', pageIndex: 12 }] }]
    expect(refusal(empty(), { op: 'setOutline', outline: bad })).toContain(
      'outline[0].children[0].pageIndex 12 is out of range',
    )
  })
})

describe('recordings', () => {
  const recording = (id: string): RecordingInput => ({
    id,
    name: 'Lecture',
    createdMs: 1000,
    durationMs: 5000,
    fileName: 'recording.m4a',
    mime: 'audio/mp4',
    bytes: new Uint8Array([1, 2, 3]),
  })

  it('are kept, renamed and taken out, made in this session or saved before', () => {
    const state = after(
      empty(),
      { op: 'addRecording', recording: recording('a') },
      { op: 'addRecording', recording: recording('b') },
      { op: 'renameRecording', id: 'a', name: 'First' },
      { op: 'removeRecording', id: 'b' },
      { op: 'renameRecording', id: 'old-1', name: 'x' },
      { op: 'renameRecording', id: 'old-1', name: 'y' },
      { op: 'renameRecording', id: 'old-2', name: 'z' },
      { op: 'removeRecording', id: 'old-2' },
    )
    expect(state.recordings).toEqual({
      added: [{ ...recording('a'), name: 'First' }],
      removed: ['old-2'],
      renamed: [{ id: 'old-1', name: 'y' }],
    })
  })

  it('refuse an empty sound and an id the file cannot carry', () => {
    const op = (over: object): Op => ({
      op: 'addRecording',
      recording: { ...recording('a'), ...over },
    })
    expect(refusal(empty(), op({ bytes: new Uint8Array() }))).toContain('hold the sound')
    expect(refusal(empty(), op({ id: 'a b' }))).toContain('letters, digits')
  })
})

describe('note pages', () => {
  const page = (over: object): Op => ({
    op: 'insertBlankPage',
    after: 0,
    pageIndex: 3,
    width: 595,
    height: 842,
    ...over,
  })
  it('take any paper with its spacing and tone', () => {
    const paperStyle = { spacing: 'narrow', tone: 'cream' }
    const state = after(empty(), page({ paper: 'cornell', paperStyle }))
    expect(state.blankPages[0]!.input).toEqual({
      pageIndex: 3,
      width: 595,
      height: 842,
      paper: 'cornell',
      paperStyle,
    })
    expect(refusal(empty(), page({ paperStyle: { spacing: 'tiny' } }))).toContain('narrow | wide')
    expect(refusal(empty(), page({ paperStyle: { tone: 'pink' } }))).toContain('cream')
  })
})

describe('brush and recorded ink', () => {
  const geom = { pw: 300, ph: 400, rot: 90 }
  const samples: PenSample[] = Array.from({ length: 60 }, (_, i) => ({
    x: 40 + i * 3,
    y: 100 + 30 * Math.sin(i / 8),
    t: i * 8,
    p: 0.2 + 0.8 * Math.sin((Math.PI * i) / 59),
  }))
  const brush = () =>
    buildInkStroke({
      tool: 'brush',
      samples,
      width: 6,
      color: [0, 0, 0],
      geom,
      scale: 1,
      usePressure: true,
    })!
  const area = (outline: readonly number[]): number => {
    let sum = 0
    for (let i = 0; i < outline.length; i += 2) {
      const j = (i + 2) % outline.length
      sum += outline[i]! * outline[j + 1]! - outline[j]! * outline[i + 1]!
    }
    return sum / 2
  }

  it('has a width for each point, and its outline comes back from them', () => {
    const d = brush()
    expect(d.widths![0]).toHaveLength(d.paths[0]!.length / 2)
    expect(Math.max(...d.widths![0]!)).toBeGreaterThan(8)
    expect(d.widths![0]!.at(-1)).toBeLessThan(1)
    const again = inkOutlineFromWidths(d.paths[0]!, d.widths![0]!, d.width, 'brush')
    // same ink, wound the same way, so old and new fill as one path
    expect(area(again) / area(d.outlines![0]!)).toBeCloseTo(1, 3)
  })

  it('keeps pen, widths and times of the strokes an eraser leaves', () => {
    const one = brush()
    const d: InkDrawing = {
      ...one,
      paths: [one.paths[0]!, one.paths[0]!.map((v) => v + 40)],
      widths: [one.widths![0]!, one.widths![0]!],
      outlines: [one.outlines![0]!, one.outlines![0]!.map((v) => v + 40)],
      recording: 'rec',
      times: [100, 900],
    }
    expect(restOf(d, [1])).toMatchObject({ recording: 'rec', times: [900], widths: [d.widths![1]] })
    const { replaces: _r, outlines: _o, kind: _k, ...rest } = d
    const read = {
      ...rest,
      type: 'ink',
      objNum: 1,
      rect: [0, 0, 1, 1],
      ours: true,
      inkHighlight: false,
      hasReplies: false,
      signature: false,
    } as unknown as SavedInkRead
    const rewrite = inkRewriteOf(read, [1])
    expect(rewrite).toMatchObject({ tool: 'brush', recording: 'rec', times: [900] })
    expect(rewrite.outlines).toHaveLength(1)
    expect(area(rewrite.outlines![0]!) / area(d.outlines![1]!)).toBeCloseTo(1, 3)
  })

  it('groups strokes of one recording, never of two', () => {
    const stroke = (startMs: number, recording?: string): InkDrawing => {
      const d: InkDrawing = {
        kind: 'ink',
        pageIndex: 0,
        color: [0, 0, 0],
        width: 2,
        tool: 'ballpoint',
        paths: [[10 + startMs / 100, 10, 30 + startMs / 100, 20]],
        ...(recording ? { recording, times: [startMs] } : {}),
      }
      recordInkTiming(d, startMs, startMs + 100)
      return d
    }
    const grouped = groupInkForSave(
      [stroke(0), stroke(300), stroke(600, 'a'), stroke(900, 'a'), stroke(1200, 'b')],
      () => [300, 400],
    ) as InkDrawing[]
    expect(grouped.map((d) => [d.paths.length, d.recording, d.times])).toEqual([
      [2, undefined, undefined],
      [2, 'a', [600, 900]],
      [1, 'b', [1200]],
    ])
  })
})
