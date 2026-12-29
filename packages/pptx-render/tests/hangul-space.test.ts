import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import type { TextBody, TextRun } from '@genoffice/pptx-engine'
import * as opentype from 'opentype.js'
import { hangulSpace } from '../src/hangul-space'
import {
  OpentypeMetrics,
  type FontMetricsProvider,
  type OpentypeFontLike,
  type RunStyle,
} from '../src/metrics'
import { layoutText } from '../src/text-layout'
import { makeViewport } from '../src/coords'

const vp = makeViewport({ cx: 9525 * 1000, cy: 9525 * 1000 }, 1000)

function templateFont(name: string): { file: DataView; font: OpentypeFontLike } {
  const path = resolve(dirname(fileURLToPath(import.meta.url)), '../../ui/template-fonts', name)
  const b = readFileSync(path)
  const bytes = b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer
  return { file: new DataView(bytes), font: opentype.parse(bytes) as unknown as OpentypeFontLike }
}

describe('the space a face has for Korean text', () => {
  it('is the one its Korean forms put in the place of the plain one', () => {
    const { file, font } = templateFont('NotoSerifKR-Regular.otf')
    expect(font.getAdvanceWidth(' ', 1000)).toBe(256)
    expect(hangulSpace(file, 0, font)).toBe(310)
  })

  it('is none in a face without such forms, or that cannot be read', () => {
    const { file, font } = templateFont('GowunBatang-Regular.ttf')
    expect(hangulSpace(file, 0, font)).toBeUndefined()
    expect(hangulSpace(new DataView(new ArrayBuffer(4)), 0, font)).toBeUndefined()
  })
})

describe('spaces between Hangul words', () => {
  /** Letters 0.9em wide, spaces 0.224 and between Hangul 0.28: Noto Sans KR */
  const noto: FontMetricsProvider = {
    metrics: ({ fontSizePx: s }) => ({ ascent: s, descent: s / 4, lineHeight: 1.25 * s }),
    measure: (text, { fontSizePx: s }) =>
      [...text].reduce((w, c) => w + (c === ' ' ? 0.224 : 0.9), 0) * s,
    hangulSpace: (style) => (style.fontFamily === 'Noto' ? 0.28 * style.fontSizePx : undefined),
  }
  const run = (text: string, over: Partial<TextRun> = {}): TextRun => ({
    text,
    fontSize: 100,
    fontFamily: 'Noto',
    ...over,
  })
  /** Widths of the spaces of a line, in em */
  const spaces = (runs: TextRun[], align?: 'justify'): number[] => {
    const body: TextBody = {
      insets: { l: 0, t: 0, r: 0, b: 0 },
      wrap: false,
      paragraphs: [{ runs, ...(align ? { align } : {}) }],
    }
    const { lines } = layoutText({ body, boxWidthPx: 9000, boxHeightPx: 900, metrics: noto, vp })
    const em = lines[0]!.runs[0]!.fontSizePx
    return lines.flatMap((l) => l.runs.filter((r) => r.text === ' ').map((r) => r.widthPx / em))
  }

  it('are wider than the others', () => {
    expect(spaces([run('가나 다라')])[0]).toBeCloseTo(0.28, 2)
    // measured: beside a mark, a digit, a Chinese character, a jamo or another space
    for (const text of ['가, 나', '가 1', '1 가', '가 (나', '가 漢', 'ㄱ 나', 'a b'])
      for (const w of spaces([run(text)])) expect([text, w.toFixed(3)]).toEqual([text, '0.224'])
    for (const w of spaces([run('가  나')])) expect(w).toBeCloseTo(0.224, 2)
  })

  it('stay so over runs of one size and style, and not over others', () => {
    const across = (over: Partial<TextRun>): string =>
      spaces([run('가 '), run('나', over)])[0]!.toFixed(2)
    expect(across({})).toBe('0.28')
    expect(across({ color: '#ff0000', underline: true, eaLang: 'none' })).toBe('0.28')
    for (const over of [{ bold: true }, { italic: true }, { fontSize: 99 }, { baseline: 30 }])
      expect([over, across(over)]).toEqual([over, '0.22'])
  })

  it('belong to the Latin face where that is another', () => {
    expect(spaces([run('가 나', { latinFamily: 'Arial' })])[0]).toBeCloseTo(0.224, 2)
  })

  it('come from the font with its letters', () => {
    const { file, font } = templateFont('NotoSerifKR-Regular.otf')
    const metrics = new OpentypeMetrics(() => ({
      ...font,
      charToGlyphIndex: (c) => font.charToGlyphIndex!(c),
      getAdvanceWidth: (t, s) => font.getAdvanceWidth(t, s),
      hangulSpace: hangulSpace(file, 0, font)!,
    }))
    const style: RunStyle = { fontFamily: 'N', fontSizePx: 100, bold: false, italic: false }
    expect(metrics.hangulSpace(style)).toBeCloseTo(31, 6)
    expect(new OpentypeMetrics(() => undefined).hangulSpace(style)).toBeUndefined()
  })
})
