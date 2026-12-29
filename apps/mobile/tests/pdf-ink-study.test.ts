// Brush and dashed pens, tape, pictures, recording times and lines of handwriting: what the
// phone's ink code makes of them, without the page.
import { InkSmoother } from '@genoffice/ink-engine'
import { describe, expect, it } from 'vitest'
import { runEditOps, type Op } from '../../pdf/src/renderer/edit-ops'
import { savedAnnotsInUse, type EditSnapshot } from '../../pdf/src/renderer/edit-state'
import type { PageGeom } from '../../pdf/src/renderer/annotations'
import type { DrawingInput } from '../../pdf/src/shared/ipc'
import type {
  SavedEditableAnnot,
  SavedInkRead,
  SavedPictureRead,
} from '../../pdf/src/shared/saved-annots'
import { emptyEditSnapshot } from '../src/renderer/editors/pdf/edit/editStore'
import { planInkErase } from '../src/renderer/editors/pdf/features/ink/eraser/erasePlan'
import {
  canRotateSelection,
  copySelection,
  lassoSelection,
  pickLasso,
  planRestyle,
  planTransform,
  rotationAbout,
  scalingAbout,
  translation,
  type LassoPage,
} from '../src/renderer/editors/pdf/features/ink/lasso/lassoModel'
import {
  pageInkStrokes,
  paintInkItem,
  type InkPaintContext,
  type InkStrokeItem,
} from '../src/renderer/editors/pdf/features/ink/layer'
import {
  InkStrokeSession,
  pressureFromSpeed,
  writtenInk,
  type InkDrawing,
  type InkPenStyle,
} from '../src/renderer/editors/pdf/features/ink/layer/inkStroke'
import {
  cornerAt,
  cropFrame,
  deletePictureOp,
  firstFrame,
  frameHolds,
  frameOf,
  moveFrame,
  picturesOn,
  pinchFrame,
  placeOf,
  placePictureOp,
  replacePictureOp,
  resizeFrame,
  turnFrame,
  turnedBounds,
} from '../src/renderer/editors/pdf/features/ink/picture/pictureModel'
import {
  NO_TAPE_LIFTED,
  isLifted,
  liftAll,
  tapeAt,
  tapeFromDrag,
  tapeKey,
  toggleTape,
} from '../src/renderer/editors/pdf/features/ink/tape/tapeModel'
import {
  boxOfStroke,
  inkLines,
  type StrokeBox,
} from '../src/renderer/editors/pdf/features/ink/words/inkLines'

const geom: PageGeom = { pw: 600, ph: 800, rot: 0 }
const brush: InkPenStyle = { tool: 'brush', color: [0, 0, 0], width: 6 }

let next = 0
const run = (state: EditSnapshot, ops: readonly Op[]): EditSnapshot => {
  const { state: out, plan } = runEditOps(
    state,
    [...ops],
    {
      readOnly: false,
      pageCount: 3,
      deleted: state.deleted,
      claimedImages: new Set(),
      savedAnnotsInUse: savedAnnotsInUse(state),
    },
    () => `n${next++}`,
  )
  expect(plan.failures).toEqual([])
  return out
}
const withDrawings = (...drawings: DrawingInput[]) =>
  run(
    emptyEditSnapshot(),
    drawings.map((drawing, i) => ({ op: 'addDrawing', drawing, id: `d${i}` })),
  )

const strokesOf = (edits: EditSnapshot, saved: SavedEditableAnnot[] = []) =>
  pageInkStrokes({ ...edits, pageIndex: 0, saved })

const savedCommon = {
  pageIndex: 0,
  hasReplies: false,
  signature: false,
  authorRaw: 'Kim',
} as const

