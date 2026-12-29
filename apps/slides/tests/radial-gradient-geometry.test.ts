import { describe, it, expect } from 'vitest'
import { fillToKonva, radialCircleGeometry } from '../src/renderer/konva-adapter'

// Google Slides corner radial: <a:path path="circle"><a:fillToRect b="100%" r="100%"/></a:path>
// <a:tileRect l="-100%" t="-100%"/> -> focus at the shape's top-left, 100% ring on the
// bottom-right corner (measured on PowerPoint: top-left pixel is the pos-0 color, the
// far corner reaches the pos-1 color)
describe('radialCircleGeometry', () => {
  it('top-left fillToRect focus with a tileRect grown up/left runs corner to corner', () => {
    const g = radialCircleGeometry(580, 305, { x: 0, y: 0 }, { l: -1, t: -1, r: 0, b: 0 })
    expect(g.cx).toBe(0)
    expect(g.cy).toBe(0)
    expect(g.r).toBeCloseTo(Math.hypot(580, 305), 6)
  })

  it('mirrored idiom (fillToRect l=t=100%, tileRect r=b=-100%) focuses bottom-right', () => {
    const g = radialCircleGeometry(400, 200, { x: 1, y: 1 }, { l: 0, t: 0, r: -1, b: -1 })
    expect(g.cx).toBe(400)
    expect(g.cy).toBe(200)
    expect(g.r).toBeCloseTo(Math.hypot(400, 200), 6)
  })

  it('default centered case keeps the ring on the shape corner', () => {
    const g = radialCircleGeometry(400, 200)
    expect(g.cx).toBe(200)
    expect(g.cy).toBe(100)
    expect(g.r).toBeCloseTo(Math.hypot(200, 100), 6)
    expect(radialCircleGeometry(400, 200, { x: 0.5, y: 0.5 }, { l: 0, t: 0, r: 0, b: 0 })).toEqual(
      g,
    )
  })

  // read off a red → green → blue ramp PowerPoint for Windows drew in a box of 295 × 180
  it('a focus off the middle leaves the ring on the corners, and the ramp runs to it from there', () => {
    const [w, h] = [295, 180]
    /** where along the ramp the point is: which of the circles from the focus to the ring it is on */
    const at = (g: ReturnType<typeof radialCircleGeometry>, x: number, y: number) => {
      const [px, py, dx, dy] = [x - g.fx, y - g.fy, g.cx - g.fx, g.cy - g.fy]
      const a = g.r ** 2 - dx ** 2 - dy ** 2
      const b = px * dx + py * dy
      return (Math.sqrt(b ** 2 + a * (px ** 2 + py ** 2)) - b) / a
    }
    const corner = radialCircleGeometry(w, h, { x: 1, y: 1 })
    const top = radialCircleGeometry(w, h, { x: 0.5, y: 0 })
    const tiled = radialCircleGeometry(w, h, { x: 0, y: 0 }, { l: 0, t: 0, r: -1, b: -1 })
    for (const [g, x, y, t] of [
      [corner, 0, 0, 1],
      [corner, w, 0, 1],
      [corner, 0, h, 1],
      [corner, w / 2, h / 2, 0.5],
      [top, 0, 0, 1],
      [top, w, h, 1],
      [top, w / 2, h / 2, 0.345],
      [tiled, w, 0, 0.5],
      [tiled, w, h, 0.5],
      [tiled, w / 2, h / 2, 0.25],
    ] as const)
      expect(Math.abs(at(g, x, y) - t), `${x},${y}`).toBeLessThan(0.01)
  })

  it('positive tileRect insets never shrink the ring below the shape corner', () => {
    const g = radialCircleGeometry(400, 200, { x: 0.5, y: 0.5 }, { l: 0.2, t: 0.2, r: 0.2, b: 0.2 })
    expect(g.r).toBeCloseTo(Math.hypot(200, 100), 6)
  })

  it('fillToKonva circle fill uses the derived center and radius', () => {
    const r = fillToKonva(
      {
        kind: 'gradient',
        stops: [
          { pos: 0, color: '#5DE0E6' },
          { pos: 1, color: '#004AAD' },
        ],
        angleDeg: 0,
        radial: true,
        path: 'circle',
        center: { x: 0, y: 0 },
        tileRect: { l: -1, t: -1, r: 0, b: 0 },
      },
      580,
      305,
    )
    expect(r.fillRadialGradientStartPoint).toEqual({ x: 0, y: 0 })
    expect(r.fillRadialGradientEndRadius).toBeCloseTo(Math.hypot(580, 305), 6)
    expect(r.fillRadialGradientColorStops!.slice(-2)).toEqual([1, '#004AAD'])
  })
})
