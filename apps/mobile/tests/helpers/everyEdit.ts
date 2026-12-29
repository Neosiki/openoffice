/** One or more uses of every edit op there is, in an order that leaves something in every bucket. */
import type { Op, OpContext } from '../../../pdf/src/renderer/edit-ops'
import { savedAnnotsInUse, type EditSnapshot } from '../../../pdf/src/renderer/edit-state'
import { imageRectKey } from '../../../pdf/src/renderer/ImageEditLayer'
import { recordInkTiming } from '../../../pdf/src/renderer/ink/ink-group'
import type { DrawingInput } from '../../../pdf/src/shared/ipc'

export const EDIT_PAGES = 12

export const editModel = {
  pages: Array.from({ length: EDIT_PAGES }, () => ({ width: 400, height: 500 })),
  encrypted: false,
  password: undefined,
} as unknown as Parameters<
  typeof import('../../src/renderer/editors/pdf/edit').buildSavePdfRequest
>[1]

export const editContext = (s: EditSnapshot): OpContext => ({
  readOnly: false,
  pageCount: EDIT_PAGES + s.blankPages.length,
  deleted: s.deleted,
  claimedImages: new Set(
    s.imageEdits.flatMap((e) =>
      e.input.kind === 'insertImage'
        ? []
        : [`${e.input.pageIndex}:${imageRectKey(e.input.oldRect)}`],
    ),
  ),
  fieldNames: new Set(s.formFields.map((f) => f.input.name)),
  radioGroups: new Set(),
  savedAnnotsInUse: savedAnnotsInUse(s),
  pageGeom: (index) => ({
    x0: 0,
    y0: 0,
    pw: 400,
    ph: 500,
    rot: s.rotations.get(index) ?? 0,
  }),
})

/** A picture's bytes as text: long, and another one for each `seed`. */
export const picture = (seed: number, length = 900) =>
  Buffer.from(Uint8Array.from({ length }, (_, i) => (i * 31 + seed * 7 + (i >> 5)) & 255)).toString(
    'base64',
  )

/** A pen stroke whose points are no round numbers, written at `atMs` for a third of a second. */
export function stroke(
  pageIndex: number,
  seed: number,
  atMs?: number,
  over: Partial<Extract<DrawingInput, { kind: 'ink' }>> = {},
): DrawingInput {
  const points = Array.from({ length: 24 }, (_, i) => [
    40 + (seed % 9) * 20 + i / 3 + Math.sin(seed + i) / 7,
    80 + (seed % 17) * 20 + Math.cos(seed * 3 + i) / 0.7,
  ])
  const ink: DrawingInput = {
    kind: 'ink',
    tool: 'fountain',
    pageIndex,
    color: [0.1, 0.2, 1 / 3],
    width: 1.7,
    paths: [points.flat()],
    widths: [points.map((_, i) => 1 + Math.sin(i) / 3)],
    outlines: [points.flatMap(([x, y]) => [x! + 0.1, y! - 0.1])],
    ...over,
  }
  if (atMs !== undefined) recordInkTiming(ink, atMs, atMs + 300)
  return ink
}

type Rect = [number, number, number, number]
const rect = (x: number, y = 50): Rect => [x, y, x + 60.25, y + 30.5]
const savedInk = (objNum: number, pageIndex = 1) => ({
  pageIndex,
  objNum,
  type: 'ink' as const,
  rect: rect(objNum),
})
const note = (objNum: number) => ({
  pageIndex: 1,
  objNum,
  type: 'note' as const,
  rect: rect(objNum),
  color: null,
  author: 'Kim',
  contents: 'as in the file',
  timeMs: null,
  inReplyTo: null,
})
const stamp = (objNum: number) => ({
  pageIndex: 2,
  objNum,
  type: 'stamp' as const,
  rect: rect(objNum),
})
const box = (over: object = {}): DrawingInput => ({
  kind: 'freetext',
  pageIndex: 3,
  rect: rect(40),
  text: '한글 𝄞 "quoted" \\ line\nbreak \ud800',
  fontSize: 14,
  color: [0, 0, 0],
  bold: false,
  font: 'arial',
  ...over,
})
const fill = { id: 'fill1', kind: 'check', pageIndex: 4, rect: rect(10) }

