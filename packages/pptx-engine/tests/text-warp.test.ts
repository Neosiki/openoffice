import { describe, expect, it } from 'vitest'
import {
  TEXT_WARP_NAMES,
  textWarp,
  textWarpHandles,
  warpsAlongPath,
  type WarpSegment,
} from '../src/text-warp'

const ends = (path: WarpSegment[]) => {
  const at = (s: WarpSegment, last: boolean): number[] =>
    'points' in s
      ? s.points[last ? s.points.length - 1 : 0]!
      : [s.cx + s.rx * Math.cos(last ? s.to : s.from), s.cy + s.ry * Math.sin(last ? s.to : s.from)]
  return [...at(path[0]!, false), ...at(path[path.length - 1]!, true)].map((v) => Math.round(v) + 0)
}

describe('textWarp', () => {
  it('has the paths of every warp, in pairs but for those text stands on', () => {
    expect(TEXT_WARP_NAMES).toHaveLength(40)
    for (const name of TEXT_WARP_NAMES) {
      const { paths, along } = textWarp(name, 200, 100)!
      expect(along, name).toBe(warpsAlongPath(name))
      expect(along ? 0 : paths.length % 2, name).toBe(0)
      for (const path of paths) expect(ends(path).every(Number.isFinite), name).toBe(true)
    }
    expect(textWarp('textNoShape', 200, 100)).toBeUndefined()
    expect(textWarp('textPlain', 0, 100)).toBeUndefined()
  })

  it('reads lines, curves and arcs', () => {
    expect(textWarp('textPlain', 200, 100)!.paths.map(ends)).toEqual([
      [0, 0, 200, 0],
      [0, 100, 200, 100],
    ])
    expect(textWarp('textTriangle', 200, 100)!.paths[0]).toHaveLength(2)
    expect(textWarp('textWave1', 200, 100)!.paths.map(ends)).toEqual([
      [0, 13, 200, 13],
      [0, 88, 200, 88],
    ])
    expect(textWarp('textArchUp', 200, 100)!.paths.map(ends)).toEqual([[0, 50, 200, 50]])
  })

  it('takes the angle of an arc for that of the ellipse, as PowerPoint does', () => {
    const [arc] = textWarp('textArchUp', 800, 300, { adj: 200 * 60000 })!.paths[0]!
    expect(arc).toMatchObject({ rx: 400, ry: 150 })
    const { from, to } = arc as Extract<WarpSegment, { cx: number }>
    expect((from * 180) / Math.PI).toBeCloseTo(200)
    expect((to * 180) / Math.PI).toBeCloseTo(340)
  })

  it('moves its handle', () => {
    const [handle] = textWarpHandles('textWave1', 200, 100)
    expect([handle!.x, handle!.y]).toEqual([0, 12.5])
    expect(handle!.dragTo(0, 20).adj1).toBe(20000)
    // the angle an arch starts at has a name for its default
    expect(textWarpHandles('textArchUp', 200, 100)[0]).toMatchObject({ x: 0 })
  })
})