const tape = (rect: [number, number, number, number]): DrawingInput => ({
  kind: 'tape',
  pageIndex: 0,
  color: [1, 0.9, 0.4],
  rect,
})
const savedTape: SavedEditableAnnot = {
  ...savedCommon,
  type: 'square',
  objNum: 9,
  rect: [100, 700, 200, 720],
  points: [100, 700, 200, 720],
  color: [1, 0.9, 0.4],
  interiorColor: [1, 0.9, 0.4],
  width: 0,
  tape: true,
}

describe('a brush without pressure', () => {
  /** A finger's stroke to the right: slow, then six times as quick. */
  const written = (pointerType: string, pressure: number) => {
    const smoother = new InkSmoother('medium')
    const samples: { x: number; y: number; t: number; p: number }[] = []
    let x = 100
    for (let i = 0; i < 90; i++) {
      samples.push({ x, y: 300, t: i * 8, p: pressure })
      x += i < 50 ? 1 : 6
    }
    const session = new InkStrokeSession(pointerType, brush, smoother, samples[0]!)
    for (const s of samples.slice(1)) session.extend(s)
    const live = session.xyp(true)
    session.finish(null)
    smoother.dispose()
    const xyp = session.finalXyp('medium', 1)
    const usePressure = session.usesPressure()
    return { live, ink: writtenInk({ style: brush, xyp, geom, usePressure })! }
  }
  const widthAt = (ink: InkDrawing, x: number): number => {
    const path = ink.paths[0]!
    for (let i = 2; i < path.length; i += 2) {
      if (path[i]! < x) continue
      const share = (x - path[i - 2]!) / (path[i]! - path[i - 2]!)
      const [a, b] = [ink.widths![0]![i / 2 - 1]!, ink.widths![0]![i / 2]!]
      return a + (b - a) * share
    }
    throw new Error('past the end')
  }

  it('is heavy where the hand is slow and light where it is quick', () => {
    const { ink, live } = written('touch', 0.5)
    expect(widthAt(ink, 135)).toBeGreaterThan(widthAt(ink, 320) * 1.6)
    expect(ink.widths![0]).toHaveLength(ink.paths[0]!.length / 2)
    // it starts blunt and runs thin at the end
    expect(ink.widths![0]![0]).toBeLessThan(widthAt(ink, 135) * 0.7)
    expect(ink.widths![0]!.at(-1)).toBeLessThan(0.6)
    // on the way the pressures are there too, the points ahead of the pen included
    const pressures = live.filter((_, i) => i % 3 === 2)
    expect(pressures.every((p) => p > 0.15 && p < 0.9)).toBe(true)
  })

  it('follows a pen that has pressure, not its speed', () => {
    const { ink } = written('pen', 0.8)
    expect(widthAt(ink, 135)).toBeCloseTo(widthAt(ink, 320), 0)
  })

  it('has a pressure for every sample, whatever the clock says', () => {
    expect(pressureFromSpeed([])).toEqual([])
    expect(pressureFromSpeed([1, 1, 5, 0.5])).toEqual([0.5])
    // two samples stamped alike: the first known speed counts for both
    const [a, b, c] = pressureFromSpeed([0, 0, 0, 0.5, 3, 0, 0, 0.5, 6, 0, 10, 0.5])
    expect(a).toBe(b)
    expect(b).toBe(c)
    expect(a).toBeGreaterThan(0.5)
    // the same hand on a page shown twice as large is as quick
    const slow = pressureFromSpeed([0, 0, 0, 0.5, 4, 0, 10, 0.5], 2)
    const same = pressureFromSpeed([0, 0, 0, 0.5, 8, 0, 10, 0.5], 1)
    expect(slow).toEqual(same)
  })

  it('swells and runs out in a flick of two points', () => {
    const ink = writtenInk({
      style: brush,
      xyp: [100, 100, 0.8, 200, 100, 0.8],
      geom,
      usePressure: true,
    })!
    const most = Math.max(...ink.widths![0]!)
    expect(most).toBeGreaterThan(5)
    expect(ink.widths![0]![0]).toBeLessThan(most * 0.6)
    expect(ink.widths![0]!.at(-1)).toBeLessThan(1)
    // and no more points than show
    expect(ink.paths[0]!.length / 2).toBeLessThan(12)
  })
})

