import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as opentype from 'opentype.js'
import { describe, expect, it } from 'vitest'
import type { TextBody } from '@genoffice/pptx-engine'
import { emuToPx, makeViewport, ptToPx } from '../src/coords'
import {
  faceExtent,
  OpentypeMetrics,
  type FaceExtent,
  type FontMetrics,
  type FontMetricsProvider,
  type OpentypeFontLike,
} from '../src/metrics'
import { layoutText } from '../src/text-layout'
import { verticalReader, type VerticalForm } from '../src/vertical-forms'

const vp = makeViewport({ cx: 9525 * 1000, cy: 9525 * 1000 }, 1000)
const pt = (v: number): number => ptToPx(v, vp.scale)
const em = { fontFamily: 'F', fontSizePx: 1, bold: false, italic: false }

/** A face known by its numbers alone (per em); every character is `width` wide. */
const face = (
  extent: Partial<FaceExtent>,
  width = 1,
  form?: Partial<VerticalForm>,
): OpentypeFontLike => ({
  unitsPerEm: 1,
  ascender: extent.ascent ?? 0.8,
  descender: -(extent.descent ?? 0.2),
  extent: { ascent: 0.8, descent: 0.2, gap: 0, typoAscent: 0.8, typoDescent: 0.2, ...extent },
  getAdvanceWidth: (text, size) => [...text].length * width * size,
  charToGlyphIndex: () => 1,
  ...(form ? { vertical: () => ({ advance: 1, down: 0.8, across: 0, ...form }) } : {}),
})

const lay = (body: Partial<TextBody>, metrics: FontMetricsProvider, w = pt(400), h = pt(300)) =>
  layoutText({
    body: {
      anchor: 'top',
      autofit: 'none',
      wrap: true,
      insets: { l: 0, t: 0, r: 0, b: 0 },
      paragraphs: [],
      ...body,
    },
    boxWidthPx: w,
    boxHeightPx: h,
    metrics,
    vp,
  })

describe('an upright letter stands where PowerPoint draws it', () => {
  // [face, its extent, width, vmtx form] -> PowerPoint's [step, baseline, middle from the left
  // edge of the 1.2em column], read off the drawn ink at 60pt
  it.each<[string, Partial<FaceExtent>, number, Partial<VerticalForm> | undefined, number[]]>([
    [
      'Malgun Gothic',
      { ascent: 1.0884, descent: 0.2417, typoAscent: 0.7998, typoDescent: 0.2002 },
      1,
      { advance: 1.0625, down: 0.917 },
      [1.0625, 0.9166, 0.475],
    ],
    [
      'Batang',
      { ascent: 0.8584, descent: 0.1416, typoAscent: 0.8584, typoDescent: 0.1416, gap: 0.1484 },
      1,
      { advance: 1, down: 0.8584 },
      [1, 0.859, 0.6009],
    ],
    ['NanumGothic', { ascent: 0.92, descent: 0.23 }, 0.94, undefined, [1, 0.8, 0.525]],
    ['KoPub Dotum', { ascent: 0.85, descent: 0.25 }, 0.872, undefined, [1, 0.8001, 0.5362]],
    [
      'NanumSquare',
      { ascent: 0.85, descent: 0.255, typoAscent: 0.85, typoDescent: 0.255 },
      0.91,
      undefined,
      [1.1042, 0.8498, 0.504],
    ],
    [
      'Ownglyph corncorn',
      { ascent: 0.89, descent: 0.393, typoAscent: 0.8, typoDescent: 0.393 },
      0.679,
      undefined,
      [1.1938, 0.8026, 0.2977],
    ],
  ])('%s', (_name, extent, width, form, [step, baseline, middle]) => {
    const letter = new OpentypeMetrics(() => face(extent, width, form)).upright('글', em)
    expect(Math.abs(letter.advance - step!)).toBeLessThan(0.004)
    expect(Math.abs(letter.down - baseline!)).toBeLessThan(0.004)
    expect(Math.abs(0.6 + letter.across + width / 2 - middle!)).toBeLessThan(0.004)
  })

  it('a face with CFF outlines, which PowerPoint for Windows lays down, keeps the step of the lying letter', () => {
    const cff = { ...face({}, 0.86), outlinesFormat: 'cff' }
    const letter = new OpentypeMetrics(() => cff).upright('글', em)
    expect(letter.advance).toBeCloseTo(0.86, 9)
    expect(letter.across).toBeCloseTo(-0.43, 9)
    expect(letter.turned).toBeUndefined()
  })
})

