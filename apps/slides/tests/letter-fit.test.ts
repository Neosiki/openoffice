// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import type { GlyphRun } from '@genoffice/pptx-render'

/** The page steps every letter by half an em, bold ones a fiftieth more */
beforeAll(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
    () =>
      ({
        font: '',
        fontKerning: 'auto',
        textBaseline: 'alphabetic',
        measureText(this: { font: string }, text: string) {
          const size = Number(/([\d.]+)px/.exec(this.font)![1])
          const step = 0.5 + (this.font.includes('bold') ? 0.02 : 0)
          return { width: text.length * step * size, actualBoundingBoxAscent: 0 }
        },
      }) as never,
  )
})
afterEach(() => vi.clearAllMocks())

const { displayFontFamily, glyphToDraw, letterFit } = await import('../src/renderer/konva-adapter')

const run = (over: Partial<GlyphRun>): GlyphRun =>
  ({
    text: '굵은 제목',
    x: 0,
    baselineY: 0,
    fontFamily: 'HY헤드라인M',
    fontSizePx: 20,
    color: '#000000',
    bold: true,
    italic: false,
    underline: false,
    widthPx: 50,
    ...over,
  }) as GlyphRun

describe('letters of a face made bold', () => {
  it('are spread to the width they were set in', () => {
    // Drawn 5 × 10.4px wide, set in 49px
    expect(letterFit(run({ setWidthPx: 49 }))).toBeCloseTo(-0.6, 6)
    expect(glyphToDraw(run({ setWidthPx: 49 })).letterSpacing).toBeCloseTo(-0.6, 6)
    // together with the spacing of the text and of a justified line
    expect(
      glyphToDraw(run({ setWidthPx: 49, letterSpacingPx: 1, justifyExtraPx: 0.5 })).letterSpacing,
    ).toBeCloseTo(0.9, 6)
  })

  it('leaves other text and blanks as they are', () => {
    expect(letterFit(run({}))).toBe(0)
    expect(glyphToDraw(run({})).letterSpacing).toBeUndefined()
    expect(letterFit(run({ text: '  ', setWidthPx: 8 }))).toBe(0)
  })
})

describe('characters another font has', () => {
  it('are drawn from it, right after the font of the run', () => {
    const own = displayFontFamily('나눔스퀘어')
    expect(own.startsWith("'나눔스퀘어', ")).toBe(true)
    const lent = displayFontFamily('나눔스퀘어', 'Cambria Math')
    expect(lent).toBe(own.replace("'나눔스퀘어', ", "'나눔스퀘어', 'Cambria Math', "))
    expect(glyphToDraw(run({ standIn: 'Cambria Math' })).fontFamily).toContain(
      "', 'Cambria Math', ",
    )
  })
})
