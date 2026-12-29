/**
 * Arrowheads and where the line stops under them. Every number expected here was read off the
 * outlines in a PDF that PowerPoint for Windows saved, in points: the scale below makes 1 px 1 pt.
 */
import { describe, expect, it } from 'vitest'
import type { ArrowEnd } from '@genoffice/pptx-engine'
import { drawLine, drawLines, hasLooseEnds } from '../src/line-ends'
import { connectorPath, connectorPoints } from '../src/preset-geometry'

const PT = 0.75

function draw(path: string, width: number, ends: { head?: ArrowEnd; tail?: ArrowEnd }) {
  const stroke = { widthPx: width, headEnd: ends.head, tailEnd: ends.tail }
  const { path: line, heads = '' } = drawLine(path, stroke, PT)
  return {
    line: corners(line),
    heads: heads
      .split('Z')
      .map(corners)
      .filter((h) => h.length),
  }
}

/** The points a path goes through, without the control points of its curves */
function corners(path: string): number[][] {
  return [...path.matchAll(/[MLC][^MLCZ]*/g)].map((m) =>
    m[0].slice(1).trim().split(/\s+/).slice(-2).map(Number),
  )
}

/** Point by point ('x,y x,y'), to the hundredths the PDF is written in and what they lose there */
function expectPoints(got: number[][], points: string): void {
  const want = points.split(' ').map((p) => p.split(',').map(Number))
  const near = (p: number[], i: number) =>
    Math.hypot(p[0]! - want[i]![0]!, p[1]! - want[i]![1]!) < 0.05
  expect(got.length === want.length && got.every(near) ? want : got).toEqual(want)
}

const LINE = 'M 0 0 L 120 0'

describe('the heads of a straight line', () => {
  it('are of two points where the line is thinner, and grow with it from there', () => {
    const triangle = (width: number) => draw(LINE, width, { tail: { type: 'triangle' } })
    for (const width of [0.25, 0.75, 2]) {
      expectPoints(triangle(width).heads[0]!, '114,-3 120,0 114,3')
      expectPoints(triangle(width).line, '0,0 115,0')
    }
    expectPoints(triangle(3).heads[0]!, '111,-4.5 120,0 111,4.5')
    expectPoints(triangle(3).line, '0,0 112.5,0')
    expectPoints(triangle(10).heads[0]!, '90,-15 120,0 90,15')
    expectPoints(triangle(10).line, '0,0 95,0')
  })

  it('have a width and a length of their own', () => {
    const head = (type: ArrowEnd['type'], w: ArrowEnd['w'], len: ArrowEnd['len']) =>
      draw(LINE, 3, { tail: { type, w, len } })
    expectPoints(head('triangle', 'sm', 'lg').heads[0]!, '105,-3 120,0 105,3')
    expectPoints(head('triangle', 'lg', 'sm').heads[0]!, '114,-7.5 120,0 114,7.5')
    // a stealth head is notched by one, two or three line widths, and the line stops at the notch
    for (const [len, notch, back] of [
      ['sm', 117, 114],
      ['med', 114, 111],
      ['lg', 111, 105],
    ] as const) {
      const { heads, line } = head('stealth', 'med', len)
      expectPoints(heads[0]!, `${notch},0 ${back},-4.5 120,0 ${back},4.5`)
      expectPoints(line, `0,0 ${notch},0`)
    }
  })

  it('stand on the end of it when they are a diamond or an oval', () => {
    const diamond = draw(LINE, 3, { tail: { type: 'diamond', w: 'sm', len: 'lg' } })
    expectPoints(diamond.heads[0]!, '120,3 112.5,0 120,-3 127.5,0')
    expectPoints(diamond.line, '0,0 120,0')
    const oval = draw(LINE, 3, { tail: { type: 'oval', w: 'lg', len: 'sm' } })
    expectPoints(oval.heads[0]!, '120,7.5 117,0 120,-7.5 123,0 120,7.5')
    expectPoints(oval.line, '0,0 120,0')
  })

  it('are two strokes as wide as the line when they are open', () => {
    // the outer corner touches the end; the strokes end round, and are measured along their middle
    const open = (width: number, w?: ArrowEnd['w'], len?: ArrowEnd['len']) =>
      draw(LINE, width, { tail: { type: 'arrow', w, len } })
    expectPoints(
      open(3).heads[0]!,
      '120,0 108.79,6.55 106.73,6.01 107.27,3.95 114.04,0 107.27,-3.95 106.73,-6.01 108.79,-6.55',
    )
    expectPoints(open(3).line, '0,0 117.03,0')
    expectPoints(open(0.25).line, '0,0 119.75,0')
    expectPoints([open(0.25).heads[0]![1]!], '113.82,3.61')
    expectPoints([open(3, 'sm', 'sm').heads[0]![1]!], '111.97,5.02')
    expectPoints([open(3, 'lg', 'lg').heads[0]![1]!], '104.14,8.81')
  })

  it('are drawn whole on a line too short for them, which is not drawn itself', () => {
    const both = (length: number, type: ArrowEnd['type']) =>
      draw(`M 0 0 L ${length} 0`, 3, { head: { type }, tail: { type } })
    const triangles = both(12, 'triangle')
    expectPoints(triangles.heads[0]!, '9,4.5 0,0 9,-4.5')
    expectPoints(triangles.heads[1]!, '3,-4.5 12,0 3,4.5')
    expect(triangles.line).toEqual([])
    expect(both(12, 'stealth').line).toEqual([])
    expect(both(5, 'arrow').line).toEqual([])
    // one that goes nowhere has no way for them to point
    expect(both(0, 'triangle').heads).toEqual([])
  })
})

