/**
 * Warped text against PowerPoint for Windows. ppt-warps.json holds, for every warp, points of the
 * letters PowerPoint draws (px from the corner of the text box, read off its PDF): "H" and "I" of
 * Arial at 40pt, in a box and in lines as given. Where PowerPoint loses the end of a curve in a
 * wide box the text was measured in another one.
 */
import { describe, expect, it } from 'vitest'
import type { TextBody } from '@genoffice/pptx-engine'
import { HeuristicMetrics } from '../src/metrics'
import type { ShapeRenderNode } from '../src/render-tree'
import { flattenSvgPath } from '../src/scene3d'
import { warpSketch } from '../src/text-art'
import { layoutText } from '../src/text-layout'
import measured from './ppt-warps.json'

// Arial's own numbers, 2048 to the em
const EM = 2048
const box = (x0: number, y0: number, x1: number, y1: number) =>
  `M ${[x0, y0, x0, y1, x1, y1, x1, y0].map((v, i) => ((i % 2 ? -v : v) * 1000) / EM).join(' ')} Z`.replace(
    /^M (\S+ \S+) (\S+ \S+) (\S+ \S+) (\S+ \S+) Z$/,
    'M $1 L $2 L $3 L $4 Z',
  )
const H = [
  [164, 0],
  [164, 1466],
  [358, 1466],
  [358, 864],
  [1120, 864],
  [1120, 1466],
  [1314, 1466],
  [1314, 0],
  [1120, 0],
  [1120, 691],
  [358, 691],
  [358, 0],
]
const GLYPHS: Record<string, { d: string; units: number }> = {
  H: {
    d: `M ${H.map(([x, y]) => `${(x! * 1000) / EM} ${(-y! * 1000) / EM}`).join(' L ')} Z`,
    units: 1479,
  },
  I: { d: box(191, 0, 385, 1466), units: 569 },
}

class Arial extends HeuristicMetrics {
  override metrics(style: { fontSizePx: number }) {
    const em = style.fontSizePx
    return { ascent: 0.9053 * em, descent: 0.2119 * em, lineGap: 0 } as never
  }
  override measure(text: string, style: { fontSizePx: number }): number {
    return [...text].reduce(
      (sum, c) => sum + ((GLYPHS[c]?.units ?? EM * 0.278) / EM) * style.fontSizePx,
      0,
    )
  }
  textOutline(char: string) {
    const glyph = GLYPHS[char]
    return glyph ? { d: glyph.d, advance: (glyph.units * 1000) / EM, top: 716, bottom: 0 } : null
  }
}

const vp = { scale: 1 } as never
const run = (text: string, more: object = {}) => ({
  text,
  fontSize: 40,
  fontFamily: 'Arial',
  color: '#000000',
  ...more,
})
const laid = (text: string[], [w, h]: number[], body: Partial<TextBody> = {}, look: object = {}) =>
  layoutText({
    body: {
      insets: { l: 0, t: 0, r: 0, b: 0 },
      paragraphs: text.map((line) => ({ align: 'center', runs: line ? [run(line, look)] : [] })),
      ...body,
    } as never,
    boxWidthPx: w!,
    boxHeightPx: h!,
    metrics: new Arial() as never,
    vp,
  })

/** The outlines of the letters as points close together, px from the corner of the box. */
const inked = (art: ShapeRenderNode[]): number[][] =>
  art.flatMap(({ pathData, box: b }) =>
    flattenSvgPath(pathData!, 24).flatMap((ring) => {
      const points: number[][] = []
      for (let i = 0; i < ring.length; i += 2) {
        const [x, y] = [ring[i]!, ring[i + 1]!]
        const j = (i + 2) % ring.length
        const [nx, ny] = [ring[j]!, ring[j + 1]!]
        const steps = Math.ceil(Math.hypot(nx - x, ny - y) / 0.5) || 1
        for (let k = 0; k < steps; k++)
          points.push([b.x + x + ((nx - x) * k) / steps, b.y + y + ((ny - y) * k) / steps])
      }
      return points
    }),
  )
const extent = (points: number[][]) => {
  const [xs, ys] = [points.map((p) => p[0]!), points.map((p) => p[1]!)]
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]
}

