import { describe, it, expect } from 'vitest'
import { HeuristicMetrics, type RunStyle } from '../src/metrics'
import { layoutText } from '../src/text-layout'
import { makeViewport } from '../src/coords'
import type { TextBody } from '@genoffice/pptx-engine'

const vp = makeViewport({ cx: 9525 * 1000, cy: 9525 * 1000 }, 1000)

// A metrics provider that reports the HG family as missing (same-script substitute in use)
class SubstitutingMetrics extends HeuristicMetrics {
  substituted(style: RunStyle): boolean {
    return /^HG/.test(style.fontFamily)
  }
}

const body = (fontFamily: string, bold?: boolean): TextBody => ({
  anchor: 'top',
  insets: { l: 0, t: 0, r: 0, b: 0 },
  autofit: 'none',
  wrap: true,
  paragraphs: [{ runs: [{ text: 'Sample', fontSize: 18, fontFamily, ...(bold ? { bold } : {}) }] }],
})
const firstRun = (fontFamily: string, bold?: boolean, metrics = new SubstitutingMetrics()) =>
  layoutText({ body: body(fontFamily, bold), boxWidthPx: 400, boxHeightPx: 100, metrics, vp })
    .lines[0]!.runs[0]!

describe('weight implied by the family name', () => {
  it('a missing ultra-bold HG family draws bold', () => {
    expect(firstRun('HGS\u5275\u82f1\u89d2\uff7a\uff9e\uff7c\uff6f\uff78UB').bold).toBe(true)
  })
  it('has no part in what PowerPoint for Windows puts in its place, which it kerns too', () => {
    const windows = Object.assign(new SubstitutingMetrics(), { replacesLikeWindows: true })
    const run = firstRun('HGS\u5275\u82f1\u89d2\uff7a\uff9e\uff7c\uff6f\uff78UB', false, windows)
    expect(run.bold).toBe(false)
    expect(run.kerningOff).toBeUndefined()
    expect(firstRun('HGS\u5275\u82f1\u89d2\uff7a\uff9e\uff7c\uff6f\uff78UB').kerningOff).toBe(true)
  })
  it('a present family is left alone even when the name says heavy', () => {
    expect(firstRun('Arial Black').bold).toBe(false)
  })
  it('a light family with b=1 renders at regular weight (PowerPoint: synthetic bold on the light face)', () => {
    expect(firstRun('Calibri Light', true).bold).toBe(false)
    expect(firstRun('Calibri', true).bold).toBe(true)
  })
})

describe('a space in a missing font that both slots of the text name', () => {
  // The substitutes of the two: Latin letters 0.5em, East Asian ones 1em; their spaces 0.2 and 0.35
  const metrics = (replacesLikeWindows: boolean) =>
    Object.assign(new SubstitutingMetrics(), {
      replacesLikeWindows,
      measure: (text: string, s: RunStyle) =>
        [...text].reduce((w, c) => w + (c !== ' ' ? 1 : s.latinOnly ? 0.2 : 0.35), 0) *
        s.fontSizePx,
    })
  const space = (replacesLikeWindows: boolean, fontScriptHint?: 'ko'): number => {
    const { lines } = layoutText({
      body: {
        ...body('HG없음'),
        paragraphs: [
          { runs: [{ text: '가 나', fontSize: 18, fontFamily: 'HG없음', fontScriptHint }] },
        ],
      },
      boxWidthPx: 400,
      boxHeightPx: 100,
      metrics: metrics(replacesLikeWindows),
      vp,
    })
    const run = lines[0]!.runs.find((r) => r.text === ' ')!
    return run.widthPx / run.fontSizePx
  }
  it('is that of its Latin letters in PowerPoint for Windows, of the others in that for Mac', () => {
    expect(space(true, 'ko')).toBeCloseTo(0.2, 1)
    expect(space(true)).toBeCloseTo(0.2, 1)
    expect(space(false, 'ko')).toBeCloseTo(0.35, 1)
  })
})
