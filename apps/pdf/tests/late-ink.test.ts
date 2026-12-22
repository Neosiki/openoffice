/** What was changed while a save was writing it, set against the file as the save left it */
import { describe, expect, it } from 'vitest'
import type { LocalDrawing } from '../src/renderer/DrawLayer'
import type { LocalAnnotDelete, LocalAnnotMove, SavedDrawnAnnot } from '../src/renderer/edit-state'
import { lateDrawings, lateInkEdits, leftAfterSave } from '../src/renderer/ink/late-ink'
import type { DrawingInput } from '../src/shared/ipc'
import type { SavedEditableAnnot } from '../src/shared/saved-annots'

const same = new Map([0, 1, 2].map((p) => [p, p]))
const annot = (objNum: number, x = 100, pageIndex = 0): SavedDrawnAnnot => ({
  pageIndex,
  objNum,
  type: 'freetext',
  rect: [x, 600, x + 150, 630],
  contents: 'box',
})
const move = (id: string, a: SavedDrawnAnnot, dx: number, dy = 0): LocalAnnotMove => ({
  id,
  annot: a,
  dx,
  dy,
})
const left = (d: {
  moves?: LocalAnnotMove[]
  deletes?: LocalAnnotDelete[]
  sent: LocalAnnotMove[]
  written?: LocalAnnotMove[]
  pageMap?: Map<number, number>
}) =>
  leftAfterSave({
    moves: d.moves ?? [],
    deletes: d.deletes ?? [],
    written: d.written ?? d.sent,
    sentMoves: new Set(d.sent.map((m) => m.id)),
    sentDeletes: new Set(),
    pageMap: d.pageMap ?? same,
    newId: () => 'new',
  })

describe('moves and deletes of saved annotations', () => {
  const sent = move('m1', annot(5), 600)

  it('that the save took along are done', () => {
    expect(left({ moves: [sent], sent: [sent] })).toEqual({ moves: [], deletes: [] })
  })

  it('count from where the save left the box', () => {
    const again = move('m2', annot(5), 650, 20)
    expect(left({ moves: [again], sent: [sent] }).moves).toEqual([
      { id: 'm2', annot: annot(5, 700), dx: 50, dy: 20 },
    ])
    const del = { id: 'd', annot: annot(5) }
    expect(left({ deletes: [del], sent: [sent] })).toEqual({
      moves: [],
      deletes: [{ id: 'd', annot: annot(5, 700) }],
    })
  })

  it('are not shifted when they were made on the reloaded page already', () => {
    const again = move('m2', annot(5, 700), 650)
    expect(left({ moves: [again], sent: [sent] }).moves).toEqual([
      { id: 'm2', annot: annot(5, 700), dx: 50, dy: 0 },
    ])
  })

  it('that were taken back during the save go back, and one it skipped stays as it is', () => {
    expect(left({ sent: [sent] }).moves).toEqual([
      { id: 'new', annot: annot(5, 700), dx: -600, dy: 0 },
    ])
    const again = move('m2', annot(5), 650)
    expect(left({ moves: [again], sent: [sent], written: [] }).moves).toEqual([again])
  })

  it('follow their page', () => {
    const other = move('m2', annot(6, 100, 2), 10)
    const gone = move('m3', annot(7, 100, 1), 10)
    const pageMap = new Map([
      [0, 0],
      [2, 1],
    ])
    expect(left({ moves: [other, gone], sent: [], pageMap }).moves).toEqual([
      { id: 'm2', annot: annot(6, 100, 1), dx: 10, dy: 0 },
    ])
  })
})