export const EVERY_OP: Readonly<Record<string, readonly (() => Omit<Op, 'op'>)[]>> = {
  addMarkup: ['m1', 'm2', 'm3'].map((id, i) => () => ({
    id,
    markup: {
      pageIndex: i,
      type: 'highlight',
      color: [1, 0.87, 0.35],
      quads: [[40, 420, 200, 420, 40, 398, 200, 398.125]],
    },
  })),
  removeMarkup: [() => ({ id: 'm1' })],
  recolorMarkup: [() => ({ id: 'm2', color: [0, 0.5, 1] })],
  deleteSavedAnnot: [() => ({ annot: savedInk(11) }), () => ({ annot: note(12) })],
  rewriteSavedAnnot: [
    () => ({ annot: savedInk(13), drawings: [stroke(1, 1), stroke(1, 2)] }),
    () => ({ annot: savedInk(14), drawings: [] }),
  ],
  moveSavedAnnot: [
    () => ({ annot: savedInk(15), dx: 0.1, dy: -2 }),
    () => ({ annot: savedInk(16), dx: 1, dy: 1 }),
  ],
  clearSavedAnnotMove: [() => ({ annot: savedInk(16) })],
  placeSavedPicture: [() => ({ annot: stamp(21), box: rect(77), angle: 12.5 })],
  addDrawing: [
    ...[0, 1, 2, 3].map((n) => () => ({
      id: `ink${n}`,
      drawing: stroke(0, n * 9, 1_000_000 + n * 500),
    })),
    () => ({
      id: 'sung',
      drawing: stroke(0, 5, 1_009_000, { recording: 'rec1', times: [1234.5] }),
    }),
    () => ({
      id: 'pic',
      drawing: {
        kind: 'picture',
        pageIndex: 2,
        box: rect(90),
        angle: 0,
        image: picture(1),
        format: 'png',
      },
    }),
    () => ({ id: 'free', drawing: box() }),
    () => ({
      id: 'tape',
      drawing: { kind: 'tape', pageIndex: 0, rect: rect(20), color: [1, 1, 0] },
    }),
    () => ({
      id: 'memo',
      drawing: { kind: 'note', pageIndex: 0, at: [10, 20], color: [1, 0, 0], contents: 'x' },
    }),
    () => ({ id: 'gone', drawing: stroke(0, 6) }),
  ],
  patchPicture: [() => ({ id: 'pic', patch: { box: rect(120), angle: -3 } })],
  removeDrawing: [() => ({ id: 'gone' })],
  setNoteContents: [() => ({ id: 'memo', contents: 'y'.repeat(3_000) })],
  moveDrawing: [() => ({ id: 'ink3', dx: 3.3, dy: -0.7 })],
  setDrawingRect: [() => ({ id: 'tape', rect: rect(33) })],
  patchFreeText: [() => ({ id: 'free', patch: { text: '바뀐 글', bold: true } })],
  setPageMargin: [
    () => ({ margin: { pageIndex: 5, side: 'right', amount: 120.5, edge: 'x2' } }),
    () => ({ margin: { pageIndex: 6, remove: true } }),
    () => ({ margin: { pageIndex: 7, side: 'bottom', amount: 50 } }),
  ],
  clearPageMargin: [() => ({ pageIndex: 7 })],
  editSavedNote: [() => ({ annot: note(17), contents: 'changed' })],
  putTextEdit: [
    () => ({
      id: 't1',
      input: { pageIndex: 3, rect: rect(9), oldText: 'old', newText: '새 글' },
      cover: rect(8),
      moveBy: [0, -1.5],
      baseInk: '#123456',
      paper: 'rgb(1, 2, 3)',
      replaced: { spans: [], newText: '새 글' },
    }),
    () => ({ id: 't2', input: { pageIndex: 3, rect: rect(9), oldText: 'a', newText: 'b' } }),
  ],
  removeTextEdit: [() => ({ id: 't2' })],
  addTextInsert: [1, 2].map((n) => () => ({
    id: `i${n}`,
    input: { pageIndex: 3, origin: [n, 2], text: 'in', fontSize: 11, color: [0, 0, 0] },
  })),
  removeTextInsert: [() => ({ id: 'i2' })],
  patchTextInsert: [() => ({ id: 'i1', input: { text: 'in it' } })],
  addImageEdit: [
    () => ({
      id: 'e1',
      input: { kind: 'insertImage', pageIndex: 4, rect: rect(1), image: picture(2) },
      staticFill: fill,
    }),
    () => ({
      id: 'e2',
      input: { kind: 'transformImage', pageIndex: 4, oldRect: rect(5), rect: rect(6) },
      png: null,
      origAbove: true,
    }),
    () => ({ id: 'e3', input: { kind: 'insertImage', pageIndex: 4, rect: rect(1), image: 'aa' } }),
  ],
  setImageEditRect: [() => ({ id: 'e1', rect: rect(2) })],
  bakeImageEdit: [() => ({ id: 'e2', image: picture(3), rect: rect(7) })],
  patchImageEdit: [() => ({ id: 'e2', input: { layer: 'above' }, opacityBase: picture(4) })],
  setStaticFillImage: [() => ({ id: 'e1', image: picture(5), staticFill: fill })],
  removeImageEdit: [() => ({ id: 'e3' })],
  setFormValue: [
    () => ({ value: { kind: 'text', name: '이름', value: '홍길동' } }),
    () => ({ value: { kind: 'checkbox', name: '$', checked: true } }),
  ],
  addFormField: [
    () => ({ id: 'f1', field: { kind: 'text', name: 'a', pageIndex: 0, rect: rect(1) } }),
    () => ({ id: 'f2', field: { kind: 'text', name: 'b', pageIndex: 0, rect: rect(1) } }),
    () => ({
      id: 'f3',
      field: { kind: 'choice', name: 'c', pageIndex: 0, rect: rect(1), options: ['1', '2'] },
    }),
  ],
  patchFormField: [() => ({ id: 'f1', input: { name: 'aa', required: true } })],
  removeFormField: [() => ({ id: 'f2' })],
  editFormWidget: [() => ({ widgetId: '40R', fieldName: 'w', input: { required: true } })],
  insertBlankPage: [
    () => ({
      after: 0,
      pageIndex: EDIT_PAGES,
      width: 400.5,
      height: 500,
      paper: 'lined',
      paperStyle: { tone: 'cream' },
    }),
  ],
  rotatePages: [() => ({ pages: [3, 4], dir: 90 })],
  deletePage: [() => ({ pageIndex: 9 })],
  setPageOrder: [
    () => ({ order: [12, ...Array.from({ length: EDIT_PAGES }, (_, i) => EDIT_PAGES - 1 - i)] }),
  ],
  setStamps: [() => ({ cfg: { wm: { text: 'DRAFT' }, hf: null } })],
  setMetadata: [() => ({ metadata: { title: 'T', author: undefined } })],
  setOutline: [
    () => ({
      outline: [
        { title: '1', pageIndex: 0, children: [{ title: '1.1', pageIndex: 1, top: null }] },
        { title: '2', pageIndex: 2, top: 300.25 },
      ],
    }),
  ],
  addBookmark: [
    () => ({ id: 'b1', title: 'here', pageIndex: 2, top: null }),
    () => ({ id: 'b2', title: 'there', pageIndex: 3 }),
  ],
  removeBookmark: [() => ({ saved: { index: 0, title: 'old' } }), () => ({ id: 'b2' })],
  renameBookmark: [() => ({ saved: { index: 1, title: 'was' }, title: 'is' })],
  addRecording: [1, 2].map((n) => () => ({
    recording: {
      id: `rec${n}`,
      name: `녹음 ${n}`,
      createdMs: 1,
      durationMs: 2,
      fileName: 'sound.opus',
      mime: 'audio/ogg',
      bytes: Uint8Array.from({ length: 500 }, (_, i) => (i * n) & 255),
    },
  })),
  removeRecording: [() => ({ id: 'rec2' }), () => ({ id: 'in-the-file' })],
  renameRecording: [() => ({ id: 'rec1', name: '강의' }), () => ({ id: 'other', name: '다른' })],
}

export const everyOp = (): Op[] =>
  Object.entries(EVERY_OP).flatMap(([op, uses]) => uses.map((use) => ({ op, ...use() })))