describe('warped text', () => {
  it.each(measured)('$warp bends the letters as PowerPoint does', ({ warp, box: size, ...it }) => {
    const points = inked(laid(it.text, size, { txWarp: { prst: warp } }).art!)
    for (let i = 0; i < it.points.length; i += 2) {
      const [x, y] = [it.points[i]!, it.points[i + 1]!]
      const off = Math.min(...points.map((p) => Math.hypot(p[0]! - x, p[1]! - y)))
      expect(off, `${x} ${y}`).toBeLessThan(2)
    }
  })

  it('fills the text area whatever the insets, the size and the anchor', () => {
    const insets = { l: 190500, t: 95250, r: 571500, b: 285750 }
    const text = laid(['HI'], [400, 200], {
      insets,
      anchor: 'bottom',
      txWarp: { prst: 'textPlain' },
    })
    const [x0, y0, x1, y1] = extent(inked(text.art!))
    expect([x0! + 20, y0! + 10, x1! + 20, y1! + 10].map(Math.round)).toEqual([0, 0, 400, 200])
  })

  it('breaks its lines at the box, but not along a path', () => {
    const long = Array(12).fill('HI').join(' ')
    const lines = (prst: string) => laid([long], [400, 300], { txWarp: { prst } }).lines.length
    expect(lines('textWave1')).toBe(2)
    expect(lines('textArchUp')).toBe(1)
  })

  it('text longer than its path shrinks to it', () => {
    const text = laid(['HI'.repeat(20)], [300, 300], { txWarp: { prst: 'textArchUp' } })
    const [x0, , x1, y1] = extent(inked(text.art!))
    expect(x0!).toBeGreaterThan(-25)
    expect(x1!).toBeLessThan(325)
    expect(y1!).toBeLessThan(165)
  })

  it('is one shape: a gradient runs over all of it', () => {
    const gradient = {
      angle: 0,
      stops: [
        { pos: 0, color: '#FF0000' },
        { pos: 1, color: '#0000FF' },
      ],
    }
    const { art } = laid(
      ['HIHI', 'HI'],
      [400, 200],
      { txWarp: { prst: 'textPlain' } },
      { gradient },
    )
    expect(art).toHaveLength(1)
    expect(art![0]!.fill).toMatchObject({ kind: 'gradient', angleDeg: 0 })
    expect(art![0]!.box).toMatchObject({ x: 0, y: 0 })
    expect(art![0]!.box.w).toBeCloseTo(400)
  })

  it('a letter no font has leaves the text to the renderer', () => {
    const text = laid(['HI?'], [400, 200], { txWarp: { prst: 'textWave1' } })
    expect(text.art).toBeUndefined()
    expect(text.txWarp).toEqual({ prst: 'textWave1' })
  })

  it('every warp has a sketch', () => {
    for (const { warp } of measured) {
      const d = warpSketch(warp, 34, 22)
      expect(d.startsWith('M '), warp).toBe(true)
      expect(d).not.toContain('NaN')
    }
    expect(warpSketch('textNoShape', 34, 22)).toBe('')
  })
})

describe('text as outlines', () => {
  const reflection = { blurRad: 0, startA: 0.5, endPos: 0.5, dist: 0 }

  it('plain text stays text', () => {
    expect(laid(['HI'], [400, 200]).art).toBeUndefined()
  })

  it('without a warp every line is a shape, and reflects under its baseline', () => {
    const { art, lines } = laid(['HI', 'HIHI'], [400, 200], {}, { reflection })
    expect(art).toHaveLength(2)
    for (const [i, node] of art!.entries()) {
      const { top, runs } = lines[i]!
      expect(node.box.y + node.base!.y).toBeCloseTo(top)
      expect(node.box.y + node.base!.stand).toBeCloseTo(runs[0]!.baselineY)
      expect(node.base!.h).toBeCloseTo(64)
      expect(node.reflection).toMatchObject({ startAlpha: 0.5, endPos: 0.5 })
    }
  })

  it('looks that differ are shapes of their own', () => {
    const { art } = laid(['HI'], [400, 200], {
      paragraphs: [
        { runs: [run('H', { reflection }), run('I', { reflection, color: '#FF0000' })] },
      ],
    } as never)
    expect(art!.map((n) => n.fill)).toEqual([
      { kind: 'solid', color: '#000000' },
      { kind: 'solid', color: '#FF0000' },
    ])
  })

  it('the underline is drawn with the letters', () => {
    const plain = laid(['HI'], [400, 200], {}, { reflection })
    const lined = laid(['HI'], [400, 200], {}, { reflection, underline: true })
    const under = extent(inked(lined.art!))[3]! - extent(inked(plain.art!))[3]!
    expect(under / 53.333).toBeCloseTo(0.1785, 2)
  })

  it('a gradient keeps the colours the line gives it', () => {
    const gradient = {
      angle: 0,
      stops: [
        { pos: 0, color: '#000000' },
        { pos: 1, color: '#FFFFFF' },
      ],
    }
    const { art, lines } = laid(['HI'], [400, 200], {}, { reflection, gradient })
    const fill = art![0]!.fill as { stops: Array<{ pos: number; color: string }> }
    const line = lines[0]!.runs[0]!
    const at = (art![0]!.box.x - line.x) / line.widthPx
    expect(fill.stops[0]!.pos).toBe(0)
    expect(parseInt(fill.stops[0]!.color.slice(1, 3), 16) / 255).toBeCloseTo(at, 1)
  })

  it('a bevel and a turn of the text ask for its outlines', () => {
    const scene3d = { cameraPreset: 'orthographicFront' }
    const bevel = { bevelTop: { wEmu: 38100, hEmu: 38100, preset: 'circle' } }
    expect(laid(['HI'], [400, 200], { scene3d }).art).toBeUndefined()
    expect(laid(['HI'], [400, 200], { scene3d: { ...scene3d, ...bevel } }).art).toHaveLength(1)
    const turned = { cameraPreset: 'isometricOffAxis1Right' }
    // it turns about the middle of its lines, which stand in the middle of the box
    const { box: at } = laid(['HI', 'H'], [400, 200], { scene3d: turned }).art![0]!
    expect(at.x + at.w / 2).toBeCloseTo(200)
    expect(at).toMatchObject({ y: 0, h: 128 })
  })
})
