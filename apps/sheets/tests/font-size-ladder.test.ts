import { describe, expect, it } from 'vitest'

import { FONT_SIZE_LADDER, stepFontSize } from '../src/renderer/font-size-ladder'

describe('font size stepping', () => {
  it.each([96, 96.5, 409])('does not shrink %s pt when growing beyond the ladder', (size) => {
    expect(stepFontSize(size, 1)).toBe(size)
  })

  it.each([1, 6, 7.5])('does not grow %s pt when shrinking below the ladder', (size) => {
    expect(stepFontSize(size, -1)).toBe(size)
  })

  it('can step back into the ladder from either side', () => {
    expect(stepFontSize(96, -1)).toBe(72)
    expect(stepFontSize(6, 1)).toBe(8)
  })

  it('uses the nearest step in the requested direction for fractional sizes', () => {
    expect(stepFontSize(10.5, 1)).toBe(11)
    expect(stepFontSize(10.5, -1)).toBe(10)
  })

  it('walks the existing ladder and stops at its endpoints', () => {
    for (const [index, size] of FONT_SIZE_LADDER.entries()) {
      expect(stepFontSize(size, 1)).toBe(FONT_SIZE_LADDER[index + 1] ?? size)
      expect(stepFontSize(size, -1)).toBe(FONT_SIZE_LADDER[index - 1] ?? size)
    }
  })
})