describe('painting', () => {
  const calls = (item: InkStrokeItem): string[] => {
    const out: string[] = []
    const ctx = new Proxy({} as Record<string, unknown>, {
      get: (held, name: string) =>
        name in held ? held[name] : (...args: unknown[]) => out.push(`${name}(${args.join()})`),
      set: (held, name: string, value) => {
        held[name] = value
        return true
      },
    })
    paintInkItem(ctx as unknown as InkPaintContext, { geom, scale: 2 }, item)
    return out
  }
  const ink = (tool: InkDrawing['tool'], over: Partial<InkDrawing> = {}): DrawingInput => ({
    kind: 'ink',
    pageIndex: 0,
    color: [0, 0, 0],
    width: 2,
    tool,
    paths: [[10, 10, 60, 10, 110, 30]],
    ...over,
  })

  it('leaves gaps along a dashed stroke and fills a brush from its widths', () => {
    const [dashed] = strokesOf(withDrawings(ink('dashed')))
    expect(calls(dashed!)).toContain('setLineDash(9.6,12.8)')
    const [plain] = strokesOf(withDrawings(ink('ballpoint')))
    expect(calls(plain!).join()).not.toContain('setLineDash')
    const [filled] = strokesOf(withDrawings(ink('brush', { widths: [[0.3, 3, 0.3]] })))
    expect(calls(filled!)).toContain('fill(nonzero)')
    expect(calls(filled!).join()).not.toContain('stroke()')
  })

  it('fills a strip of tape', () => {
    const [strip] = strokesOf(withDrawings(tape([10, 10, 60, 30])))
    expect(strip).toMatchObject({ kind: 'tape', painter: 'tape' })
    expect(calls(strip!).filter((c) => c.startsWith('fill') || c.startsWith('stroke'))).toEqual([
      'fill()',
    ])
  })
})

describe('erasing', () => {
  const erase = (
    edits: EditSnapshot,
    saved: SavedEditableAnnot[],
    trail: number[],
    mode: 'stroke' | 'part',
    filter: 'all' | 'pen' = 'all',
  ) =>
    planInkErase(
      {
        pageIndex: 0,
        items: strokesOf(edits, saved),
        drawings: edits.drawings,
        markups: [],
        savedMarkups: [],
        annotMoves: edits.annotMoves ?? [],
        memo: new Set(),
      },
      trail,
      { mode, filter },
    )

  it.each(['stroke', 'part'] as const)('takes a strip of tape whole (%s)', (mode) => {
    const edits = withDrawings(tape([100, 100, 200, 120]))
    // the trail stays inside the strip, off its edges
    expect(erase(edits, [], [150, 110, 3], mode).ops).toEqual([{ op: 'removeDrawing', id: 'd0' }])
    const gone = erase(emptyEditSnapshot(), [savedTape], [150, 710, 3], mode)
    expect(gone.ops).toMatchObject([{ op: 'deleteSavedAnnot', annot: { objNum: 9 } }])
    expect(erase(edits, [savedTape], [150, 110, 3], mode, 'pen').ops).toEqual([])
    expect(erase(edits, [savedTape], [250, 110, 3], mode).ops).toEqual([])
  })

  it('keeps the time and the brush of what is left of a stroke', () => {
    const line = Array.from({ length: 11 }, (_, i) => [100 + i * 10, 300]).flat()
    const widths = Array.from({ length: 11 }, (_, i) => 0.5 + (5 - Math.abs(5 - i)))
    const edits = withDrawings({
      kind: 'ink',
      pageIndex: 0,
      color: [0, 0, 0],
      width: 4,
      tool: 'brush',
      paths: [line, line.map((v, i) => (i % 2 ? v + 50 : v))],
      widths: [widths, widths],
      recording: 'rec',
      times: [1000, 2000],
    })
    const { ops } = erase(edits, [], [150, 290, 4, 150, 310, 4], 'part')
    const left = (ops[1] as unknown as { drawing: InkDrawing }).drawing
    expect(left).toMatchObject({ tool: 'brush', recording: 'rec', times: [1000, 1000, 2000] })
    expect(left.widths!.map((w) => w.length * 2)).toEqual(left.paths.map((p) => p.length))
    expect(left.outlines).toHaveLength(3)
    // cut where the brush was widest: the cut end is wide, not run thin again
    expect(left.widths![0]!.at(-1)).toBeGreaterThan(4)
    const saved = {
      ...left,
      type: 'ink',
      objNum: 4,
      rect: [0, 0, 1, 1],
      ours: true,
      inkHighlight: false,
    }
    const read = { ...savedCommon, ...saved } as unknown as SavedInkRead
    const again = erase(emptyEditSnapshot(), [read], [110, 350, 5], 'part')
    const rewritten = (again.ops[0] as unknown as { drawings: InkDrawing[] }).drawings[0]!
    expect(rewritten.recording).toBe('rec')
    expect(rewritten.times).toHaveLength(rewritten.paths.length)
  })
})

