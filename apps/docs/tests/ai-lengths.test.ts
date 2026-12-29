import { describe, expect, it } from 'vitest'
import { MAX_LENGTH_EMU, parseEmu, parsePoints, parseTwips } from '../src/renderer/ai/lengths'

describe('AI length parsers', () => {
  it('parse normal lengths unchanged', () => {
    expect(parseEmu('1in')).toBe(914400)
    expect(parseEmu('12pt')).toBe(12 * 12700)
    expect(parseTwips('1in')).toBe(1440)
    expect(parsePoints('72pt')).toBe(72)
  })

  it('reject astronomic lengths that would break layout', () => {
    expect(parseEmu('999999in')).toBeUndefined()
    expect(parseEmu('99999999in')).toBeUndefined()
    expect(parseTwips('100000in')).toBeUndefined()
    expect(parseEmu(1e18)).toBeUndefined()
    expect(parseEmu(NaN)).toBeUndefined()
    expect(MAX_LENGTH_EMU).toBe(32_000_000)
  })
})

describe('other ways to write a length', () => {
  it.each(['1 inch', '1inches', '1"', '1.in', '+1in', '2.54cm'])('reads %s', (text) => {
    expect(parseTwips(text)).toBe(1440)
  })

  it('reads a fraction without its zero', () => {
    expect(parsePoints('.5in')).toBe(36)
    expect(parsePoints('-.5in')).toBe(-36)
  })

  it('still refuses what is no length', () => {
    for (const text of ['.in', '1 foot', 'in', '1in1']) expect(parseEmu(text)).toBeUndefined()
  })
})
