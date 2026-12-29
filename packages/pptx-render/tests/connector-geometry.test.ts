/**
 * Connector geometry tests:
 * - bent elbow positions (controlled by adj)
 * - curved bezier control point counts
 * - ArrowHead size conversion
 */
import { describe, it, expect } from 'vitest'
import { connectorPath, connectorPoints, connectorBezier } from '../src/preset-geometry'
import { openPptx } from '@genoffice/pptx-engine'
import { buildRenderSlide } from '../src/index'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const here = dirname(fileURLToPath(import.meta.url))
const enginePptx = (name: string) =>
  readFileSync(join(here, '..', '..', 'pptx-engine', 'tests', 'fixtures', name))

// ── bent connector elbows ─────────────────────────────────────────────────

describe('connectorPoints: the two straight lines', () => {
  it('line falls to the right, lineInv rises to the right, and a flip turns either over', () => {
    expect(connectorPoints('line', 100, 60, false, false)).toEqual([0, 0, 100, 60])
    expect(connectorPoints('lineInv', 100, 60, false, false)).toEqual([0, 60, 100, 0])
    expect(connectorPoints('lineInv', 100, 60, false, true)).toEqual([0, 0, 100, 60])
    expect(connectorPoints('straightConnector1', 100, 60, false, false)).toEqual([0, 0, 100, 60])
  })
})

describe('connectorPoints: bentConnector3 adj controls elbow position', () => {
  it('adj1=50000 → elbow at horizontal center (default)', () => {
    const pts = connectorPoints('bentConnector3', 100, 60, false, false, { adj1: 50000 })
    // Expected: [0,0, 50,0, 50,60, 100,60]
    expect(pts).toHaveLength(8)
    expect(pts[2]).toBeCloseTo(50, 3) // second elbow x
    expect(pts[4]).toBeCloseTo(50, 3) // third elbow x
  })

  it('adj1=75000 → elbow at 75% of width', () => {
    const pts = connectorPoints('bentConnector3', 100, 60, false, false, { adj1: 75000 })
    expect(pts[2]).toBeCloseTo(75, 3)
    expect(pts[4]).toBeCloseTo(75, 3)
  })

  it('flipV mirrors y coordinates', () => {
    const pts = connectorPoints('bentConnector3', 100, 60, false, true, { adj1: 50000 })
    // flipV: y = h - y, so [0,60, 50,60, 50,0, 100,0]
    expect(pts[1]).toBeCloseTo(60, 3) // start y
    expect(pts[7]).toBeCloseTo(0, 3) // end y
  })

  it('flipH mirrors x coordinates', () => {
    const pts = connectorPoints('bentConnector3', 100, 60, true, false, { adj1: 50000 })
    expect(pts[0]).toBeCloseTo(100, 3) // start x = w - 0
    expect(pts[6]).toBeCloseTo(0, 3) // end x = w - w
  })
})

describe('connectorPoints: bentConnector2 (single elbow)', () => {
  it('3 bend points', () => {
    const pts = connectorPoints('bentConnector2', 100, 60, false, false)
    expect(pts).toHaveLength(6) // 3 * 2
    // [0,0, 100,0, 100,60]
    expect(pts[2]).toBeCloseTo(100, 3)
    expect(pts[3]).toBeCloseTo(0, 3)
    expect(pts[4]).toBeCloseTo(100, 3)
    expect(pts[5]).toBeCloseTo(60, 3)
  })
})

describe('connectorPoints: line/straightConnector', () => {
  it('two endpoints', () => {
    const pts = connectorPoints('line', 100, 60, false, false)
    expect(pts).toHaveLength(4)
    expect(pts).toEqual([0, 0, 100, 60])
  })

  it('correct diagonal after flip', () => {
    const pts = connectorPoints('straightConnector1', 100, 60, true, true)
    expect(pts).toEqual([100, 60, 0, 0])
  })
})

// ── curved connector bezier ───────────────────────────────────────────────

describe('connectorBezier', () => {
  it('2 bend points return empty (no curve)', () => {
    const pts = [0, 0, 100, 60]
    expect(connectorBezier(pts)).toEqual([])
  })

  it('rounds each elbow from the middle of one leg to the middle of the next', () => {
    // the path ECMA-376 gives curvedConnector2, 3, 4 and 5 in a box of 100 by 60
    const curve = (preset: string, adjust = {}) =>
      connectorPath(preset, connectorPoints(preset, 100, 60, false, false, adjust))
    expect(curve('curvedConnector2')).toBe('M 0 0 C 50 0 100 30 100 60')
    expect(curve('curvedConnector3', { adj1: 40000 })).toBe(
      'M 0 0 C 20 0 40 15 40 30 C 40 45 70 60 100 60',
    )
    expect(curve('curvedConnector4', { adj1: 40000, adj2: 80000 })).toBe(
      'M 0 0 C 20 0 40 12 40 24 C 40 36 55 48 70 48 C 85 48 100 54 100 60',
    )
    expect(curve('curvedConnector5', { adj1: 20000, adj2: 80000, adj3: 60000 })).toBe(
      'M 0 0 C 10 0 20 12 20 24 C 20 36 30 48 40 48 C 50 48 60 51 60 54 C 60 57 80 60 100 60',
    )
  })
})