describe('the lasso', () => {
  const pageOf = (edits: EditSnapshot, saved: SavedEditableAnnot[] = []): LassoPage => ({
    pageIndex: 0,
    geom,
    strokes: strokesOf(edits, saved),
    boxes: [],
    drawings: edits.drawings,
    annotMoves: edits.annotMoves ?? [],
  })
  const all = (page: LassoPage) =>
    lassoSelection(page, new Set(pickLasso(page, [0, 0, 600, 0, 600, 800, 0, 800])))

  it('picks tape by its area, moves it in place and never turns it', () => {
    const page = pageOf(withDrawings(tape([100, 100, 200, 120])), [savedTape])
    // the loop holds the strip's middle, not its outline (page view: y down)
    expect(pickLasso(page, [110, 678, 199, 678, 199, 702, 110, 702])).toEqual(['d:d0/0'])
    const sel = all(page)
    expect(sel.strokes).toHaveLength(2)
    expect(canRotateSelection(sel)).toBe(false)
    expect(planTransform(page, sel, translation(10, 10)).ops).toMatchObject([
      { op: 'moveSavedAnnot', annot: { objNum: 9 }, dx: 10, dy: -10 },
      { op: 'moveDrawing', id: 'd0', dx: 10, dy: -10 },
    ])
  })

  it('writes a strip of another size or color as tape again', () => {
    const page = pageOf(emptyEditSnapshot(), [savedTape])
    const sel = all(page)
    const larger = planTransform(page, sel, scalingAbout(100, 80, 2, 2))
    expect(larger.ops).toMatchObject([
      {
        op: 'rewriteSavedAnnot',
        drawings: [{ kind: 'tape', rect: [100, 680, 300, 720], authorRaw: 'Kim' }],
      },
    ])
    expect(larger.redrawsOthers).toBe(false)
    const blue = planRestyle(page, sel, { color: [0, 0, 1], width: () => 9 })
    expect(blue.ops).toMatchObject([
      { op: 'rewriteSavedAnnot', drawings: [{ kind: 'tape', color: [0, 0, 1] }] },
    ])
    // the edits take both
    run(emptyEditSnapshot(), larger.ops)
    run(emptyEditSnapshot(), blue.ops)
  })

  it('keeps the times of strokes it changes and leaves them out of a copy', () => {
    const edits = withDrawings({
      kind: 'ink',
      pageIndex: 0,
      color: [0, 0, 0],
      width: 2,
      tool: 'ballpoint',
      paths: [
        [100, 100, 150, 100],
        [100, 400, 150, 400],
      ],
      recording: 'rec',
      times: [1000, 2000],
    })
    const page = pageOf(edits)
    // the lower stroke only
    const sel = lassoSelection(
      page,
      new Set(pickLasso(page, [80, 680, 170, 680, 170, 720, 80, 720])),
    )
    const turned = planTransform(page, sel, rotationAbout(125, 700, 1))
    expect(turned.ops).toMatchObject([
      { op: 'removeDrawing' },
      { op: 'addDrawing', drawing: { recording: 'rec', times: [2000] } },
      { op: 'addDrawing', drawing: { recording: 'rec', times: [1000] } },
    ])
    const [copied] = copySelection(page, sel).drawings
    expect(copied).not.toHaveProperty('recording')
    expect(copied).not.toHaveProperty('times')
  })
})