describe('the heads of a connector that turns', () => {
  const bent = (preset: string, w: number, h: number, adj1 = 50000) =>
    connectorPath(preset, connectorPoints(preset, w, h, false, false, { adj1 }))

  it('point along the last leg', () => {
    const path = bent('bentConnector3', 100, 25, 90000)
    const { heads, line } = draw(path, 3, {
      head: { type: 'triangle' },
      tail: { type: 'triangle' },
    })
    expectPoints(heads[0]!, '9,4.5 0,0 9,-4.5')
    expectPoints(heads[1]!, '91,20.5 100,25 91,29.5')
    expectPoints(line, '7.5,0 90,0 90,25 92.5,25')
  })

  it('look back as far as they are long when that leg is shorter', () => {
    const path = bent('bentConnector3', 100, 25, 97000)
    const tail = (type: ArrowEnd['type']) => draw(path, 3, { tail: { type } })
    expectPoints(tail('triangle').heads[0]!, '101.24,15.01 100,25 92.76,18.01')
    expectPoints(tail('triangle').line, '0,0 97,0 97.5,17.93')
    expectPoints(tail('stealth').line, '0,0 97,0 97,19.8')
    // under an oval the line runs on to the very end
    expectPoints(tail('oval').line, '0,0 97,0 100,25')
    // an open head is only as deep as its corner
    expectPoints(tail('arrow').line, '0,0 97,0 97,25 97.03,25')
    const short = draw(bent('bentConnector2', 100, 8), 3, {
      tail: { type: 'triangle', w: 'lg', len: 'lg' },
    })
    expectPoints(short.heads[0]!, '91.31,-6.34 100,8 83.31,6.34')
    expectPoints(short.line, '0,0 88.58,0.8')
  })

  it('turn with a curve', () => {
    const curve = bent('curvedConnector3', 100, 50)
    const { heads, line } = draw(curve, 3, {
      head: { type: 'triangle' },
      tail: { type: 'triangle' },
    })
    expectPoints(heads[0]!, '8.72,5.02 0,0 9.25,-3.97')
    expectPoints(heads[1]!, '91.28,44.98 100,50 90.75,53.97')
    expectPoints([line[0]!, line.at(-1)!], '7.49,0.44 92.51,49.56')
    const tight = draw(bent('curvedConnector3', 30, 25), 3, {
      head: { type: 'triangle', w: 'lg', len: 'lg' },
    })
    expectPoints(tight.heads[0]!, '9.66,13.71 0,0 16.77,0.51')
  })
})

