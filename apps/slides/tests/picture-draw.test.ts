import { describe, expect, it } from 'vitest'
import type { PictureRenderNode } from '@genoffice/pptx-render'
import { biLevelPixels, lumChannel } from '../src/renderer/konva-adapter'
import { bandsOf, outsideOf, pictureLine, reflectedSpan } from '../src/renderer/picture-draw'

const stroke = { color: '#C00000', widthPx: 8, widthPt: 6 }
const pic = (over: Partial<PictureRenderNode> = {}) =>
  ({
    id: 'r_1',
    type: 'picture',
    sourceId: '1',
    box: { x: 0, y: 0, w: 100, h: 60, rotationDeg: 0 },
    stroke,
    ...over,
  }) as PictureRenderNode

describe('the line of a picture', () => {
  it('stands outside a flat picture', () => {
    expect(pictureLine(pic())).toMatchObject({ x: -4, y: -4, w: 108, h: 68, r: 0, widthPx: 8 })
    expect(pictureLine(pic({ clip: { cornerRadiusPx: 10 } }))).toMatchObject({ x: -4, r: 14 })
  })

  it('is drawn twice as wide around another outline, where only its outer half shows', () => {
    const clip = { polygonPoints: [50, 0, 100, 60, 0, 60] }
    expect(pictureLine(pic({ clip }))).toEqual({
      kind: 'path',
      d: 'M50 0L100 60L0 60Z',
      widthPx: 16,
    })
    expect(outsideOf('M0 0Z', 100, 60, 16)).toBe('M-17 -17H117V77H-17ZM0 0Z')
  })

  it('lies on the edge of one that has a body', () => {
    expect(pictureLine(pic({ body: true }))).toMatchObject({ x: 0, w: 100, widthPx: 8 })
  })

  it('has the thick strand of a compound line on the outside', () => {
    const near = (compound?: 'thickThin' | 'tri') =>
      bandsOf({ ...stroke, compound }).map((band) => band.map((v) => Math.round(v * 100) / 100))
    expect(near('thickThin')).toEqual([
      [0.4, 1],
      [0, 0.2],
    ])
    expect(near('tri')).toHaveLength(3)
    expect(near()).toEqual([[0, 1]])
  })

  it('is part of what a reflection mirrors', () => {
    expect(reflectedSpan(pic())).toEqual({ top: -8, bottom: 68, reach: 8 })
    expect(reflectedSpan(pic({ body: true }))).toEqual({ top: -4, bottom: 64, reach: 4 })
    expect(reflectedSpan(pic({ stroke: undefined }))).toEqual({ top: 0, bottom: 60, reach: 0 })
  })
})

describe('recoloring', () => {
  // [bright, contrast, slope, value at 0]: read off a gray ramp PowerPoint drew
  it.each([
    [0.4, 0, 1, 0.4],
    [-0.4, 0, 1, -0.404],
    [0, 0.4, 1.667, -0.336],
    [0.2, 0.2, 1.251, 0.097],
    [-0.2, 0.4, 1.666, -0.602],
    [0.4, -0.4, 0.6, 0.518],
    [0.7, -0.7, 0.299, 0.803],
  ])('brightness %f with contrast %f', (bright, contrast, slope, at0) => {
    for (const v of [0, 0.1, 0.25, 0.5, 0.75, 0.9, 1]) {
      const ppt = Math.max(0, Math.min(1, v * slope + at0))
      expect(Math.abs(lumChannel(v, { bright, contrast }) - ppt)).toBeLessThan(0.01)
    }
  })

  it('takes a color to be as light as BT.709 says', () => {
    // 0.35 in BT.709, 0.39 in BT.601
    const px = Uint8ClampedArray.of(200, 60, 40, 255)
    biLevelPixels(px, 0.37)
    expect([...px]).toEqual([0, 0, 0, 255])
  })
})
