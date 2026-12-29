import { describe, it, expect } from 'vitest'
import type { Slide, SlideElement } from '@genoffice/pptx-engine'
import { buildRenderSlide, isMirrored, type RenderNode, type ShapeRenderNode } from '../src/index'

const PX = 9525
const size = { cx: PX * 1000, cy: PX * 1000 }
type Flip = { flipH?: boolean; flipV?: boolean }

const at = (x: number, y: number, w: number, h: number, flip: Flip = {}) => ({
  offset: { x: PX * x, y: PX * y, cx: PX * w, cy: PX * h },
  rot: 0,
  flipH: !!flip.flipH,
  flipV: !!flip.flipV,
})
/** A right triangle of 300 x 200 whose text has no insets of its own. */
const triangle = (flip: Flip, extra: object = {}) =>
  ({
    id: 't',
    type: 'shape',
    transform: at(0, 0, 300, 200, flip),
    presetGeometry: 'rtTriangle',
    text: {
      insets: { l: 0, t: 0, r: 0, b: 0 },
      anchor: 'top',
      paragraphs: [{ runs: [{ text: 'Ab', fontSize: 1000 }] }],
    },
    ...extra,
  }) as unknown as SlideElement
const group = (flip: Flip, child: SlideElement) =>
  ({
    id: 'g',
    type: 'group',
    transform: at(100, 100, 300, 200, flip),
    childOffset: { x: 0, y: 0, cx: PX * 300, cy: PX * 200 },
    children: [child],
  }) as unknown as SlideElement

function textOf(el: SlideElement) {
  let node: RenderNode = buildRenderSlide({ elements: [el] } as unknown as Slide, size, {
    fitWidthPx: 1000,
  }).nodes[0]!
  while (node.type === 'group') node = node.children[0]!
  return (node as ShapeRenderNode).text!
}
const sides = (el: SlideElement) => {
  const { l, t, r, b } = textOf(el).insets
  return [l, t, r, b].map((v) => Math.round(v * 10) / 10)
}

const PLAIN = [25, 116.7, 125, 16.7]
const MIRRORED = [125, 116.7, 25, 16.7]

describe('the text rectangle of a shape', () => {
  it('adds what the geometry keeps free to the insets of the body', () => {
    expect(sides(triangle({}))).toEqual(PLAIN)
    const inset = triangle({})
    ;(inset as unknown as { text: { insets: object } }).text.insets = {
      l: PX * 10,
      t: 0,
      r: 0,
      b: 0,
    }
    expect(sides(inset)[0]).toBe(35)
    expect(textOf(inset).bodyInsets).toEqual({ l: 10, t: 0, r: 0, b: 0 })
  })

  // Measured in PowerPoint for Windows: a left-right flip leaves the text as it is and a
  // top-bottom one turns it half round, so either one puts the geometry's left on its right
  it('changes sides with one flip and changes back with the other', () => {
    expect(sides(triangle({ flipH: true }))).toEqual(MIRRORED)
    expect(sides(triangle({ flipV: true }))).toEqual(MIRRORED)
    expect(sides(triangle({ flipH: true, flipV: true }))).toEqual(PLAIN)
  })

  it('counts the flips of the groups around the shape too', () => {
    expect(sides(group({ flipH: true }, triangle({})))).toEqual(MIRRORED)
    expect(sides(group({ flipV: true }, triangle({ flipV: true })))).toEqual(PLAIN)
    expect(sides(group({ flipV: true }, group({ flipV: true }, triangle({}))))).toEqual(PLAIN)
    expect(isMirrored({ flipH: true }, true)).toBe(false)
  })

  it('takes the rectangle of a custom geometry from the file', () => {
    const custom = triangle(
      {},
      { customGeometry: { path: 'M 0 0 L 1 1 Z', textRect: { l: 0.1, t: 0, r: 0.5, b: 0.25 } } },
    )
    expect(sides(custom)).toEqual([30, 0, 150, 50])
  })

  it('turns with the direction of the text', () => {
    const turned = triangle({})
    ;(turned as unknown as { text: { vert: string } }).text.vert = 'vert'
    expect(sides(turned)).toEqual(PLAIN)
  })
})