describe('pictures', () => {
  const turned: PageGeom = { pw: 600, ph: 800, rot: 90, x0: 20, y0: 10, userUnit: 2 } as PageGeom
  const place = { box: [100, 200, 260, 280] as [number, number, number, number], angle: 30 }
  const savedPicture: SavedPictureRead = {
    ...savedCommon,
    type: 'stamp',
    objNum: 12,
    rect: [90, 190, 270, 290],
    ...place,
  }

  it.each([geom, turned, { ...geom, rot: 180 }, { ...geom, rot: 270 }])(
    'goes to the screen and back unchanged (%o)',
    (g) => {
      const back = placeOf(frameOf(place, g), g)
      back.box.forEach((v, i) => expect(v).toBeCloseTo(place.box[i]!, 6))
      expect(back.angle).toBeCloseTo(30, 6)
    },
  )

  it('put on a turned page stands upright for whoever looks at it', () => {
    const frame = firstFrame(
      { width: 4000, height: 3000 },
      { x: 0, y: 100, width: 400, height: 300 },
    )
    expect(frame).toMatchObject({ cx: 200, cy: 250, deg: 0 })
    expect(frame.w).toBeLessThanOrEqual(240)
    expect(frame.h).toBeLessThanOrEqual(150)
    expect(frame.w / frame.h).toBeCloseTo(4 / 3)
    expect(placeOf(frame, turned).angle).toBe(90)
    // small pictures are not blown up
    expect(firstFrame({ width: 40, height: 30 }, { x: 0, y: 0, width: 400, height: 300 }).w).toBe(
      40,
    )
  })

  it('is resized by a corner about the opposite one, keeping its shape', () => {
    const frame = frameOf(place, geom)
    const fixed = cornerAt(frame, 'topLeft')
    const [x, y] = cornerAt(frame, 'bottomRight')
    const out = resizeFrame(frame, 'bottomRight', x + (x - fixed[0]), y + (y - fixed[1]))
    expect(out.w).toBeCloseTo(frame.w * 2)
    expect(out.h).toBeCloseTo(frame.h * 2)
    cornerAt(out, 'topLeft').forEach((v, i) => expect(v).toBeCloseTo(fixed[i]!, 6))
    // dragged across the fixed corner it stays as small as can still be held
    const least = resizeFrame(frame, 'bottomRight', fixed[0] - 500, fixed[1] - 500)
    expect(Math.min(least.w, least.h)).toBeCloseTo(16)
    cornerAt(least, 'topLeft').forEach((v, i) => expect(v).toBeCloseTo(fixed[i]!, 6))
  })

  it('turns to the finger and straightens near a quarter turn', () => {
    const frame = { cx: 100, cy: 100, w: 80, h: 40, deg: 0 }
    expect(turnFrame(frame, 100, 20).deg).toBe(0)
    expect(turnFrame(frame, 180, 103).deg).toBe(90)
    expect(turnFrame(frame, 150, 50).deg).toBeCloseTo(45)
    expect(turnFrame(frame, 100.2, 100.2)).toBe(frame)
    const pinched = pinchFrame(frame, { k: 0.01, deg: 92, dx: 5, dy: 0 }, geom)
    expect(pinched).toMatchObject({ cx: 105, deg: 90 })
    expect(Math.min(pinched.w, pinched.h)).toBeCloseTo(16)
  })

  it('cannot be lost beyond the edge of the page', () => {
    const frame = frameOf(place, geom)
    expect(moveFrame(frame, -5000, 5000, geom)).toMatchObject({ cx: 0, cy: 800 })
  })

  it('leaves what a crop keeps where it was', () => {
    const frame = frameOf(place, geom)
    const out = cropFrame(frame, { left: 0.25, top: 0, right: 1, bottom: 0.5 })
    expect([out.w, out.h]).toEqual([frame.w * 0.75, frame.h * 0.5])
    cornerAt(out, 'topRight').forEach((v, i) =>
      expect(v).toBeCloseTo(cornerAt(frame, 'topRight')[i]!, 6),
    )
    expect(frameHolds(frame, out.cx, out.cy)).toBe(true)
  })

  it('covers the page area its turned box does', () => {
    expect(turnedBounds({ box: [0, 0, 80, 40], angle: 90 })).toEqual([
      expect.closeTo(20),
      expect.closeTo(-20),
      expect.closeTo(60),
      expect.closeTo(60),
    ])
  })

  it('writes down a move, a crop and a delete, new or saved', () => {
    const drawing: DrawingInput = {
      kind: 'picture',
      pageIndex: 0,
      image: 'AAAA',
      format: 'jpeg',
      ...place,
    }
    let edits = withDrawings(drawing)
    const spot = { box: [0, 0, 160, 80] as [number, number, number, number], angle: 0 }
    const items = () => picturesOn(0, edits, [savedPicture])
    expect(items().map((p) => [p.key, p.place.angle])).toEqual([
      ['p:s12', 30],
      ['p:d0', 30],
    ])
    edits = run(
      edits,
      items().map((p) => placePictureOp(p, spot)),
    )
    expect(items().map((p) => p.place)).toMatchObject([spot, spot])
    expect(items()[0]!.source).toMatchObject({ kind: 'saved', moved: true })
    const cropped = items().map((p) => replacePictureOp(p, { image: 'BBBB', format: 'png' }, spot))
    edits = run(edits, cropped)
    expect(edits.pictureMoves).toEqual([])
    expect(items().every((p) => p.source.kind === 'pending')).toBe(true)
    expect(items()).toHaveLength(2)
    edits = run(edits, items().map(deletePictureOp))
    expect(edits.drawings).toEqual([])
    const gone = run(emptyEditSnapshot(), [
      deletePictureOp(picturesOn(0, emptyEditSnapshot(), [savedPicture])[0]!),
    ])
    expect(picturesOn(0, gone, [savedPicture])).toEqual([])
  })
})

