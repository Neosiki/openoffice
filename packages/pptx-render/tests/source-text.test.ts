import { describe, expect, it } from 'vitest'
import type { Paragraph, TextBody } from '@genoffice/pptx-engine'
import { HeuristicMetrics } from '../src/metrics'
import { layoutText } from '../src/text-layout'
import { sourcePieces, statedPt } from '../src/source-text'
import { makeViewport } from '../src/coords'

const vp = makeViewport({ cx: 9525 * 1000, cy: 9525 * 1000 }, 1000)
const lay = (paragraph: Paragraph, width: number, more: Partial<TextBody> = {}) =>
  layoutText({
    body: { insets: { l: 0, t: 0, r: 0, b: 0 }, wrap: true, ...more, paragraphs: [paragraph] },
    boxWidthPx: width,
    boxHeightPx: 400,
    metrics: new HeuristicMetrics(),
    vp,
  }).lines

/** The runs of a paragraph put together again from its lines */
function runsOf(paragraph: Paragraph, width: number): string[] {
  const out: string[] = []
  for (const { text, srcRun } of sourcePieces(lay(paragraph, width)))
    out[srcRun!] = (out[srcRun!] ?? '') + text
  return out
}

describe('the text of a laid-out paragraph as its file has it', () => {
  const texts: Record<string, Paragraph['runs']> = {
    'spaces at the end': [{ text: '가나 다라 ' }, { text: '  ', bold: true }, { text: '마바  ' }],
    'a space of its own between two runs': [{ text: '가나' }, { text: ' ' }, { text: '다라' }],
    'a run that begins with a space': [{ text: 'one' }, { text: ' two', bold: true }],
    'nothing but spaces': [{ text: '   ' }, { text: '  ', italic: true }],
    'no-break spaces': [{ text: '제\u00a01\u00a0조 목적\u00a0' }, { text: 'a\u00a0b c' }],
    capitals: [
      { text: 'Hello World', cap: 'all' },
      { text: 'Small Caps', cap: 'small', fontSize: 20 },
    ],
    'letters of the Symbol font': [{ text: 'm = a', fontFamily: 'Symbol' }, { text: ' m' }],
    breaks: [{ text: '가 ' }, { text: '\n' }, { text: ' 나  ' }, { text: '\n' }],
    'ideographic spaces and tabs': [{ text: '一二\u3000三四\u3000' }, { text: 'a\tb\t' }],
    'right to left': [{ text: '\u05d0\u05d1 \u05d2\u05d3 ' }, { text: 'abc \u05d4 ' }],
  }
  it.each(Object.entries(texts))('%s', (_name, runs) => {
    for (let width = 20; width <= 400; width += 12)
      expect(runsOf({ runs }, width)).toEqual(runs.map((r) => r.text))
  })

  it('says which white space is not drawn', () => {
    const lines = lay({ runs: [{ text: '가 ' }] }, 400)
    expect(lines[0]!.runs.map((r) => r.text)).toEqual(['가'])
    expect(sourcePieces(lines).map((p) => [p.text, !!p.swallowed])).toEqual([
      ['가', false],
      [' ', true],
    ])
  })
})

describe('the size of a drawn run as its file has it', () => {
  const sizes = (paragraph: Paragraph, more: Partial<TextBody> = {}) =>
    lay(paragraph, 400, more)[0]!.runs.map((r) => [r.text, r.sizePt, statedPt(r, vp.scale)])

  it('is the one drawn, and only stated where it is not', () => {
    expect(sizes({ runs: [{ text: 'plain', fontSize: 12.34 }, { text: 'default' }] })).toEqual([
      ['plain', undefined, 12.34],
      ['default', undefined, 18],
    ])
    expect(
      sizes({
        runs: [
          { text: 'x', fontSize: 20 },
          { text: '2', fontSize: 20, baseline: 30 },
          { text: 'Ab', fontSize: 20, cap: 'small' },
        ],
      }),
    ).toEqual([
      ['x', undefined, 20],
      ['2', 20, 20],
      ['A', undefined, 20],
      ['B', 20, 20],
    ])
  })

  it('comes through a box that shrinks its text, on blank lines too', () => {
    const shrunk = { autofit: 'shrink', fontScale: 0.625 } as const
    expect(sizes({ runs: [{ text: 'word', fontSize: 18 }] }, shrunk)).toEqual([['word', 18, 18]])
    expect(sizes({ runs: [{ text: '', fontSize: 40 }] }, shrunk)).toEqual([['', 40, 40]])
  })
})
