import { describe, expect, it } from 'vitest'
import { safeFileNameBase } from '../src/shared/formats'

describe('safeFileNameBase', () => {
  it('never cuts a character in half at the length limit', () => {
    // the cut at 120 falls between the two halves of the emoji
    expect(safeFileNameBase(`${'a'.repeat(119)}😀 board`)).toBe('a'.repeat(119))
    expect(safeFileNameBase('보드 😀')).toBe('보드 😀')
  })
})