describe('laying and lifting tape', () => {
  const lines = [
    { x: 50, y: 100, width: 400, height: 12 },
    { x: 50, y: 118, width: 400, height: 12 },
  ]
  it('is as tall as the line it is drawn along', () => {
    const strip = tapeFromDrag([80, 103], [220, 109], lines)!
    expect(strip[0]).toBe(80)
    expect(strip[2]).toBe(140)
    expect(strip[1]).toBeCloseTo(99.04)
    expect(strip[3]).toBeCloseTo(13.92)
    // drawn from the right, a little under the line
    expect(tapeFromDrag([220, 114], [80, 114], lines)![1]).toBeCloseTo(99.04)
  })
  it('covers the box of a drag over several lines, and a plain strip off the print', () => {
    expect(tapeFromDrag([80, 103], [220, 160], lines)).toEqual([80, 103, 140, 57])
    expect(tapeFromDrag([80, 400], [220, 405], lines)).toEqual([80, 390, 140, 20])
    expect(tapeFromDrag([80, 400], [83, 402], lines)).toBeNull()
  })
  it('lifts one, all, and all but one', () => {
    const [a, b] = strokesOf(withDrawings(tape([10, 10, 60, 30]), tape([10, 50, 60, 70])))
    const [ka, kb] = [tapeKey(a!), tapeKey(b!)]
    const one = toggleTape(NO_TAPE_LIFTED, ka)
    expect([isLifted(one, ka), isLifted(one, kb)]).toEqual([true, false])
    expect(isLifted(toggleTape(one, ka), ka)).toBe(false)
    const rest = toggleTape(liftAll(true), ka)
    expect([isLifted(rest, ka), isLifted(rest, kb)]).toEqual([false, true])
    expect(tapeAt([a!, b!], [30, 20])).toBe(a)
    expect(tapeAt([a!, b!], [30, 40])).toBeNull()
  })
  it('stays lifted when a save gives it another number', () => {
    const [pending] = strokesOf(withDrawings(tape([100, 700, 200, 720])))
    const [saved] = strokesOf(emptyEditSnapshot(), [savedTape])
    expect(tapeKey(saved!)).toBe(tapeKey(pending!))
  })
})

