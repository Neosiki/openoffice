import { describe, it, expect } from 'vitest'
import { presetTextRect } from '../src/preset-shape'
import { PRESET_SHAPES } from '../src/preset-shapes'

const near = (rect: object | undefined, want: Record<string, number>) => {
  expect(rect).toBeDefined()
  for (const [side, v] of Object.entries(want))
    expect((rect as Record<string, number>)[side], side).toBeCloseTo(v, 2)
}

describe('presetTextRect', () => {
  // Read off PowerPoint for Windows with the insets at zero, in points
  it('keeps text off the slope of a right triangle', () => {
    near(presetTextRect('rtTriangle', 150, 100), { l: 12.5, t: 58.33, r: 62.5, b: 8.33 })
  })

  it('gives a plain box, and a preset it does not know, all of its room', () => {
    for (const preset of ['rect', 'mathPlus9', undefined])
      expect(presetTextRect(preset, 150, 100)).toBeUndefined()
  })

  it('follows the adjustments of the shape', () => {
    // a rounded corner takes the text in by 1 - cos 45° of its radius
    near(presetTextRect('roundRect', 200, 100), { l: 4.88, t: 4.88, r: 4.88, b: 4.88 })
    near(presetTextRect('roundRect', 200, 100, { adj: 50000 }), { l: 14.64, b: 14.64 })
    // past its limit an adjustment counts as the limit
    near(presetTextRect('roundRect', 200, 100, { adj: 90000 }), { l: 14.64, b: 14.64 })
  })

  it('leaves room for text in every preset it lists, at any size', () => {
    for (const [names] of PRESET_SHAPES)
      for (const name of names.split(' '))
        for (const [w, h] of [
          [200, 100],
          [40, 300],
        ] as const) {
          const rect = presetTextRect(name, w, h)
          if (!rect) continue
          expect(w - rect.l - rect.r, `${name} ${w}x${h}`).toBeGreaterThan(0)
          expect(h - rect.t - rect.b, `${name} ${w}x${h}`).toBeGreaterThan(0)
        }
  })

  it('has nothing to give for a box without a size', () => {
    expect(presetTextRect('ellipse', 0, 100)).toBeUndefined()
  })
})
