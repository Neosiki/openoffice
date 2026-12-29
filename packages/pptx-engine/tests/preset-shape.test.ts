import { describe, expect, it } from 'vitest'
import { parseCustGeom } from '../src/custgeom'
import { adjustHandles, presetGeometry } from '../src/preset-shape'
import { PRESET_SHAPES } from '../src/preset-shapes'

const names = PRESET_SHAPES.flatMap(([list]) => list.split(' '))

describe('presetGeometry', () => {
  it('draws every preset, and none it does not know', () => {
    expect(names).toHaveLength(187)
    for (const name of names) {
      const g = presetGeometry(name, 200, 100)!
      const d = [g.path, g.fillPath, g.strokePath].join(' ')
      expect(d, name).toMatch(/M/)
      expect(d, name).not.toMatch(/NaN|Infinity/)
    }
    expect(presetGeometry('star9', 200, 100)).toBeUndefined()
    expect(presetGeometry('rect', 0, 100)).toBeUndefined()
  })

  it('tells the shaded parts from the plain ones', () => {
    const tints = (name: string) => presetGeometry(name, 200, 100)!.fills?.map((f) => f.tint)
    expect(tints('cube')).toEqual([undefined, 'darkenLess', 'lightenLess'])
    expect(tints('rect')).toBeUndefined()
  })

  it('draws a speech bubble that points into itself without its tail', () => {
    const tail = (adj1: number, adj2: number) =>
      presetGeometry('wedgeRectCallout', 100, 100, { adj1, adj2 })!.path!
    const ys = (d: string) => d.match(/[\d.]+/g)!.map(Number)
    expect(Math.max(...ys(tail(0, 90000)))).toBeCloseTo(1.4)
    expect(tail(-10000, 30000)).toBe(tail(-20833, 50000))
  })
})

describe('a custom geometry of several paths', () => {
  const custom = (...paths: string[]) =>
    parseCustGeom(
      `<a:custGeom><a:pathLst>${paths
        .map(
          (attrs) =>
            `<a:path w="10" h="10"${attrs}><a:moveTo><a:pt x="0" y="0"/></a:moveTo><a:lnTo><a:pt x="10" y="10"/></a:lnTo></a:path>`,
        )
        .join('')}</a:pathLst></a:custGeom>`,
      100,
      100,
    )!
  const LINE = 'M 0 0 L 1 1'

  it('is one outline, and the paths one by one', () => {
    expect(custom('')).toEqual({ path: LINE })
    expect(custom('', '')).toEqual({
      path: `${LINE} ${LINE}`,
      fills: [{ path: LINE }, { path: LINE }],
      strokes: [LINE, LINE],
    })
    expect(custom('', ' fill="none"')).toEqual({
      path: LINE,
      strokePath: LINE,
      strokes: [LINE, LINE],
    })
    // whatever is filled is in the one outline, stroked or not
    expect(custom('', ' stroke="0" fill="darken"')).toEqual({
      fillPath: `${LINE} ${LINE}`,
      strokePath: LINE,
      fills: [{ path: LINE }, { path: LINE, tint: 'darken' }],
    })
  })
})

describe('adjustHandles', () => {
  it('sit where the shape is adjusted, and move it there', () => {
    const [handle] = adjustHandles('roundRect', 200, 100)
    expect(handle).toMatchObject({ x: expect.closeTo(16.667, 2), y: 0 })
    expect(handle!.dragTo(30, 40)).toEqual({ adj: 30000 })
    expect(handle!.dragTo(500, 0)).toEqual({ adj: 50000 })
    expect(handle!.dragTo(-9, 0)).toEqual({ adj: 0 })
  })

  it('keep the other adjustments, and move in both directions at once', () => {
    const [, head] = adjustHandles('rightArrow', 200, 100, { adj1: 20000, adj2: 50000 })
    expect(head!.dragTo(120, 9)).toEqual({ adj1: 20000, adj2: 80000 })
    const [tip] = adjustHandles('wedgeRectCallout', 200, 100)
    expect(tip!.dragTo(220, -10)).toEqual({ adj1: 60000, adj2: -60000 })
  })

  it('go round the centre of a pie', () => {
    const [start] = adjustHandles('pie', 100, 100)
    expect(start!.dragTo(50, 100).adj1).toBe(5400000)
  })

  it('of every preset come nearer when they are dragged, or stay at their limit', () => {
    for (const name of names) {
      const handles = adjustHandles(name, 200, 160)
      handles.forEach((handle, i) => {
        const to = {
          x: handle.x + (handle.x > 100 ? -7 : 7),
          y: handle.y + (handle.y > 80 ? -5 : 5),
        }
        const adjust = handle.dragTo(to.x, to.y)
        for (const v of Object.values(adjust)) expect(Number.isSafeInteger(v), name).toBe(true)
        const back = adjustHandles(name, 200, 160, adjust)[i]!.dragTo(handle.x, handle.y)
        const again = adjustHandles(name, 200, 160, back)[i]!
        expect(Math.hypot(again.x - handle.x, again.y - handle.y), `${name} ${i}`).toBeLessThan(1)
      })
    }
  })
})
