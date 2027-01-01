/** The dots of a pattern fill belong to the page: what turns or flips a shape leaves them alone. */
import { describe, expect, it } from 'vitest'
import { pinPatterns, type PlaneMatrix } from '../src/pattern-anchor'
import type { PlacedBox } from '../src/coords'
import type { RenderFill, RenderNode } from '../src/render-tree'

const box = (x: number, y: number, w: number, h: number, more: Partial<PlacedBox> = {}) =>
  ({
    x,
    y,
    w,
    h,
    rotationDeg: 0,
    flipH: false,
    flipV: false,
    centerX: x + w / 2,
    centerY: y + h / 2,
    ...more,
  }) as PlacedBox
const pattern = (): RenderFill => ({
  kind: 'pattern',
  preset: 'pct50',
  fg: '#000000',
  bg: '#FFFFFF',
  cellPx: 8,
})
const shape = (at: PlacedBox) => ({ type: 'shape', box: at, fill: pattern() }) as RenderNode
const wayOf = (fill: RenderFill) => (fill as { toPage?: PlaneMatrix }).toPage!
const to = (m: PlaneMatrix, x: number, y: number) => [
  m[0] * x + m[2] * y + m[4],
  m[1] * x + m[3] * y + m[5],
]

describe('pinPatterns', () => {
  it('a plain shape is only moved', () => {
    const node = shape(box(30, 40, 100, 50))
    pinPatterns([node])
    expect(wayOf((node as { fill: RenderFill }).fill)).toEqual([1, 0, 0, 1, 30, 40])
  })

  it('a quarter turn is exact, about the middle of the box', () => {
    const node = shape(box(0, 0, 100, 50, { rotationDeg: 90 }))
    pinPatterns([node])
    const m = wayOf((node as { fill: RenderFill }).fill)
    expect(m.slice(0, 4).map((v) => v + 0)).toEqual([0, 1, -1, 0])
    expect(to(m, 0, 0)).toEqual([75, -25])
    expect(to(m, 50, 25)).toEqual([50, 25])
  })

  it('flips and turns of the groups around a shape add up', () => {
    const inner = shape(box(10, 0, 20, 20, { rotationDeg: 90 }))
    const group = {
      type: 'group',
      box: box(100, 100, 40, 20, { flipH: true }),
      children: [inner],
    } as unknown as RenderNode
    pinPatterns([group])
    const m = wayOf((inner as { fill: RenderFill }).fill)
    // turned, its top-left corner is at (30, 0) in the group, which the flip puts at 40 - 30
    expect(to(m, 0, 0)).toEqual([110, 100])
    expect(to(m, 20, 0)).toEqual([110, 120])
  })

  it('a table cell counts from the table', () => {
    const fill = pattern()
    const table = {
      type: 'table',
      box: box(5, 6, 100, 50),
      cells: [{ x: 50, y: 25, w: 50, h: 25, fill }],
    } as unknown as RenderNode
    pinPatterns([table])
    expect(to(wayOf(fill), 0, 0)).toEqual([55, 31])
  })
})