describe('the vertical forms of a face', () => {
  const file = resolve(
    dirname(fileURLToPath(import.meta.url)),
    '../../ui/template-fonts/NotoSerifKR-Regular.otf',
  )
  const b = readFileSync(file)
  const bytes = b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer
  const font = opentype.parse(bytes) as unknown as OpentypeFontLike
  const read = verticalReader(bytes, font)

  it('a letter hangs one top bearing below the start of its step', () => {
    // vmtx (1000, 27), outline 44 -108 962 853
    expect(read('가')).toEqual({ advance: 1000, down: 27 + 853, across: 0 })
  })

  it('a bracket lies on its side where its vertical glyph stands', () => {
    // ） is 63 -88 349 848; the glyph that replaces it is 32 530 968 817, bearing 63
    const form = read('）')!
    expect(form).toMatchObject({ advance: 1000, turned: true })
    expect(form.across).toBeCloseTo((32 + 968) / 2 - (848 - 88) / 2, 6)
    expect(form.down).toBeCloseTo(63 + (817 - 530) / 2 - (63 + 349) / 2, 6)
  })

  it('a comma keeps upright and moves to the upper right', () => {
    // 、 is 39 -76 290 173; its vertical glyph 674 583 906 823, bearing 57
    const form = read('、')!
    expect(form.turned).toBeUndefined()
    expect(form.across).toBeCloseTo((674 + 906) / 2 - (39 + 290) / 2, 6)
    expect(form.down).toBeCloseTo(57 + (823 - 583) / 2 + (173 - 76) / 2, 6)
  })

  it('answers null for a character the face lacks', () => {
    expect(read('\u{10ffff}')).toBeNull()
  })
})

describe('the extent of a face', () => {
  const parsed = (os2: Record<string, number>, lineGap = 0, fvar?: object): OpentypeFontLike =>
    ({
      ...face({}),
      extent: undefined,
      tables: { os2, hhea: { lineGap }, ...(fvar ? { fvar } : {}) },
    }) as OpentypeFontLike
  const gabriola = {
    usWinAscent: 1.191,
    usWinDescent: 0.649,
    sTypoAscender: 0.684,
    sTypoDescender: -0.316,
    sTypoLineGap: 0.7,
  }

  it('is what Windows clips to, and the line gap beyond that', () => {
    const batang = { usWinAscent: 0.8, usWinDescent: 0.2, sTypoAscender: 0.8, sTypoDescender: -0.2 }
    expect(faceExtent(parsed(batang, 0.15))).toEqual({
      ascent: 0.8,
      descent: 0.2,
      gap: 0.15,
      typoAscent: 0.8,
      typoDescent: 0.2,
    })
    // a gap that the clipping extent already covers is none
    expect(faceExtent(parsed({ ...batang, usWinAscent: 1 }, 0.15))!.gap).toBe(0)
  })

  it('is the typographic one, line gap included, where the face asks for that', () => {
    const asks = { ...gabriola, fsSelection: 1 << 7 }
    expect(faceExtent(parsed(gabriola))!.descent).toBe(0.649)
    expect(faceExtent(parsed(asks))).toMatchObject({ ascent: 0.684 + 0.7, descent: 0.316, gap: 0 })
    // PowerPoint leaves the gap of a variable face out (Bahnschrift, Sitka)
    expect(faceExtent(parsed(asks, 0, {}))).toMatchObject({ ascent: 0.684, descent: 0.316 })
  })
})

