import { describe, expect, it } from 'vitest'
import type { Paragraph, TextBody, TextRun } from '@genoffice/pptx-engine'
import { makeViewport } from '../src/coords'
import type { FontMetricsProvider } from '../src/metrics'
import type { GlyphRun } from '../src/render-tree'
import { layoutText } from '../src/text-layout'

// Every letter half an em wide, 0.9 and 0.3 em above and below its baseline: 1.2 em in all
const metrics: FontMetricsProvider = {
  measure: (text, { fontSizePx }) => (text.length * fontSizePx) / 2,
  metrics: ({ fontSizePx: em }) => ({ ascent: 0.9 * em, descent: 0.3 * em, lineHeight: 1.2 * em }),
}
const vp = makeViewport({ cx: 9525 * 1000, cy: 9525 * 1000 }, 1000)

const gradient = {
  stops: [
    { pos: 0, color: '#FF0000' },
    { pos: 1, color: '#0000FF' },
  ],
  angle: 0,
}
/** 40 px text; `filled`: with the gradient */
const run = (text: string, filled = true, more: Partial<TextRun> = {}): TextRun => ({
  text,
  fontSize: 30,
  color: '#111111',
  eaLang: 'ko',
  ...(filled ? { gradient } : {}),
  ...more,
})
const lay = (paragraphs: Paragraph[], more: Partial<TextBody> = {}) =>
  layoutText({
    body: { anchor: 'top', insets: { l: 0, t: 0, r: 0, b: 0 }, wrap: true, paragraphs, ...more },
    boxWidthPx: 400,
    boxHeightPx: 400,
    metrics,
    vp,
  }).lines
/** Where the box of a run's gradient is in the text box: left, top, right, bottom */
const boxOf = ({ x, baselineY, gradient: g }: GlyphRun) =>
  g?.box && [x + g.box.x, baselineY + g.box.y, x + g.box.x + g.box.w, baselineY + g.box.y + g.box.h]

describe('a gradient fill of text runs over the line it is on (PowerPoint for Windows)', () => {
  it('whatever else is on that line', () => {
    const [line] = lay([{ runs: [run('ab'), run('cde', false), run('f g')] }])
    const filled = line!.runs.filter((r) => r.gradient)
    expect(filled.length).toBeGreaterThan(1)
    for (const r of filled) expect(boxOf(r)).toEqual([0, 0, 160, 48])
    expect(line!.runs.find((r) => r.text.startsWith('cde'))!.gradient).toBeUndefined()
  })

  it('and starts again on the next one', () => {
    const lines = lay([{ runs: [run('ab'), run('\n'), run('abcd')] }, { runs: [run('a')] }])
    expect(lines.map((line) => boxOf(line.runs[0]!)?.map(Math.round))).toEqual([
      [0, 0, 40, 48],
      [0, 48, 80, 96],
      [0, 96, 20, 144],
    ])
  })

  it('is as high as single spacing whatever the spacing, for the largest text', () => {
    const [line] = lay([{ runs: [run('ab'), run('cd', true, { fontSize: 15 })], lineHeight: 150 }])
    const boxes = line!.runs.map((r) => boxOf(r)!)
    const baseline = line!.runs[0]!.baselineY
    for (const [left, top, right, bottom] of boxes) {
      expect([left, right]).toEqual([0, 60])
      expect(top).toBeCloseTo(baseline - 36, 6)
      expect(bottom).toBeCloseTo(baseline + 12, 6)
    }
  })

  it('takes a bullet in, which has the fill of the text', () => {
    const para = (color?: string): Paragraph => ({
      runs: [run('ab')],
      marL: 60 * 9525,
      indent: -60 * 9525,
      bullet: { type: 'char', char: '•', ...(color ? { color } : {}) },
    })
    const [bullet, text] = lay([para()])[0]!.runs
    expect(bullet!.isBullet).toBe(true)
    expect(boxOf(bullet!)).toEqual([0, 0, 100, 48])
    expect(boxOf(text!)).toEqual([0, 0, 100, 48])
    expect(lay([para('#00FF00')])[0]!.runs[0]!.gradient).toBeUndefined()
  })

  it('turns with vertical text, letters that stand upright included', () => {
    // the first column lies at the right edge: 48 px wide, its text from the top down
    const [latin] = lay([{ runs: [run('abcd')] }], { vert: 'vert' })
    expect(latin!.runs[0]!.rotate90).toBe(true)
    expect(latin!.runs[0]!.gradient).toMatchObject({ angleDeg: 0, box: { x: 0, w: 80, h: 48 } })

    const [column] = lay([{ runs: [run('가나')] }], { vert: 'eaVert' })
    for (const letter of column!.runs) {
      expect(letter.rotate90).toBeUndefined()
      expect(letter.gradient!.angleDeg).toBe(90)
      const [left, top, right, bottom] = boxOf(letter)!
      expect([left, right].map(Math.round)).toEqual([352, 400])
      expect(top).toBeCloseTo(0, 6)
      expect(bottom).toBeCloseTo(40, 6)
    }
  })
})
