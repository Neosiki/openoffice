/** Several objects resized or turned by a handle of one: each goes along where it stands. */
import { describe, expect, it } from 'vitest'
import { follow, type Placed } from '../src/renderer/object-frames'
import { shapeStyles } from '../src/renderer/shape-styles'
import type { ThemePaletteCell } from '@genoffice/ui'

const at = (x: number, y: number, w: number, h: number, rotation = 0): Placed => ({
  x,
  y,
  w,
  h,
  rotation,
})
const from = at(60, 40, 120, 80)
const other = at(500, 280, 200, 60)

describe('follow', () => {
  it('grows by the same proportion from the edge across', () => {
    const wider = at(90, 50, 180, 100)
    expect(follow(other, from, wider, 'bottom-right')).toEqual(at(550, 287.5, 300, 75))
    expect(follow(other, from, wider, 'top-left')).toEqual(at(450, 272.5, 300, 75))
    expect(follow(other, from, at(90, 40, 180, 80), 'middle-right')).toEqual(at(550, 280, 300, 60))
  })

  it('grows about its center when the one pulled does', () => {
    const wider = at(60, 40, 180, 80)
    expect(follow(other, from, wider, 'middle-right', { centered: true })).toEqual(
      at(500, 280, 300, 60),
    )
  })

  it('keeps its edge across where it is when it is turned', () => {
    const turned = at(500, 280, 200, 60, 90)
    const to = follow(turned, from, at(90, 40, 180, 80), 'middle-right')
    // its right is down on the slide
    expect([to.x, to.y, to.w, to.h].map(Math.round)).toEqual([500, 330, 300, 60])
  })

  it('keeps proportions that are locked at a corner', () => {
    const to = follow(other, from, at(90, 44, 180, 88), 'bottom-right', { keepRatio: true })
    expect([to.w, to.h]).toEqual([300, 90])
  })

  it('turns by the same angle about its own center', () => {
    const turned = at(500, 280, 200, 60, 10)
    expect(follow(turned, from, { ...from, rotation: 30 }, 'rotater')).toEqual({
      ...turned,
      rotation: 40,
    })
  })
})

describe('the quick styles of a shape', () => {
  const grid = Array.from({ length: 6 }, (_, r) =>
    Array.from({ length: 10 }, (_, c): ThemePaletteCell => ({
      scheme: `s${c}`,
      lumMod: r,
      hex: '#000000',
    })),
  )
  it('are in the colors of the theme alone', () => {
    const styles = shapeStyles(grid)
    expect(styles).toHaveLength(28)
    expect(styles.every((s) => s.fill.scheme && s.stroke.scheme)).toBe(true)
    expect(shapeStyles(null)).toEqual([])
  })
})