describe('the middle of a column is what its text stands on', () => {
  const malgun = new OpentypeMetrics(() =>
    face({ ascent: 1.0884, descent: 0.2417, typoAscent: 0.7998, typoDescent: 0.2002 }, 1, {
      advance: 1.0625,
      down: 0.917,
    }),
  )
  const runs = (...r: Array<[string, number]>) => ({
    vert: 'eaVert' as const,
    paragraphs: [
      { runs: r.map(([text, fontSize]) => ({ text, fontSize, eaLang: 'ko' as const })) },
    ],
  })
  /** Baseline of the turned run, from the left edge of the first column (pt) */
  const turned = (body: Partial<TextBody>, columnPt: number): number => {
    const run = lay(body, malgun)
      .lines[0]!.runs.filter((r) => r.rotate90)
      .at(-1)!
    return (run.x - 0.8 * run.fontSizePx) / pt(1) - (400 - columnPt)
  }

  // read off the ink of an H in PowerPoint
  it('whatever the size of the letters beside it', () => {
    expect(turned(runs(['한', 60], ['H', 60]), 72)).toBeCloseTo(10.5, 0)
    expect(turned(runs(['한', 60], ['H', 30]), 72)).toBeCloseTo(23.25, 0)
  })

  it('and a line spacing above 100% adds nothing to its left', () => {
    const at = (lineHeight: number) => {
      const body = runs(['한', 60], ['H', 60])
      return { ...body, paragraphs: [{ ...body.paragraphs[0]!, lineHeight }] }
    }
    expect(turned(at(150), 108)).toBeCloseTo(10.5, 0)
    expect(turned(at(80), 57.6)).toBeCloseTo(6.85, 0)
    expect(turned(at(60), 43.2)).toBeCloseTo(3.2, 0)
  })

  it('a mixed word falls into upright letters and turned stretches', () => {
    const line = lay(runs(['2026년3월', 20]), malgun).lines[0]!
    expect(line.runs.map((r) => [r.text, !!r.rotate90])).toEqual([
      ['2026', true],
      ['년', false],
      ['3', true],
      ['월', false],
    ])
    const start = (i: number) => line.runs[i]!.baselineY - line.runs[i]!.ascentPx!
    expect(start(1)).toBeCloseTo(pt(4 * 20), 3)
    expect(start(3) - start(1)).toBeCloseTo(pt(21.25 + 20), 3)
    // the column is the box it takes
    expect(line.top).toBe(0)
    expect(line.height).toBeCloseTo(pt(5 * 20 + 2 * 21.25), 3)
  })

  it('curly quotes stand with East Asian text and lie down with Latin', () => {
    const quoted = (text: string, eaLang?: 'ko') =>
      lay(
        {
          vert: 'eaVert',
          paragraphs: [{ runs: [{ text, fontSize: 20, ...(eaLang ? { eaLang } : {}) }] }],
        },
        malgun,
      ).lines[0]!.runs.map((r) => [r.text, !!r.rotate90])
    expect(quoted('“가”', 'ko')).toEqual([
      ['“', false],
      ['가', false],
      ['”', false],
    ])
    expect(quoted('“ab”')).toEqual([['“ab”', true]])
  })

  it('indents, bullets and alignment are those of level text', () => {
    const [first, second] = lay(
      {
        vert: 'eaVert',
        paragraphs: [
          {
            marL: 342900,
            indent: -342900,
            bullet: { type: 'char', char: '•' },
            runs: [{ text: '가나 '.repeat(5).trim(), fontSize: 20, eaLang: 'ko' }],
          },
        ],
      },
      malgun,
      pt(200),
      pt(200),
    ).lines
    const top = (r: { baselineY: number; ascentPx?: number }) => r.baselineY - r.ascentPx!
    const margin = emuToPx(342900, vp.scale)
    expect(first!.runs[0]!.isBullet).toBe(true)
    expect(first!.runs[0]!.baselineY - 0.8 * first!.runs[0]!.fontSizePx).toBeCloseTo(0, 6)
    expect(top(first!.runs[1]!)).toBeCloseTo(margin, 6)
    expect(top(second!.runs[0]!)).toBeCloseTo(margin, 6)
    expect(second!.runs[0]!.x).toBeLessThan(first!.runs[1]!.x)
  })
})

