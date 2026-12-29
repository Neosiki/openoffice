/** What is filled of a shape, and in which colours. The numbers are pixels PowerPoint for Windows drew. */
import { describe, expect, it } from 'vitest'
import { fillLayers, outlineStroke } from '../src/fill'
import type { RenderFill, ShapeRenderNode } from '../src/render-tree'

const solid = (color: string): RenderFill => ({ kind: 'solid', color })
const shape = (fill: RenderFill, over: Partial<ShapeRenderNode> = {}) =>
  ({
    fill,
    fillPathData: 'whole',
    fills: [
      { path: 'plain' },
      { path: 'top', tint: 'lightenLess' },
      { path: 'right', tint: 'darkenLess' },
      { path: 'left', tint: 'lighten' },
      { path: 'under', tint: 'darken' },
    ],
    ...over,
  }) as ShapeRenderNode
const colors = (node: ShapeRenderNode) =>
  fillLayers(node).map((l) => (l.fill.kind === 'solid' ? l.fill.color : l.fill.kind))

describe('fillLayers', () => {
  it('shades the parts as PowerPoint does, over the whole outline', () => {
    const grey = shape(solid('#808080'))
    expect(colors(grey)).toEqual(['#808080', '#808080', '#999999', '#676767', '#b3b3b3', '#4d4d4d'])
    expect(fillLayers(grey).map((l) => l.path)[0]).toBe('whole')
    expect(fillLayers(grey).map((l) => l.shadow)).toEqual([true, false, false, false, false, false])
    expect(colors(shape(solid('#FF0000'))).slice(2)).toEqual([
      '#ff3232',
      '#cd0000',
      '#ff6666',
      '#990000',
    ])
  })

  it('fills only the parts of a see-through shape: two that overlap are both seen', () => {
    const half = shape(solid('#4472C480'))
    expect(fillLayers(half).map((l) => l.path)).toEqual(['plain', 'top', 'right', 'left', 'under'])
    expect(colors(half).at(-1)).toBe('#29447680')
    expect(colors(shape(solid('rgba(128, 128, 128, 0.5)'))).at(-1)).toBe('rgba(77, 77, 77, 0.5)')
  })

  it('mixes the shade into the stops of a gradient, and lays it over a picture', () => {
    const stops = [
      { pos: 0, color: '#FF0000' },
      { pos: 1, color: '#0000FF' },
    ]
    const last = fillLayers(shape({ kind: 'gradient', stops, angleDeg: 0 })).at(-1)!.fill
    expect(last).toMatchObject({ stops: [{ color: '#990000' }, { color: '#000099' }] })
    const picture = fillLayers(shape({ kind: 'image', mode: 'stretch' }))
    expect(picture.slice(-2).map((l) => l.fill)).toEqual([
      { kind: 'image', mode: 'stretch' },
      solid('rgba(0, 0, 0, 0.4)'),
    ])
  })

  it('is the outline alone for a shape of one path, and nothing without a fill', () => {
    const plain = shape(solid('#808080'), { fills: undefined })
    expect(fillLayers(plain)).toEqual([{ path: 'whole', fill: plain.fill, shadow: true }])
    expect(fillLayers(shape({ kind: 'none' }))).toEqual([])
  })
})

describe('outlineStroke', () => {
  const joined = (presetGeometry: string, join?: 'round' | 'bevel') =>
    outlineStroke({
      presetGeometry,
      stroke: { color: '#000000', widthPx: 4, widthPt: 3, ...(join ? { join } : {}) },
    } as ShapeRenderNode)?.join

  it('keeps the corners of some presets sharp, whether round is written or not', () => {
    for (const preset of ['star5', 'rightArrow', 'chevron', 'plus', 'cube', 'moon']) {
      expect(joined(preset), preset).toBe('miter')
      expect(joined(preset, 'round'), preset).toBe('miter')
      expect(joined(preset, 'bevel'), preset).toBe('bevel')
    }
    for (const preset of ['rect', 'triangle', 'leftArrow', 'star6', 'quadArrow'])
      expect(joined(preset), preset).toBeUndefined()
  })
})