describe('an elbow far outside a narrow box', () => {
  it('stays where its adjust value puts it', () => {
    expect(connectorPoints('bentConnector3', 2, 60, false, false, { adj1: 11618181 })).toEqual([
      0, 0, 232.36362, 0, 232.36362, 60, 2, 60,
    ])
    expect(connectorPoints('bentConnector3', 100, 60, false, false, { adj1: NaN })[2]).toBe(50)
  })
})

// ── build-slide connectors ────────────────────────────────────────────────

describe('buildRenderSlide connector', () => {
  it('draws a curved connector as curves, without heads when it has none', async () => {
    const { deck } = await openPptx(enginePptx('01_standard_business.pptx'))
    const slide = deck.slides[0]!
    const el: any = {
      id: 'c3',
      type: 'shape',
      anchor: { spIndex: -1, originalXml: '', range: [0, 0] },
      transform: {
        offset: { x: 0, y: 0, cx: 914400, cy: 457200 },
        rot: 0,
        flipH: false,
        flipV: false,
      },
      presetGeometry: 'curvedConnector3',
      adjust: { adj1: 50000 },
      fill: { type: 'none' },
      stroke: { fill: { type: 'solid', color: '#000000' }, width: 12700 },
    }
    const rs = buildRenderSlide({ ...slide, elements: [el], decorations: [] }, deck.size, {
      fitWidthPx: 1280,
    })
    const n = rs.nodes[0] as any
    expect(n.line).toBeTruthy()
    expect(n.drawnLine.path).toMatch(/^M [\d. ]+C [\d. ]+C [\d. ]+$/)
    expect(n.drawnLine).not.toHaveProperty('heads')
  })
})

describe('the drawn line of a shape', () => {
  const RED = { type: 'solid', color: '#FF0000' } as const
  const build = (el: object): any => {
    const transform = {
      offset: { x: 0, y: 0, cx: 914400, cy: 914400 },
      rot: 0,
      flipH: false,
      flipV: false,
    }
    const anchor = { spIndex: -1, originalXml: '', range: [0, 0] }
    const slide = {
      elements: [{ id: 'a', type: 'shape', anchor, transform, fill: { type: 'none' }, ...el }],
      decorations: [],
    }
    return buildRenderSlide(slide as any, { cx: 9144000, cy: 6858000 }, { fitWidthPx: 960 })
      .nodes[0]
  }
  const stroke = { fill: RED, width: 12700, tailEnd: { type: 'triangle' } }

  it('is that of a connector, with or without heads', () => {
    const line = build({ presetGeometry: 'bentConnector3', stroke })
    // a head of a 1 pt line is that of a 2 pt one, 6 pt long: the line stops 5 pt from the end
    expect(line.drawnLine.path).toBe('M 0 0 L 48 0 L 48 96 L 89.33 96')
    expect(line.drawnLine.heads).toBe('M 88 92 L 96 96 L 88 100 Z')
    expect(line).toMatchObject({ looseEnds: true, stroke: { tailEnd: { type: 'triangle' } } })
    const plain = build({
      presetGeometry: 'line',
      stroke: { ...stroke, tailEnd: { type: 'none' } },
    })
    expect(plain.drawnLine).toEqual({ path: 'M 0 0 L 96 96' })
    expect(plain.stroke).not.toHaveProperty('tailEnd')
  })

  it('has heads on an arc, a bracket and an open freeform', () => {
    const open = { path: 'M 0 0 L 1 1' }
    for (const el of [
      { presetGeometry: 'arc' },
      { presetGeometry: 'leftBracket' },
      { customGeometry: open },
    ])
      expect(build({ ...el, stroke }).drawnLine).toMatchObject({
        path: expect.stringMatching(/^M/),
        heads: expect.stringMatching(/^M/),
      })
    // what is filled keeps its whole outline
    expect(build({ customGeometry: open, stroke }).pathData).toBe('M 0 0 L 96 96')
  })

  it('is not there for a closed outline, or with nothing to draw it in', () => {
    for (const el of [
      { presetGeometry: 'rect' },
      { presetGeometry: 'star5' },
      { customGeometry: { path: 'M 0 0 L 1 1 L 0 1 Z' } },
    ])
      expect(build({ ...el, stroke })).not.toHaveProperty('drawnLine')
    expect(
      build({ presetGeometry: 'arc', stroke: { ...stroke, tailEnd: undefined } }),
    ).not.toHaveProperty('drawnLine')
    expect(build({ presetGeometry: 'line' })).not.toHaveProperty('drawnLine')
  })
})
