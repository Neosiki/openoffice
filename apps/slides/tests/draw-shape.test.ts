import { describe, it, expect } from 'vitest'
import {
  drawnObject,
  isLineDrawKind,
  defaultDrawSize,
  resolveDrawRect,
} from '../src/renderer/draw-shape'
import { t } from '../src/renderer/i18n/locale'

describe('draw kind classification', () => {
  it('recognizes line kinds', () => {
    for (const k of ['line', 'lineArrow', 'lineArrowDouble', 'lineBent', 'lineCurved']) {
      expect(isLineDrawKind(k)).toBe(true)
    }
    expect(isLineDrawKind('rect')).toBe(false)
    expect(isLineDrawKind('ellipse')).toBe(false)
  })
})

describe('defaultDrawSize (what a click puts in, PowerPoint for Windows)', () => {
  it('is an inch each way for most shapes, and for lines, which run from corner to corner', () => {
    for (const kind of ['rect', 'ellipse', 'octagon', 'line', 'lineArrow', 'lineBent', 'textbox'])
      expect(defaultDrawSize(kind, 1)).toEqual({ w: 96, h: 96 })
  })

  it('is the size of the shape where PowerPoint has one for it', () => {
    const inches = (kind: string) => {
      const { w, h } = defaultDrawSize(kind, 1)
      return [w / 96, h / 96].map((n) => Math.round(n * 1e4) / 1e4)
    }
    expect(inches('rightArrow')).toEqual([1.07, 0.53])
    expect(inches('downArrow')).toEqual([0.53, 1.07])
    expect(inches('leftBrace')).toEqual([0.17, 1])
    expect(inches('wedgeRoundRectCallout')).toEqual([1, 0.67])
    expect(inches('star5')).toEqual([1, 0.9511])
  })

  it('is as many inches on a slide that is drawn larger', () => {
    // a 4:3 slide is 10 in wide, in the same 1280 px
    expect(defaultDrawSize('rect', 4 / 3)).toEqual({ w: 128, h: 128 })
  })
})

describe('drawnObject (what a gesture puts in)', () => {
  it('is named as in the gallery, and runs the way it was drawn', () => {
    expect(drawnObject('rect', { x: 1.5, y: 2, w: 3, h: 4 })).toMatchObject({
      kind: 'rect',
      name: t('ribbonShapeRect'),
      xPx: 1.5,
      yPx: 2,
      wPx: 3,
      hPx: 4,
    })
    expect(drawnObject('line', { x: 0, y: 0, w: 9, h: 9, flipV: true })).toMatchObject({
      flipV: true,
    })
  })

  it('is a text box that widens after a click, and keeps the width it is drawn to', () => {
    const at = { x: 0, y: 0, w: 300, h: 200 }
    expect(drawnObject('textbox', { ...at, click: true })).toMatchObject({ wrap: 'none' })
    expect(drawnObject('textbox', at)).toMatchObject({ wPx: 300, hPx: 200, wrap: 'square' })
    expect(drawnObject('textbox', { ...at, w: 4 }).wPx).toBe(20)
  })
})

describe('resolveDrawRect: shapes', () => {
  it('free drag down-right maps to the dragged rectangle', () => {
    expect(resolveDrawRect('rect', 10, 20, 110, 60, false)).toEqual({ x: 10, y: 20, w: 100, h: 40 })
  })

  it('drag up-left normalizes to a positive-size rectangle', () => {
    expect(resolveDrawRect('rect', 110, 60, 10, 20, false)).toEqual({ x: 10, y: 20, w: 100, h: 40 })
  })

  it('shift constrains to a square using the larger delta, anchored at the start point', () => {
    expect(resolveDrawRect('rect', 10, 20, 110, 60, true)).toEqual({ x: 10, y: 20, w: 100, h: 100 })
  })

  it('shift square follows the drag direction (up-left drag grows up-left)', () => {
    expect(resolveDrawRect('rect', 110, 120, 30, 60, true)).toEqual({ x: 30, y: 40, w: 80, h: 80 })
  })
})

describe('resolveDrawRect: lines', () => {
  it('down-right drag: box spans the two endpoints, no flip', () => {
    expect(resolveDrawRect('lineArrow', 0, 0, 100, 50, false)).toEqual({
      x: 0,
      y: 0,
      w: 100,
      h: 50,
    })
  })

  it('up-right drag: flipV so the head lands on the drag end', () => {
    expect(resolveDrawRect('lineArrow', 0, 50, 100, 0, false)).toEqual({
      x: 0,
      y: 0,
      w: 100,
      h: 50,
      flipV: true,
    })
  })

  it('down-left drag: flipH', () => {
    expect(resolveDrawRect('lineArrow', 100, 0, 0, 50, false)).toEqual({
      x: 0,
      y: 0,
      w: 100,
      h: 50,
      flipH: true,
    })
  })

  it('up-left drag: flipH + flipV', () => {
    expect(resolveDrawRect('lineArrow', 100, 50, 0, 0, false)).toEqual({
      x: 0,
      y: 0,
      w: 100,
      h: 50,
      flipH: true,
      flipV: true,
    })
  })

  it('shift snaps a near-horizontal line to exactly horizontal', () => {
    expect(resolveDrawRect('line', 0, 0, 100, 10, true)).toEqual({ x: 0, y: 0, w: 100, h: 0 })
  })

  it('shift snaps a near-vertical line to exactly vertical', () => {
    expect(resolveDrawRect('line', 50, 0, 44, 80, true)).toEqual({ x: 50, y: 0, w: 0, h: 80 })
  })

  it('shift snaps a diagonal-ish line to exactly 45 degrees', () => {
    const r = resolveDrawRect('line', 0, 0, 90, 110, true)
    expect(r.x).toBe(0)
    expect(r.y).toBe(0)
    expect(r.w).toBe(r.h)
    expect(r.w).toBeGreaterThan(0)
  })
})
