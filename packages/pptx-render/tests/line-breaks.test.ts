import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { Paragraph, TextBody, TextRun } from '@genoffice/pptx-engine'
import { layoutText, makeViewport, type FontMetricsProvider } from '../src/index'

/**
 * Where a line may end, for every pair of characters PowerPoint was asked about (some 6,000
 * boxes). The answers do not depend on the font, so a face whose characters are all alike
 * reproduces them.
 */
const answers = JSON.parse(
  readFileSync(join(__dirname, 'ppt-parity/line-breaks.json'), 'utf8'),
) as {
  groups: Array<{ fits: number; text: string[]; firstLine: Record<string, string> }>
  long: {
    advance: Record<string, number>
    cases: Array<{ text: string; fits: number; lines: Record<string, string[]> }>
  }
}

const metrics: FontMetricsProvider = {
  metrics: ({ fontSizePx: s }) => ({ ascent: s * 0.8, descent: s * 0.2, lineHeight: s }),
  measure: (text, { fontSizePx }) => [...text].length * fontSizePx * 0.5,
  kernPair: () => null,
}
const vp = makeViewport({ cx: 12192000, cy: 6858000 }, 1920)
const pt = 1920 / 960
const CHAR = 8 // 16pt, half an em

const SETTINGS: Record<string, { eaLang: TextRun['eaLang']; latinLnBrk: boolean }> = {
  ko: { eaLang: 'ko', latinLnBrk: false },
  ko1: { eaLang: 'ko', latinLnBrk: true },
  ja: { eaLang: 'ja', latinLnBrk: false },
  en: { eaLang: 'none', latinLnBrk: false },
  en1: { eaLang: 'none', latinLnBrk: true },
}

function lines(
  runs: TextRun[],
  chars: number,
  para: Partial<Paragraph> = {},
  face: FontMetricsProvider = metrics,
): string[] {
  const layout = layoutText({
    body: {
      anchor: 'top',
      insets: { l: 0, t: 0, r: 0, b: 0 },
      autofit: 'none',
      wrap: true,
      paragraphs: [{ runs: runs.map((r) => ({ fontSize: 16, ...r })), ...para } as Paragraph],
    } as TextBody,
    // a hair more than the characters that fit
    boxWidthPx: (chars * CHAR + 0.05) * pt,
    boxHeightPx: 900,
    metrics: face,
    vp,
  })
  return layout.lines.map((l) => l.runs.map((r) => r.text).join(''))
}

describe('line ends as PowerPoint puts them', () => {
  for (const [name, { eaLang, latinLnBrk }] of Object.entries(SETTINGS)) {
    it(name, () => {
      const wrong: string[] = []
      let asked = 0
      for (const g of answers.groups) {
        const want = g.firstLine[name]
        if (!want) continue
        g.text.forEach((t, i) => {
          if (want[i] === '.') return
          asked++
          const got = lines([{ text: `하나 ${t} 둘`, eaLang }], 3 + g.fits, { latinLnBrk })[0]!
          if ([...got].length !== Number(want[i])) wrong.push(`${t}: ${got} (${want[i]})`)
        })
      }
      expect(asked).toBeGreaterThan(800)
      expect(wrong).toEqual([])
    })
  }

  it('cuts what is longer than a line where PowerPoint cuts it', () => {
    const { advance, cases } = answers.long
    const step = 0.125
    const width = (c: string): number => Math.round(((advance[c]! / 2048) * 16) / step) * step
    const face: FontMetricsProvider = {
      ...metrics,
      measure: (text, { fontSizePx }) =>
        [...text].reduce((n, c) => n + (advance[c]! / 2048) * fontSizePx, 0),
    }
    for (const c of cases) {
      const room = [...c.text].slice(0, c.fits).reduce((n, ch) => n + width(ch), 0) + step
      for (const [name, want] of Object.entries(c.lines)) {
        const { eaLang, latinLnBrk } = SETTINGS[name]!
        const got = lines([{ text: c.text, eaLang }], room / CHAR, { latinLnBrk }, face)
        expect(got, `${name}: ${c.text}`).toEqual(want)
      }
    }
  })

  it('takes each character by the language of its own run', () => {
    const across = (a: string, la: TextRun['eaLang'], b: string, lb: TextRun['eaLang']) =>
      lines(
        [
          { text: `하나 ${a}`, eaLang: la },
          { text: `${b} 둘`, eaLang: lb },
        ],
        3 + a.length,
      )[0]
    // the first line PowerPoint made of 하나 나|다 둘 and its like
    expect(across('나', 'ko', '다', 'ko')).toBe('하나')
    expect(across('나', 'ko', '다', 'none')).toBe('하나 나')
    expect(across('나', 'none', '다', 'ko')).toBe('하나 나')
    expect(across('1', 'none', '년', 'ko')).toBe('하나')
    expect(across('1', 'ko', '년', 'none')).toBe('하나 1')
    expect(across('나', 'ko', '漢', 'ja')).toBe('하나 나')
    // the mark's language decides for a closing mark, the opening one's own for an opening mark
    expect(across('나', 'none', ')', 'ko')).toBe('하나 나)')
    expect(across('나', 'none', ')', 'none')).toBe('하나 나')
    expect(across('(', 'ko', '나', 'none')).toBe('하나')
    expect(across('(', 'none', '나', 'none')).toBe('하나 (')
  })

  it('hangs the last mark of a word, one and no more', () => {
    const ko = (text: string, chars: number) => lines([{ text, eaLang: 'ko' }], chars)[0]
    expect(ko('하나 가나. 둘', 5)).toBe('하나 가나.')
    expect(ko('하나 가나.” 둘', 5)).toBe('하나')
    expect(ko('하나 가나.” 둘', 6)).toBe('하나 가나.”')
    // inside a word it does not
    expect(ko('하나 가나.가 둘', 5)).toBe('하나')
    // text without East Asian letters hangs by its language alone
    expect(ko('abc def, gh', 7)).toBe('abc def,')
    expect(lines([{ text: 'abc def, gh', eaLang: 'none' }], 7)[0]).toBe('abc')
  })

  it('moves a word of several runs whole', () => {
    const run = (text: string, bold = false): TextRun => ({ text, bold, eaLang: 'ko' })
    expect(lines([run('새로 '), run('적용', true), run('되며 간다')], 6)).toEqual([
      '새로',
      '적용되며',
      '간다',
    ])
    // and cuts one longer than the line where the line is full
    expect(lines([run('가나'), run('다라마', true), run('바사')], 4)).toEqual([
      '가나다라',
      '마바사',
    ])
  })
})
