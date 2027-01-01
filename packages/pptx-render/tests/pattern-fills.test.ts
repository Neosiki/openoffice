import { describe, expect, it } from 'vitest'
import { patternGrid } from '../src/pattern-fills'

const density = (g: number[][]) => g.flat().reduce((sum, v) => sum + v, 0) / 64
const rows = (preset: string) =>
  patternGrid(preset).map((row) => row.map((v) => (v ? '#' : '.')).join(''))

describe('patternGrid', () => {
  it('percent presets have the dots of PowerPoint, which are not quite their percentage', () => {
    for (const [name, dots] of [
      ['pct5', 2],
      ['pct10', 4],
      ['pct25', 16],
      ['pct30', 24],
      ['pct50', 32],
      ['pct75', 56],
      ['pct90', 62],
    ] as const) {
      expect(density(patternGrid(name)) * 64).toBe(dots)
    }
    expect(rows('pct5')).toEqual([
      '#.......',
      '........',
      '........',
      '........',
      '....#...',
      '........',
      '........',
      '........',
    ])
  })

  it('the light stripes come every four dots, the plain ones every eight', () => {
    expect(rows('ltHorz').filter((r) => r === '########')).toHaveLength(2)
    expect(rows('horz').filter((r) => r === '########')).toHaveLength(1)
    expect(rows('ltVert')[0]).toBe('#...#...')
    expect(rows('vert')[0]).toBe('#.......')
    expect(rows('ltDnDiag').slice(0, 4)).toEqual(['#...#...', '.#...#..', '..#...#.', '...#...#'])
  })

  it('the plain diagonals are smooth: a faint dot on either side of the line', () => {
    const down = patternGrid('dnDiag')
    for (let v = 0; v < 8; v++) {
      expect(down[v]![v]).toBeCloseTo(0.92)
      expect(down[v]![(v + 1) % 8]).toBeCloseTo(0.25)
      expect(down[v]![(v + 7) % 8]).toBeCloseTo(0.25)
      expect(down[v]![(v + 4) % 8]).toBe(0)
    }
    expect(patternGrid('upDiag')).toEqual(down.map((row) => [...row].reverse()))
  })

  it('unknown presets fall back to a visible pattern', () => {
    const g = patternGrid('nonsense42')
    expect(density(g)).toBeGreaterThan(0.05)
    expect(density(g)).toBeLessThan(0.95)
  })
})
