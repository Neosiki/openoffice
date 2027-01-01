// The arithmetic behind the scrolled sheet's cache; the picture itself is in sheets-paint-chromium.
import { describe, expect, it } from 'vitest'
import { cacheOrigin, cacheShift } from '../src/renderer/editors/sheets/grid/scrollCacheAlign'

const HEADER = 46
const pane = { leftOrigin: 0, topOrigin: 0, bufferEdgeX: 100, bufferEdgeY: 100 }
/** The canvas transform Univer paints a pane with that is scrolled by `scroll`. */
const scrolled = (scale: number, scroll: number) => {
  const offset = (Math.round(HEADER * scale) / scale - scroll) * scale
  return {
    getTransform: () => ({ a: scale, b: 0, c: 0, d: scale, e: offset, f: offset }),
  }
}

describe('the shift of the scrolled picture', () => {
  it.each([1.5 * 0.93, 1.5 * 1.37, 2 * 0.93, 2.125 * 0.85, 3 * 1.1])(
    'adds up to where a fresh picture is drawn, at scale %f',
    (scale) => {
      let picture = cacheOrigin(scrolled(scale, 0), pane)
      let at = picture.x
      let disagreed = 0
      for (let scroll = 0; scroll < 300; scroll += 3.37) {
        const origin = cacheOrigin(scrolled(scale, scroll), pane)
        const shift = cacheShift(picture, origin)!
        const pixels = shift.diffX * scale
        expect(pixels).toBeCloseTo(Math.round(pixels), 6)
        at += Math.round(pixels)
        picture = origin
        expect(at).toBe(origin.x)
        const rounded = (offset: number) => Math.round(offset * scale)
        if (rounded(scroll - 3.37) - rounded(scroll) !== Math.round(pixels)) disagreed += 1
      }
      // what Univer shifts by, the difference of the rounded offsets, is another number now and then
      expect(disagreed).toBeGreaterThan(0)
    },
  )

  it('is not guessed for a picture of another zoom, or for none', () => {
    const origin = cacheOrigin(scrolled(1.5, 10), pane)
    expect(cacheShift(undefined, origin)).toBeNull()
    expect(cacheShift(cacheOrigin(scrolled(1.4, 10), pane), origin)).toBeNull()
  })
})