describe('handwriting in lines', () => {
  /** One Hangul-like syllable at (x, y), 20 tall: a consonant, a tall vowel stroke, a dash. */
  const syllable = (x: number, y: number): StrokeBox[] => [
    { x0: x, y0: y + 2, x1: x + 8, y1: y + 9 },
    { x0: x + 12, y0: y, x1: x + 13, y1: y + 14 },
    { x0: x + 2, y0: y + 17, x1: x + 13, y1: y + 18 },
  ]
  const text = (x: number, y: number, n: number, slope = 0) =>
    Array.from({ length: n }, (_, i) => syllable(x + i * 18, y + i * 18 * slope)).flat()

  it('reads each line by itself, from the top', () => {
    const boxes = [...text(40, 100, 6), ...text(40, 130, 6), ...text(40, 160, 3)]
    const lines = inkLines(boxes)
    expect(lines.map((l) => l.strokes.length)).toEqual([18, 18, 9])
    expect(lines.flatMap((l) => l.strokes)).toEqual(boxes.map((_, i) => i))
    expect(lines[1]!.box).toEqual({ x0: 40, y0: 130, x1: 143, y1: 148 })
  })

  it('follows lines that run downhill past the height of the next', () => {
    const lines = inkLines([...text(40, 100, 14, 0.12), ...text(40, 128, 14, 0.12)])
    expect(lines.map((l) => l.strokes.length)).toEqual([42, 42])
  })

  it('keeps two columns apart, and a word written in between in its place', () => {
    const columns = inkLines([...text(40, 100, 3), ...text(300, 102, 3)])
    expect(columns.map((l) => l.strokes.length)).toEqual([9, 9])
    expect(columns[0]!.box.x0).toBe(40)
    const [line, ...others] = inkLines([
      ...text(40, 100, 2),
      ...text(160, 100, 2),
      ...text(100, 100, 2),
    ])
    expect(others).toEqual([])
    expect(line!.strokes).toEqual([0, 1, 2, 3, 4, 5, 12, 13, 14, 15, 16, 17, 6, 7, 8, 9, 10, 11])
  })

  it('takes a dot or an accent added later into its line', () => {
    const dot = { x0: 70, y0: 96, x1: 71, y1: 97 }
    const lines = inkLines([...text(40, 100, 4), ...text(40, 130, 4), dot])
    expect(lines).toHaveLength(2)
    expect(lines[0]!.strokes).toContain(24)
  })

  it('has nothing to say of nothing', () => {
    expect(inkLines([])).toEqual([])
    expect(inkLines([boxOfStroke([])])).toEqual([])
    expect(inkLines([boxOfStroke([5, 5])])).toHaveLength(1)
  })
})
