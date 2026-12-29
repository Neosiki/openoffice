import { describe, expect, it } from 'vitest'
import { clusterRects } from '../src/analyze/cluster'
import { groupStrokes } from '../src/analyze/table'
import type { Rect } from '../src/geometry'
import type { Stroke } from '../src/ir'

/** the pairwise clustering this replaced: the meaning of the result */
function clusterPairwise(boxes: readonly Rect[], tol: number): Rect[][] {
  const touches = (a: Rect, b: Rect): boolean =>
    a.x0 <= b.x1 + tol && b.x0 <= a.x1 + tol && a.y0 <= b.y1 + tol && b.y0 <= a.y1 + tol
  const parent = boxes.map((_, i) => i)
  const find = (i: number): number => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]!]!
      i = parent[i]!
    }
    return i
  }
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      if (touches(boxes[i]!, boxes[j]!)) {
        const ri = find(i)
        const rj = find(j)
        if (ri !== rj) parent[rj] = ri
      }
    }
  }
  const byRoot = new Map<number, Rect[]>()
  for (let i = 0; i < boxes.length; i++) {
    const root = find(i)
    let list = byRoot.get(root)
    if (!list) byRoot.set(root, (list = []))
    list.push(boxes[i]!)
  }
  return [...byRoot.values()]
}

/** repeatable random numbers in [0, 1) (mulberry32) */
function randomFrom(seed: number): () => number {
  let a = seed
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const rect = (x: number, y: number, w: number, h: number): Rect => ({
  x0: x,
  y0: y,
  x1: x + w,
  y1: y + h,
})
const EMPTY: Rect = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity }

type Shape = (r: () => number, i: number) => Rect
const SHAPES: Record<string, Shape> = {
  'short pieces': (r) => rect(r() * 600, r() * 800, r() * 6, r() * 6),
  'sparse pieces': (r) => rect(r() * 6000, r() * 8000, r() * 40, r() * 40),
  points: (r) => rect(r() * 900, r() * 900, 0, 0),
  'long and thin': (r) =>
    r() < 0.5 ? rect(r() * 9000, r() * 9000, r() * 900, 0) : rect(r() * 9000, r() * 9000, 0, 900),
  // whole numbers: many pairs are apart by exactly the tolerance
  'on a grid': (r) => rect(10 * Math.floor(r() * 60), 10 * Math.floor(r() * 60), 5, 0),
  'exactly the tolerance apart': (_, i) => rect((i * 7919) % 5000, 0, 0.1, 0.1),
  'one place': (r) => rect(100 + r() * 0.001, 100, r(), r()),
  'copies of a few': (r) => rect(Math.floor(r() * 5) * 77, Math.floor(r() * 5) * 77, 3, 3),
  'few huge among small': (r) =>
    r() < 0.02
      ? rect(r() * 4000, r() * 4000, r() * 3000, r() * 3000)
      : rect(r() * 9000, r() * 9000, r() * 9, r() * 9),
  'a chain in mixed order': (_, i) => rect(((i * 7919) % 1000) * 12, i % 3, 5, 5),
  'inside out': (r) => rect(r() * 900, r() * 900, r() * 60 - 30, r() * 60 - 30),
  'with infinite and missing sides': (r) => {
    const box = rect(r() * 3000, r() * 3000, r() * 20, r() * 20)
    const kind = Math.floor(r() * 40)
    if (kind === 0) return EMPTY
    if (kind === 1) return { ...box, x1: Infinity }
    if (kind === 2) return { ...box, y0: -Infinity }
    if (kind === 3) return { ...box, x0: NaN }
    return box
  },
}

/** comparing every pair of so many takes far longer than the test timeout */
const MANY = 200_000

/** the same rect objects, in the same groups, in the same order */
const expectSame = (boxes: Rect[], tol: number): void => {
  const index = new Map(boxes.map((b, i) => [b, i]))
  const plain = (groups: Rect[][]): number[][] => groups.map((g) => g.map((b) => index.get(b)!))
  expect(plain(clusterRects(boxes, tol))).toEqual(plain(clusterPairwise(boxes, tol)))
}

describe('clusterRects', () => {
  for (const [name, shape] of Object.entries(SHAPES)) {
    it(`groups like the pairwise comparison: ${name}`, () => {
      for (let round = 0; round < 40; round++) {
        const random = randomFrom(round * 1000 + name.length)
        // around the tree's node size first, where a level is added
        const count = round < 20 ? round : 1 + Math.floor(random() * 500)
        const boxes = Array.from({ length: count }, (_, i) => shape(random, i))
        for (const tol of [10, 0, 0.1]) expectSame(boxes, tol)
      }
    })
  }

  it('keeps the first-rect order of groups and the input order inside them', () => {
    const [far, a, b, far2] = [
      rect(500, 0, 1, 1),
      rect(0, 0, 1, 1),
      rect(5, 0, 1, 1),
      rect(505, 0, 1, 1),
    ]
    expect(clusterRects([far!, b!, a!, far2!], 10)).toEqual([
      [far, far2],
      [b, a],
    ])
    expect(clusterRects([], 10)).toEqual([])
  })

  const SLOW: Record<string, [Shape, number]> = {
    'scattered over a page': [(r) => rect(r() * 600, r() * 800, r() * 3, r() * 3), 1],
    'all in one place': [() => rect(100, 100, 2, 2), 1],
    'no size, one place': [() => rect(100, 100, 0, 0), 1],
    'page-sized among small': [
      (r, i) => (i % 2 ? rect(0, 0, 600, 800) : rect(r() * 600, r() * 800, 1, 1)),
      1,
    ],
    'all apart': [(_, i) => rect((i % 447) * 20, Math.floor(i / 447) * 20, 1, 1), MANY],
    'without a finite point': [() => EMPTY, MANY],
  }
  for (const [name, [shape, groups]] of Object.entries(SLOW)) {
    it(`stays quick with ${MANY} rects: ${name}`, () => {
      const random = randomFrom(1)
      const boxes = Array.from({ length: MANY }, (_, i) => shape(random, i))
      const found = clusterRects(boxes, 10)
      expect(found.length).toBe(groups)
      expect(found.reduce((sum, group) => sum + group.length, 0)).toBe(MANY)
    })
  }
})

describe('groupStrokes', () => {
  /** rules of a table or a plan, 1 pt thick, many ending exactly on another */
  const ruleAt: Shape = (r) => {
    const [x, y, length] = [12 * Math.floor(r() * 40), 12 * Math.floor(r() * 60), 12 + r() * 90]
    return r() < 0.5 ? rect(x, y, length, 1) : rect(x, y, 1, length)
  }
  const strokeOf = (box: Rect): Stroke => ({
    box,
    orientation: box.x1 - box.x0 > box.y1 - box.y0 ? 'h' : 'v',
    widthPt: 1,
    color: '000000',
  })

  it('groups like the pairwise comparison', () => {
    for (let round = 0; round < 60; round++) {
      const random = randomFrom(round)
      const boxes = Array.from({ length: 1 + round * 5 }, (_, i) => ruleAt(random, i))
      const groups = groupStrokes(boxes.map(strokeOf))
      // strokes this close (pt) are touching
      expect(groups.map((g) => g.map((s) => s.box))).toEqual(clusterPairwise(boxes, 2.5))
    }
  })

  it('stays quick with a page of strokes in one place', () => {
    const boxes = Array.from({ length: MANY }, (_, i) => rect(100, 100 + (i % 3) * 3, 20, 1))
    expect(groupStrokes(boxes.map(strokeOf))).toHaveLength(1)
  })
})
