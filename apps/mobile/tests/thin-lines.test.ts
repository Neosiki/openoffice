import { describe, expect, it } from 'vitest'
import { thinLinesOnPixels } from '../src/renderer/editors/shared/thinLines'

const CRISP = ' shape-rendering="crispEdges"'
const line = (x1: number, y1: number, x2: number, y2: number, rest = CRISP) =>
  `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#123456" stroke-width="0.48"${rest}/>`
const page = (body: string) => `<svg width="100" height="200" viewBox="0 0 100 200">${body}</svg>`

/** The bars of the page in pixels of a picture `scale` times its size. */
function bars(svg: string, scale: number) {
  return [
    ...svg.matchAll(/<rect x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"/g),
  ].map((found) => found.slice(1).map((n) => Number(n) * scale))
}

describe('thin lines of a page picture', () => {
  it('fill whole pixels, wherever they stand', () => {
    const scale = 1.64
    const lines = Array.from({ length: 40 }, (_, i) => line(10, 10 + i * 3.37, 90, 10 + i * 3.37))
    const svg = thinLinesOnPixels(page(lines.join('')), 164, 328)
    expect(svg).not.toContain('<line')
    expect(svg).toContain('fill="#123456"')
    const drawn = bars(svg, scale)
    expect(drawn).toHaveLength(40)
    drawn.forEach(([x, y, w, h], i) => {
      for (const edge of [x, y, w, h]) expect(edge).toBeCloseTo(Math.round(edge), 3)
      expect(h).toBeCloseTo(1, 3)
      expect(Math.abs(y + 0.5 - (10 + i * 3.37) * scale)).toBeLessThanOrEqual(0.501)
    })
  })

  it('meet in the corners of a table', () => {
    const svg = thinLinesOnPixels(
      page(line(10.3, 20.7, 60.2, 20.7) + line(10.3, 20.7, 10.3, 50) + line(60.2, 50, 60.2, 20.7)),
      164,
      328,
    )
    const [top, left, right] = bars(svg, 1.64)
    expect(left[0]).toBeCloseTo(top[0], 3)
    expect(left[1]).toBeCloseTo(top[1], 3)
    expect(right[0] + right[2]).toBeCloseTo(top[0] + top[2], 3)
  })

  it('leave every other line as drawn', () => {
    const svg = page(
      line(0, 0, 50, 50) +
        line(0, 10, 50, 10, '') +
        line(0, 10, 50, 10, ` stroke-dasharray="3 3"${CRISP}`),
    )
    expect(thinLinesOnPixels(svg, 164, 328)).toBe(svg)
    expect(thinLinesOnPixels(line(0, 10, 50, 10), 164, 328)).toBe(line(0, 10, 50, 10))
  })
})
