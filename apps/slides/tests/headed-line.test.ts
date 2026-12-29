/**
 * A line and its arrowheads on the canvas. They are one Konva shape: a shadow falls from both
 * together, and a colour one can see through is as strong where they overlap as anywhere else.
 */
import { describe, expect, it, vi } from 'vitest'
import type Konva from 'konva'
import type { RenderStroke } from '@genoffice/pptx-render'
import { headedLineProps, strokeToKonva } from '../src/renderer/konva-adapter'

const LINE = { path: 'M 0 0 L 92 0', heads: 'M 88 6 L 100 0 L 88 -6 Z' }
const red = (color: string): RenderStroke => ({ color, widthPx: 4, widthPt: 3 })

/** The calls a sceneFunc makes, in order */
function calls(sceneFunc: (ctx: Konva.Context, shape: Konva.Shape) => void): string[] {
  const out: string[] = []
  const ctx = new Proxy({} as Konva.Context, {
    get: (_, name) =>
      vi.fn((...a: unknown[]) => void out.push([name, ...a.filter(Number.isFinite)].join(' '))),
  })
  sceneFunc(ctx, {} as Konva.Shape)
  return out
}

describe('headedLineProps', () => {
  it('strokes a line that has no heads, and fills nothing', () => {
    const props = headedLineProps({ path: 'M 0 0 L 100 0' }, strokeToKonva(red('#FF000080')))
    expect(props).toEqual({
      data: 'M 0 0 L 100 0',
      fillEnabled: false,
      stroke: 'rgba(255,0,0,0.502)',
      strokeWidth: 4,
      lineJoin: 'round',
    })
  })

  it('strokes the line, then fills the heads, in one shape', () => {
    const props = headedLineProps(LINE, strokeToKonva(red('#FF0000')))
    if (!('sceneFunc' in props)) throw new Error('no heads')
    expect(props).toMatchObject({ stroke: '#FF0000', fill: '#FF0000' })
    expect(props).not.toHaveProperty('opacity')
    // the bounds of the shape are those of both
    expect(props.data).toBe(`${LINE.path} ${LINE.heads}`)
    expect(calls(props.sceneFunc)).toEqual([
      'beginPath',
      'moveTo 0 0',
      'lineTo 92 0',
      'strokeShape',
      'beginPath',
      'moveTo 88 6',
      'lineTo 100 0',
      'lineTo 88 -6',
      'closePath',
      'fillShape',
    ])
  })

  it('draws a see-through line solid and lets it through as a whole', () => {
    const props = headedLineProps(LINE, strokeToKonva(red('#FF000080')))
    expect(props).toMatchObject({ stroke: 'rgb(255,0,0)', fill: 'rgb(255,0,0)', opacity: 0.502 })
  })

  it('runs a gradient on into the heads', () => {
    const fading: RenderStroke = {
      ...red('#4472C400'),
      gradient: {
        angleDeg: 0,
        stops: [
          { pos: 0, color: '#4472C400' },
          { pos: 0.5, color: '#4472C4' },
          { pos: 1, color: '#4472C400' },
        ],
      },
    }
    const props = headedLineProps(LINE, strokeToKonva(fading, { w: 100, h: 0 }))
    // from edge to edge of the line: half its width further out than the box
    expect(props).toMatchObject({
      strokeLinearGradientStartPoint: { x: -2, y: 0 },
      strokeLinearGradientEndPoint: { x: 102, y: 0 },
      fillPriority: 'linear-gradient',
      fillLinearGradientStartPoint: { x: -2, y: 0 },
      fillLinearGradientEndPoint: { x: 102, y: 0 },
    })
    expect(props).not.toHaveProperty('opacity')
  })
})

describe('strokeToKonva', () => {
  it('keeps the ramp of a gradient across a line with no height', () => {
    const props = strokeToKonva(
      {
        ...red('#FF0000'),
        gradient: {
          angleDeg: 90,
          stops: [
            { pos: 0, color: '#FF0000' },
            { pos: 1, color: '#0000FF' },
          ],
        },
      },
      { w: 100, h: 0 },
    )
    expect(props.strokeLinearGradientStartPoint!.y).toBeCloseTo(-2, 5)
    expect(props.strokeLinearGradientEndPoint!.y).toBeCloseTo(2, 5)
  })

  it('rounds the corners of a line that does not say how they are', () => {
    expect(strokeToKonva(red('#FF0000')).lineJoin).toBe('round')
    expect(strokeToKonva({ ...red('#FF0000'), join: 'miter' }).lineJoin).toBe('miter')
  })
})