describe('stacked letters (wordArtVert)', () => {
  // [face, extent] -> PowerPoint's step per em, which is the width of the column as well
  it.each<[string, Partial<FaceExtent>, number]>([
    ['Malgun Gothic', { ascent: 1.0884, descent: 0.2417 }, 1.5517],
    ['Arial', { ascent: 0.9053, descent: 0.2119 }, 1.3032],
    ['Batang', { ascent: 0.8584, descent: 0.1416, gap: 0.1484 }, 1.2227],
    ['Yu Gothic', { ascent: 1.0, descent: 0.2871, gap: 0.3149 }, 1.7596],
    ['Times New Roman', { ascent: 0.8911, descent: 0.2163, gap: 0.0425 }, 1.2919],
  ])('%s steps by its own height', (_name, extent, step) => {
    const metrics = new OpentypeMetrics(() => face(extent))
    const { lines, stackedPx } = lay(
      { vert: 'wordArtVert', paragraphs: [{ runs: [{ text: '가나', fontSize: 40 }] }] },
      metrics,
    )
    const [a, b] = lines[0]!.runs
    expect((b!.baselineY - a!.baselineY) / pt(40)).toBeCloseTo(step, 3)
    expect(stackedPx / pt(40)).toBeCloseTo(step, 3)
    // the letter stands in the middle of the column, on what the face reaches below it
    expect((a!.x + a!.widthPx / 2) / pt(40)).toBeCloseTo(step / 2, 3)
    expect(a!.baselineY / pt(40)).toBeCloseTo(step - extent.descent!, 3)
  })

  it('words go to the next column whole', () => {
    const metrics = new OpentypeMetrics(() => face({ ascent: 0.9, descent: 0.3 }))
    const { lines } = lay(
      {
        vert: 'wordArtVert',
        paragraphs: [{ runs: [{ text: '모둠에서 서로의', fontSize: 20, eaLang: 'ko' }] }],
      },
      metrics,
      pt(300),
      pt(28 * 6.5),
    )
    expect(
      lines.map((l) =>
        l.runs
          .map((r) => r.text)
          .join('')
          .trim(),
      ),
    ).toEqual(['모둠에서', '서로의'])
  })
})

describe('the baseline of a line at any spacing', () => {
  // What PowerPoint keeps below the baseline (per em, off the drawn H at 60pt)
  const SPACINGS = [60, 70, 80, 90, 100, 105, 110, 120, 150, 200]
  it.each<[string, number, number, Array<number | null>]>([
    [
      'Malgun Gothic',
      1.0884,
      0.2417,
      [0.1797, 0.2122, 0.2156, 0.2189, 0.2167, 0.3156, 0.3311, 0.3622, 0.45, 0.6],
    ],
    // faces that reach deeper than a quarter of the line keep that much more below it
    [
      'Courier New',
      0.833,
      0.3,
      [0.1992, 0.2275, 0.26, 0.2883, 0.3167, 0.3183, 0.3492, 0.3775, 0.4667, 0.6167],
    ],
    [
      'Perpetua',
      0.82,
      0.326,
      [0.22, 0.2525, 0.2808, 0.3133, 0.3417, 0.3433, 0.3408, 0.4025, 0.4917, 0.6417],
    ],
    [
      'Dubai',
      1.129,
      0.559,
      [0.2783, 0.3067, 0.3392, 0.3675, 0.3958, 0.3975, 0.3992, 0.3983, 0.5458, 0.6958],
    ],
    [
      'Javanese Text',
      1.25,
      1.021,
      [0.42, 0.4483, 0.4808, 0.5092, 0.5375, 0.5392, 0.5408, 0.54, 0.5375, 0.8375],
    ],
  ])('%s', (_name, ascent, descent, below) => {
    const metrics = {
      metrics: (s: { fontSizePx: number }): FontMetrics => ({
        ascent: ascent * s.fontSizePx,
        descent: descent * s.fontSizePx,
        lineHeight: (ascent + descent) * s.fontSizePx,
      }),
      measure: (t: string, s: { fontSizePx: number }) => t.length * 0.5 * s.fontSizePx,
    }
    SPACINGS.forEach((lineHeight, i) => {
      const line = lay(
        { paragraphs: [{ lineHeight, runs: [{ text: 'H', fontSize: 60 }] }] },
        metrics,
      ).lines[0]!
      const kept = (line.height - line.runs[0]!.baselineY) / pt(60)
      expect(Math.abs(kept - below[i]!), `at ${lineHeight}%`).toBeLessThan(0.006)
    })
  })
})