describe('new drawings', () => {
  const text = (id: string, t: string, over: object = {}): LocalDrawing => ({
    id,
    input: {
      kind: 'freetext',
      pageIndex: 0,
      rect: [100, 600, 200, 620],
      text: t,
      fontSize: 12,
      color: [0, 0, 0],
      bold: false,
      font: 'arial',
      ...over,
    } as DrawingInput,
  })
  const inFile = (objNum: number, t: string): SavedEditableAnnot => ({
    type: 'freetext',
    pageIndex: 0,
    objNum,
    // the save made the box a line taller for its own font
    rect: [100, 585.6, 200, 620],
    hasReplies: false,
    signature: false,
    authorRaw: 'Kim',
    text: t,
    ours: { font: 'arial', bold: false, fontSize: 12, color: [0, 0, 0] },
    da: { fontSize: 12, color: [0, 0, 0] },
  })
  const ink = (id: string, paths: number[][], over: object = {}): LocalDrawing => ({
    id,
    input: {
      kind: 'ink',
      pageIndex: 0,
      color: [0, 0, 0],
      width: 2,
      tool: 'ballpoint',
      paths,
      ...over,
    } as DrawingInput,
  })
  const inkInFile = (objNum: number, paths: number[][]): SavedEditableAnnot => ({
    type: 'ink',
    pageIndex: 0,
    objNum,
    rect: [0, 0, 100, 100],
    hasReplies: false,
    signature: false,
    paths,
    color: [0, 0, 0],
    width: 2,
    tool: 'ballpoint',
    ours: true,
    inkHighlight: false,
  })
  const edits = (was: LocalDrawing[], now: LocalDrawing[], file: SavedEditableAnnot[]) =>
    lateInkEdits(lateDrawings(was, now, new Set()), same, () => file)

  it('that are as they were sent need nothing', () => {
    const a = text('a', 'one')
    expect(edits([a], [a], [inFile(9, 'one')])).toEqual([])
  })

  it('that changed rewrite the annotation the save made, removed ones delete it', () => {
    const was = [text('a', 'one'), text('b', 'two')]
    const [changed, removed] = edits(
      was,
      [text('a', 'one more', { replaces: 'k' })],
      [inFile(9, 'one'), inFile(10, 'two')],
    )
    expect(changed!.ops).toMatchObject([
      {
        op: 'rewriteSavedAnnot',
        annot: { objNum: 9, contents: 'one' },
        drawings: [{ text: 'one more', authorRaw: 'Kim' }],
      },
    ])
    expect((changed!.ops[0]!.drawings as object[])[0]).not.toHaveProperty('replaces')
    expect(removed!.ops).toMatchObject([{ op: 'deleteSavedAnnot', annot: { objNum: 10 } }])
  })

  it('that the save did not write are added again as they are now', () => {
    expect(edits([text('a', 'one')], [text('a', 'one more')], [])[0]!.ops).toMatchObject([
      { op: 'addDrawing', drawing: { text: 'one more' } },
    ])
    expect(edits([text('a', 'one')], [], [])).toEqual([])
  })

  it('on a page deleted during the save go with the page', () => {
    expect(lateDrawings([text('a', 'one')], [], new Set([0]))).toEqual([])
  })

  it('erased from a stroke group leave the rest of the group', () => {
    const [p1, p2] = [
      [1, 1, 5, 5],
      [1, 9, 5, 9],
    ]
    const out = edits(
      [ink('a', [p1!]), ink('b', [p2!])],
      [ink('b', [p2!])],
      [inkInFile(3, [p1!, p2!])],
    )
    // b is another object here, so it counts as moved: out of the group and in again
    expect(out.flatMap((e) => e.ops.map((o) => o.op))).toEqual(['addDrawing', 'deleteSavedAnnot'])
    const b = ink('b', [p2!])
    expect(edits([ink('a', [p1!]), b], [b], [inkInFile(3, [p1!, p2!])])[0]!.ops).toMatchObject([
      { op: 'rewriteSavedAnnot', annot: { objNum: 3 }, drawings: [{ paths: [p2] }] },
    ])
  })

  it('erased once more from a rewrite put back what the eraser left', () => {
    const [p1, p2] = [
      [1, 1, 5, 5],
      [1, 9, 5, 9],
    ]
    const was = ink('k-0', [p1!, p2!], { replaces: 'k' })
    const rest = ink('r', [p2!], { replaces: 'k' })
    const ops = edits([was], [rest], [inkInFile(3, [p1!, p2!])]).flatMap((e) => e.ops)
    expect(ops).toMatchObject([
      { op: 'addDrawing', drawing: { paths: [p2] } },
      { op: 'deleteSavedAnnot', annot: { objNum: 3 } },
    ])
    expect(ops[0]!.drawing).not.toHaveProperty('replaces')
  })
})