describe('the heads of a freeform', () => {
  const arrows = { head: { type: 'triangle' }, tail: { type: 'triangle' } } as const

  it('stand on every loose end, and on none that is closed', () => {
    const open = draw('M 0 0 L 50 30 L 100 0', 3, arrows)
    expectPoints(open.heads[0]!, '5.4,8.49 0,0 10.03,0.77')
    expectPoints(open.heads[1]!, '89.97,0.77 100,0 94.6,8.49')
    expectPoints(open.line, '6.43,3.86 50,30 93.57,3.86')
    expect(draw('M 0 0 L 40 30 M 60 30 L 100 0', 3, arrows).heads).toHaveLength(4)
    // back where it started, but not closed: the ends are still loose
    expect(draw('M 0 0 L 50 30 L 100 0 L 0 0', 3, arrows).heads).toHaveLength(2)
    // a path that is closed anywhere has none, not even on the part that is open
    const closed = draw('M 0 0 L 50 30 L 100 0 Z M 0 40 L 100 40', 3, arrows)
    expect(closed.heads).toEqual([])
    expectPoints(closed.line, '0,0 50,30 100,0 0,40 100,40')
  })

  it('are shared out over the paths of a shape: the start on the first, the end on the last', () => {
    const stroke = { widthPx: 3, headEnd: { type: 'triangle' }, tailEnd: { type: 'oval' } } as const
    const line = (y: number) => `M 0 ${y} L 100 ${y}`
    const RING = 'M 30 30 L 70 30 L 50 70 Z'
    const heads = (...paths: string[]) => drawLines(paths, stroke, PT).heads?.match(/M [^LC]*/g)
    const [start, end] = [(y: number) => `M 9 ${y + 4.5} `, (y: number) => `M 100 ${y + 4.5} `]
    expect(heads(line(10), line(50), line(90))).toEqual([start(10), end(90)])
    expect(heads(line(10), RING, line(90))).toEqual([start(10), end(90)])
    // the paths that have none do not count
    expect(heads(RING, line(10))).toEqual([start(10), end(10)])
    expect(heads(line(10), `${RING} ${line(90)}`)).toEqual([start(10), end(10)])
    expect(heads(RING)).toBeUndefined()
  })

  it('leave no hole where two of them overlap', () => {
    const turn = (points: number[][]) =>
      points.reduce((sum, [x, y], i) => {
        const [nx, ny] = points[(i + 1) % points.length]!
        return sum + x! * ny! - nx! * y!
      }, 0)
    for (const type of ['triangle', 'stealth', 'diamond', 'oval', 'arrow'] as const)
      for (const head of draw('M 0 0 L 50 30', 3, { head: { type }, tail: { type } }).heads)
        expect(turn(head), type).toBeGreaterThan(0)
  })

  it('are offered where anything of it is open', () => {
    expect(hasLooseEnds(['M 0 0 L 40 30 M 60 30 L 100 0'])).toBe(true)
    expect(hasLooseEnds(['M 0 0 L 9 0 L 9 9 Z', 'M 0 0 L 40 30'])).toBe(true)
    expect(hasLooseEnds(['M 0 0 L 40 30 M 0 0 L 9 0 L 9 9 Z'])).toBe(false)
    expect(hasLooseEnds([''])).toBe(false)
  })

  it('turn with its curves', () => {
    const { heads } = draw('M 0 30 C 20 -10 80 -10 100 30', 3, arrows)
    expectPoints(heads[0]!, '8.53,24.66 0,30 0.84,19.98')
    // a quadratic curve is the cubic one through the same points
    const quadratic = draw('M 0 30 Q 30 -30 90 30', 3, arrows)
    expect(quadratic).toEqual(draw('M 0 30 C 20 -10 50 -10 90 30', 3, arrows))
  })

  it('leaves a line without heads as it is', () => {
    expect(drawLine('M 0 0 Q 5 5 10 0', { widthPx: 3 }, PT)).toEqual({ path: 'M 0 0 Q 5 5 10 0' })
  })
})
