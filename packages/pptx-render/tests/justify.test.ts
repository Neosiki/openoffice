import { describe, expect, it } from 'vitest'
import { justifyLine } from '../src/justify'
import type { FontMetricsProvider, GlyphRun } from '../src/index'

/** Letters 10px wide, spaces 4px, at a font size of 20px: a space may grow by 6 before letters open */
const metrics: FontMetricsProvider = {
  metrics: () => ({ ascent: 16, descent: 4, lineHeight: 24 }),
  measure: (text) => [...text].reduce((w, ch) => w + (ch === ' ' ? 4 : 10), 0),
}
const run = (text: string, x = 0): GlyphRun => ({
  text,
  x,
  baselineY: 0,
  fontFamily: 'Sans',
  fontSizePx: 20,
  color: '#000000',
  bold: false,
  italic: false,
  underline: false,
  widthPx: metrics.measure(text, {} as never),
})
const ends = (runs: GlyphRun[]) => {
  const last = runs[runs.length - 1]!
  return last.x + last.widthPx
}
const xs = (runs: GlyphRun[]) => runs.map((r) => r.x)

describe('justifyLine', () => {
  it('opens the spaces alone while that is enough', () => {
    const out = justifyLine([run('가나 다라 마바')], 8, () => true, metrics)
    expect(out.map((r) => r.text)).toEqual(['가나 ', '다라 ', '마바'])
    expect(xs(out)).toEqual([0, 28, 56])
    expect(out.every((r) => r.justifyExtraPx === undefined)).toBe(true)
    expect(ends(out)).toBe(76)
  })

  it('then opens letters and spaces by the same amount', () => {
    // two spaces take 6 each, the other 14 go to seven gaps
    const out = justifyLine([run('가나 다라 마바')], 26, () => true, metrics)
    expect(out.map((r) => r.justifyExtraPx)).toEqual([2, 2, 2])
    expect(xs(out)).toEqual([0, 36, 72])
    expect(ends(out)).toBe(94)
  })

  it('never opens the letters of other text, whatever is left', () => {
    const out = justifyLine([run('one two')], 100, () => false, metrics)
    expect(xs(out)).toEqual([0, 134])
    const word = [run('constitutional')]
    expect(justifyLine(word, 100, () => false, metrics)).toBe(word)
  })

  it('shares a mixed line between the spaces of both and the letters of one', () => {
    const line = [run('ab ', 0), run('가나', 24)]
    // the space takes 6, the rest goes to it and to the gap inside 가나
    const out = justifyLine(line, 10, (r) => r.text === '가나', metrics)
    expect(out[0]!.justifyExtraPx).toBeUndefined()
    expect(out[1]).toMatchObject({ x: 24 + 6 + 2, justifyExtraPx: 2 })
    expect(ends(out)).toBe(54)
  })

  it('leaves what stands before the last tab', () => {
    const line = [run('가 나', 0), { ...run('\t', 24), widthPx: 30 }, run('다 라', 54)]
    const out = justifyLine(line, 6, () => true, metrics)
    expect(out.slice(0, 2)).toEqual(line.slice(0, 2))
    expect(xs(out.slice(2))).toEqual([54, 74])
  })

  it('does nothing to a line that has no room left', () => {
    const line = [run('가 나')]
    expect(justifyLine(line, 0, () => true, metrics)).toBe(line)
    expect(justifyLine(line, -3, () => true, metrics)).toBe(line)
  })
})
