import { describe, expect, it } from 'vitest'
import { GUIDE_STEP_EMU, gridDrawing, gridLine, newGuidePosition } from '../src/renderer/snap-grid'
import { parseZoomPercent } from '../src/renderer/view-zoom'

describe('the grid of a slide', () => {
  // dragged on PowerPoint for Windows, in points on a slide of 960 x 540
  it('puts a dragged edge on the nearest line, counted from the center', () => {
    expect(gridLine(329.44, 6, 960)).toBe(330)
    expect(gridLine(307.16, 6, 960)).toBe(306)
    expect(gridLine(329.44, 28.3464, 960)).toBeCloseTo(338.27, 2)
    expect(gridLine(314.7, 28.3464, 540)).toBeCloseTo(326.69, 2)
  })

  it('is drawn with lines and dots far enough apart to see, on lines objects snap to', () => {
    const cm = 1280 / 33.867
    expect(gridDrawing(cm / 5, 1)).toEqual({ line: cm, dot: cm / 5 })
    for (const [step, zoom] of [
      [cm / 5, 0.3],
      [cm, 1],
      [cm * 5, 2],
      [1, 0.1],
    ] as const) {
      const { line, dot } = gridDrawing(step, zoom)!
      expect(line * zoom).toBeGreaterThanOrEqual(36 - 1e-6)
      expect(dot * zoom).toBeGreaterThanOrEqual(5 - 1e-6)
      expect(line / step).toBeCloseTo(Math.round(line / step), 6)
      expect(line / dot).toBeCloseTo(Math.round(line / dot), 6)
    }
    expect(gridDrawing(0, 1)).toBeNull()
  })
})

it('a new guide lands 12.5 pt past the last one of its direction, the first in the center', () => {
  const step = GUIDE_STEP_EMU / 9144000
  const guides = [
    { axis: 'h', pos: 0.5 },
    { axis: 'v', pos: 0.5 },
  ] as Array<{ axis: 'v' | 'h'; pos: number }>
  guides.push({ axis: 'v', pos: newGuidePosition(guides, 'v', step) })
  guides.push({ axis: 'v', pos: newGuidePosition(guides, 'v', step) })
  // eighths of a point on a slide 720 pt wide
  expect(guides.filter((g) => g.axis === 'v').map((g) => Math.round(g.pos * 5760))).toEqual([
    2880, 2980, 3080,
  ])
  expect(newGuidePosition([], 'h', step)).toBe(0.5)
  expect(newGuidePosition([{ axis: 'v', pos: 0.995 }], 'v', step)).toBe(1)
})

it('reads a typed zoom only within what the view can take', () => {
  expect(parseZoomPercent(' 82 % ', 0.1, 4)).toBe(82)
  expect(parseZoomPercent('66', 0.1, 4)).toBe(66)
  for (const text of ['', '5', '401%', '1e2', 'abc'])
    expect(parseZoomPercent(text, 0.1, 4)).toBeNull()
})
