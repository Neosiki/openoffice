import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import * as opentype from 'opentype.js'
import { describe, expect, it } from 'vitest'
import type { TextBody, TextRun } from '@genoffice/pptx-engine'
import {
  layoutText,
  makeViewport,
  OpentypeMetrics,
  type FontMetricsProvider,
  type OpentypeFontLike,
} from '../src/index'

/**
 * Widths measured in PowerPoint for Windows (Microsoft 365, 16.0). Every number here is what
 * TextRange.BoundWidth gave, without the paragraph mark it counts as one more space.
 */
const file = readFileSync(resolve(__dirname, '../../ui/template-fonts/Pretendard-Regular.otf'))
const pretendard = opentype.parse(
  file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer,
) as unknown as OpentypeFontLike
const real = new OpentypeMetrics(() => pretendard)

/** Arial's own numbers for the few characters the cases use */
const ARIAL_ADVANCE: Record<string, number> = { A: 1366, V: 1366, T: 1251, o: 1139, ' ': 569 }
const ARIAL_KERN: Record<string, number> = { AV: -152, VA: -152, To: -227, ' A': -113 }
const arialLike = (kerned: boolean): FontMetricsProvider =>
  new OpentypeMetrics(() => ({
    unitsPerEm: 2048,
    ascender: 1854,
    descender: -434,
    // the font's GPOS pairs, which PowerPoint does not read
    getAdvanceWidth: (text, size, options) => {
      const cs = [...text]
      const units = cs.reduce((n, c) => n + ARIAL_ADVANCE[c]!, 0)
      const pairs = cs.reduce((n, c, i) => n + (i ? (ARIAL_KERN[cs[i - 1]! + c] ?? 0) : 0), 0)
      return ((units + (options?.kerning === false ? 0 : pairs)) / 2048) * size
    },
    charToGlyphIndex: (c) => c.charCodeAt(0),
    kernValue: kerned ? (l, r) => ARIAL_KERN[l + r] ?? 0 : () => null,
  }))

// 1pt = 1px * k: any scale gives the same points
const vp = makeViewport({ cx: 12192000, cy: 6858000 }, 1920)
const k = 1920 / 960

function lines(
  run: Partial<TextRun> & { text: string },
  opts: { widthPt?: number; metrics?: FontMetricsProvider; body?: Partial<TextBody> } = {},
) {
  const layout = layoutText({
    body: {
      anchor: 'top',
      insets: { l: 0, t: 0, r: 0, b: 0 },
      autofit: 'none',
      wrap: opts.widthPt != null,
      paragraphs: [{ runs: [{ fontFamily: 'Pretendard', ...run }], pPrExplicit: {} }],
      ...opts.body,
    } as TextBody,
    boxWidthPx: (opts.widthPt ?? 900) * k,
    boxHeightPx: 2000,
    metrics: opts.metrics ?? real,
    vp,
  })
  return layout.lines.map((l) => {
    const right = Math.max(...l.runs.map((r) => r.x + r.widthPx))
    return { text: l.runs.map((r) => r.text).join(''), w: right / k }
  })
}
const width = (...args: Parameters<typeof lines>): number => lines(...args)[0]!.w

const SAMPLE = '가나다라마바사 Learning 2026'

describe('text widths as PowerPoint sets them', () => {
  it('rounds every character to an eighth of a point', () => {
    // one syllable is 12.0996pt in the font
    expect(width({ text: '학습자료집', fontSize: 14 })).toBeCloseTo(60.625, 3)
    expect(width({ text: SAMPLE, fontSize: 18, kern: 0 })).toBeCloseTo(230.25, 3)
    expect(width({ text: SAMPLE, fontSize: 10.5, kern: 0 })).toBeCloseTo(134.875, 3)
    expect(width({ text: SAMPLE, fontSize: 22.4, kern: 0 })).toBeCloseTo(287.375, 3)
  })

  it('adds the pairs of the kern table as they are, from 12pt on unless the run says otherwise', () => {
    const at = (text: string, fontSize: number, kern?: number) =>
      width({ text, fontSize, ...(kern != null ? { kern } : {}) }, { metrics: arialLike(true) })
    expect(at('AV', 18)).toBeCloseTo(22.664, 3)
    expect(at('To', 18)).toBeCloseTo(19.005, 3)
    expect(at('A V', 18)).toBeCloseTo(29, 3)
    expect(at('AV', 18, 0)).toBeCloseTo(24, 3)
    expect(at('AV', 18, 18)).toBeCloseTo(22.664, 3)
    expect(at('AV', 10.5, 12)).toBeCloseTo(14, 3)
  })

  it('does not kern a font that keeps its pairs outside the kern table', () => {
    // Pretendard's GPOS would set these 1.4 and 1.2pt narrower
    expect(width({ text: 'To', fontSize: 18 })).toBeCloseTo(21.25, 3)
    expect(width({ text: 'AV', fontSize: 18 })).toBeCloseTo(23.25, 3)
    expect(width({ text: 'AV', fontSize: 18 }, { metrics: arialLike(false) })).toBeCloseTo(24, 3)
  })

  it('tells the renderer to draw such a run without kerning', () => {
    const run = (text: string, metrics: FontMetricsProvider) =>
      layoutText({
        body: {
          anchor: 'top',
          autofit: 'none',
          wrap: true,
          paragraphs: [{ runs: [{ text, fontSize: 18 }], pPrExplicit: {} }],
        } as unknown as TextBody,
        boxWidthPx: 900,
        boxHeightPx: 200,
        metrics,
        vp,
      }).lines[0]!.runs[0]!
    expect(run('AVAV', arialLike(false)).kerningOff).toBe(true)
    expect(run('AVAV', arialLike(true)).kerningOff).toBeUndefined()
    // nothing to kern in Hangul: such runs keep the plain path
    expect(run('학습', real).kerningOff).toBeUndefined()
  })

  it('adds letter spacing unrounded after every character, whatever the text is shrunk to', () => {
    const n = [...SAMPLE].length
    expect(width({ text: SAMPLE, fontSize: 18, kern: 0, letterSpacing: -0.13 })).toBeCloseTo(
      230.25 - 0.13 * n,
      3,
    )
    // 20pt at 92.5% is set at 19pt; the spacing stays -0.5pt
    const shrunk = { autofit: 'shrink' as const, fontScale: 0.925 }
    const base = width({ text: SAMPLE, fontSize: 20, kern: 0 }, { body: shrunk })
    expect(base).toBeCloseTo(243.125, 3)
    expect(
      width({ text: SAMPLE, fontSize: 20, kern: 0, letterSpacing: -0.5 }, { body: shrunk }),
    ).toBeCloseTo(243.125 - 0.5 * n, 3)
  })

  it('keeps a line whole when the room, cut to whole steps, holds it', () => {
    const EMU = 1 / 12700
    const hangul = (widthPt: number) =>
      lines({ text: '학습자가 스스로', fontSize: 16, eaLang: 'ko' }, { widthPt }).length
    // 101.125pt of text
    expect(hangul(101.125)).toBe(1)
    expect(hangul(101.125 - 100 * EMU)).toBe(2)
    const kerned = (widthPt: number) =>
      lines({ text: 'To AV', fontSize: 18 }, { widthPt, metrics: arialLike(true) }).length
    // 45.676pt of text, 365.41 steps: it takes 366
    expect(kerned(45.676 + 900 * EMU)).toBe(2)
    expect(kerned(45.676 + 1000 * EMU)).toBe(1)
  })
})
