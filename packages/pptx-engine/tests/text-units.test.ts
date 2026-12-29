/**
 * How many letters and words an animated text comes in by: counted from the time PowerPoint for
 * Windows gave what follows the effect.
 */
import { describe, it, expect } from 'vitest'
import type { TextRun } from '../src/types'
import { countTextUnits } from '../src/text-units'

type Lang = TextRun['eaLang']
const run = (text: string, eaLang?: Lang): Pick<TextRun, 'text' | 'eaLang'> => ({ text, eaLang })
const count = (type: 'lt' | 'wd', ...paragraphs: string[]): number =>
  countTextUnits(
    paragraphs.map((text) => [run(text, 'ko')]),
    type,
  )

describe('a text animated by letter', () => {
  it.each<[number, string[]]>([
    [8, ['abcdefgh']],
    [8, ['ab cd, ef.']],
    [8, ['ab cd', '', 'ef gh']],
    [7, ['가나다 라마 바사']],
    [3, ['😀a😀']],
    [2, ['é한']],
    [0, ['']],
  ])('has %i in %j', (units, text) => {
    expect(count('lt', ...text)).toBe(units)
  })
})

describe('a text animated by word', () => {
  it.each<[number, string]>([
    [1, 'ab-cd'],
    [1, "don't"],
    [1, '3.14'],
    [1, '1,234'],
    [1, '12:30'],
    [1, 'v2.0'],
    [1, 'ab  '],
    [2, '  ab'],
    [2, 'ab  cd'],
    [2, 'ab\tcd'],
    [2, 'ab...'],
    [2, '100%'],
    [2, '$5'],
    [2, 'é à'],
    [3, 'ab - cd'],
    [3, 'ef/gh'],
    [3, 'a.b'],
    [3, 'a,b'],
    [3, 'ab:cd'],
    [3, 'ab_cd'],
    [3, '(ab)'],
    [3, ' ab cd '],
    [4, 'ab cd. ef'],
    [5, 'ab cd, ef.'],
    [5, 'a@b.com'],
    [7, 'http://a.b/c'],
    [2, '한글English'],
    [3, '한글과 English섞기'],
    [2, 'A4용지'],
    [2, '1,234원'],
    [3, '한글, 둘'],
    [4, '「한글」 둘'],
    [3, '가·나'],
    [3, '가-나'],
    [2, '① 첫째'],
    [2, '- 첫째'],
    [2, '가나다.'],
    [4, '(가) 나'],
    [4, '한글 (漢字)'],
    [4, '12月25日'],
  ])('has %i in %j', (units, text) => {
    expect(count('wd', text)).toBe(units)
  })

  it('has those of every paragraph, and none in an empty one', () => {
    expect(count('wd', 'ab cd', '', 'ef gh')).toBe(4)
    expect(count('wd', '', 'ab')).toBe(1)
    expect(count('wd', '', '  ')).toBe(0)
  })

  // [in Korean, in Japanese or Chinese]
  it.each<[number, number, string]>([
    [1, 3, '日本語'],
    [2, 4, '漢字 漢字'],
    [1, 3, 'テスト'],
    [1, 3, 'データ'],
    [1, 3, 'ｱｲｳ'],
    [1, 2, '々々'],
    [1, 2, '가나'],
    [1, 6, '漢字한글漢字'],
    [2, 3, '한글 둘'],
    [4, 6, '漢字、漢字。'],
    [3, 5, '한글abc한글'],
    [3, 5, '漢字-漢字'],
    [2, 2, 'ab cd'],
  ])('has %i in Korean and %i in Japanese and Chinese in %j', (korean, others, text) => {
    const words = (lang: Lang): number => countTextUnits([[run(text, lang)]], 'wd')
    expect((['ko', 'none', 'ja', 'sc', 'tc'] as const).map(words)).toEqual([
      korean,
      korean,
      others,
      others,
      others,
    ])
  })

  it('ends one where the language changes to Japanese or from it', () => {
    expect(countTextUnits([[run('漢字', 'ko'), run('かな', 'ja')]], 'wd')).toBe(3)
    expect(countTextUnits([[run('か', 'ja'), run('한글', 'ko')]], 'wd')).toBe(2)
  })

  it('does not end one where only the looks of a run change', () => {
    expect(
      countTextUnits(
        [
          [run('한'), run('글 문')],
          [run('ab'), run('cd')],
        ],
        'wd',
      ),
    ).toBe(3)
  })
})
