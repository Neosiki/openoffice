import { describe, expect, it } from 'vitest'
import type { TextRun } from '@genoffice/pptx-engine'
import { panoseSans, standInFaces } from '../src/stand-in'
import { HeuristicMetrics, type RunStyle } from '../src/metrics'
import { layoutText } from '../src/text-layout'
import { makeViewport } from '../src/coords'

const first = (chars: string, sans = true) =>
  [...new Set([...chars].map((c) => standInFaces(c, sans)[0]))].join()

describe('standInFaces', () => {
  it('names the font PowerPoint takes a character from', () => {
    expect(first('∙⋅∘•−≈∴∈⇒⇔₂℃⅓½×÷£©αЖ①')).toBe('Cambria Math')
    expect(first('✓✔✗☆♥➀➊⌫⏱')).toBe('Segoe UI Symbol')
    expect(first('😀⚡⭐✅❌⏰')).toBe('Segoe UI Emoji')
    expect(first('가힣漢かカ、「Ａ１～￦㈜㉠※Ⅰ')).toBe('Malgun Gothic')
    expect(first('Ⅻⅱ')).toBe('MS Gothic')
    expect(first('←↑→↓■□▪►●○')).toBe('Arial')
  })

  it('goes by the kind of the font for text', () => {
    expect(first('가漢か、１㈜※', false)).toBe('Batang')
    expect(first('℃…‥', false)).toBe('Times New Roman')
    expect(first('∙⇒₂é', false)).toBe('Cambria Math')
    expect(first('✓☆', false)).toBe('Segoe UI Symbol')
  })

  it('takes a character asked for as a picture from the emoji font', () => {
    expect(standInFaces('☀', true)[0]).toBe('Segoe UI Symbol')
    expect(standInFaces('☀\ufe0f', true)[0]).toBe('Segoe UI Emoji')
    expect(standInFaces('👨‍👩‍👧', true)[0]).toBe('Segoe UI Emoji')
    expect(standInFaces('🇰🇷', true)[0]).toBe('Segoe UI Emoji')
  })

  it('does not look for the codes of a symbol font in another one', () => {
    expect(standInFaces('\uf0a7', true)).toEqual([])
  })

  it('reads a sans serif off the PANOSE', () => {
    expect(panoseSans([2, 11, 5, 3])).toBe(true) // 맑은 고딕
    expect(panoseSans([2, 15, 5, 2])).toBe(true) // Calibri
    expect(panoseSans([2, 3, 6, 0])).toBe(false) // 바탕, HY견고딕
    expect(panoseSans([2, 0, 6, 3])).toBe(false)
    expect(panoseSans([0, 0, 0, 0])).toBe(false)
    expect(panoseSans(undefined)).toBe(false)
  })
})

describe('characters the font of a run lacks', () => {
  const asked: string[] = []
  /** Faces have what is not a symbol; Cambria Math has the symbols, a third of an em wide */
  const metrics = Object.assign(new HeuristicMetrics(), {
    standIn: (char: string, style: RunStyle) => {
      asked.push(char)
      return char === '∙' || char === '∴'
        ? style.latinOnly
          ? 'Cambria Math'
          : 'Batang'
        : undefined
    },
    measure: (text: string, style: RunStyle) =>
      [...text].length * style.fontSizePx * (style.standIn ? 1 / 3 : 1 / 2),
    metrics: (style: RunStyle) => {
      const s = style.fontSizePx
      const tall = style.fontFamily === 'Cambria Math'
      return { ascent: tall ? 3 * s : s, descent: tall ? 2 * s : 0.2 * s, lineHeight: 1.2 * s }
    },
  })
  const lay = (runs: TextRun[]) =>
    layoutText({
      body: { paragraphs: [{ runs }], insets: { l: 0, t: 0, r: 0, b: 0 } },
      boxWidthPx: 900,
      boxHeightPx: 90,
      metrics,
      vp: makeViewport({ cx: 12192000, cy: 6858000 }, 1280),
    }).lines[0]!

  it('are drawn in another one, on the line of the run', () => {
    const plain = lay([{ text: '가나 다라', fontFamily: '나눔스퀘어', fontSize: 24 }])
    const line = lay([{ text: '가∙나∴∴다', fontFamily: '나눔스퀘어', fontSize: 24 }])
    expect(line.runs.map((r) => [r.text, r.fontFamily, r.standIn])).toEqual([
      ['가', '나눔스퀘어', undefined],
      ['∙', '나눔스퀘어', 'Batang'],
      ['나', '나눔스퀘어', undefined],
      ['∴∴', '나눔스퀘어', 'Batang'],
      ['다', '나눔스퀘어', undefined],
    ])
    const px = line.runs[0]!.fontSizePx
    expect(line.runs[1]!.widthPx).toBeCloseTo(px / 3, 1)
    // one after another, and no line of its own height
    line.runs.reduce((x, r) => (expect(r.x).toBeCloseTo(x, 6), x + r.widthPx), 0)
    expect(line.height).toBeCloseTo(plain.height, 6)
    expect(line.runs[0]!.baselineY).toBeCloseTo(plain.runs[0]!.baselineY, 6)
  })

  it('are looked for by the font of their slot, and not among plain Latin letters', () => {
    asked.length = 0
    const line = lay([
      { text: '값 x∙y', fontFamily: '맑은 고딕', latinFamily: 'Consolas', fontSize: 24 },
    ])
    expect(asked.join('')).toBe('값∙')
    // a digit in a box is no plain digit
    lay([{ text: '1\ufe0f\u20e3', fontFamily: 'Consolas', fontSize: 24 }])
    expect(asked.at(-1)).toBe('1\ufe0f\u20e3')
    expect(line.runs.find((r) => r.text === '∙')).toMatchObject({
      fontFamily: 'Consolas',
      standIn: 'Cambria Math',
    })
  })
})
