/** Which words of a text are written anew, and which stay as they are */
import { describe, expect, it } from 'vitest'
import { changedWords, together, wordsOf } from '../src/main/projects/bundle/revise/words'

/** The changes as `was>now`, and a check that they make the one text of the other */
function changes(was: string, now: string, whole = false): string[] {
  const words = changedWords(was, now, whole)
  let made = ''
  let at = 0
  for (const { start, end, from, to } of words) {
    made += was.slice(at, start) + now.slice(from, to)
    at = end
  }
  expect(made + was.slice(at)).toBe(now)
  return words.map(({ start, end, from, to }) => `${was.slice(start, end)}>${now.slice(from, to)}`)
}

describe('the changed words', () => {
  it.each([
    ['점심은 도시락으로 합니다.', '점심은 뷔페로 합니다.', ['도시락으로>뷔페로']],
    ['같은 글', '같은 글', []],
    ['참가비 1,250,000원', '참가비 1,180,000원', ['1,250,000>1,180,000']],
    ['2027-03-13 14:00 시작', '2027-03-21 13:30 시작', ['2027-03-13>2027-03-21', '14:00>13:30']],
    ['3월 13일(토), 시민회관', '3월 21일(일), 시민회관', ['13>21', '토>일']],
    ['', '새 글', ['>새 글']],
    ['지울 글', '', ['지울 글>']],
    ['가나 다', '가 나 다', ['가나>가 나']],
    ['中午吃盒饭', '中午吃自助餐', ['盒饭>自助餐']],
    ['축하 👨‍👩‍👧 합니다', '축하 👨‍👩‍👦 합니다', ['👨‍👩‍👧>👨‍👩‍👦']],
  ])('of "%s" are %s', (was, now, expected) => {
    expect(changes(was, now)).toEqual(expected)
  })

  it('take a word along when others only came or went', () => {
    const [was, now] = ['이것은 중요합니다', '이것은 매우 중요합니다']
    expect(changes(was, now)).toEqual(['>매우 '])
    expect(changes(was, now, true)).toEqual(['이것은 >이것은 매우 '])
    for (const [was, now] of [
      ['이것은 중요합니다', '이것은 매우 중요합니다'],
      ['이것은 매우 중요합니다', '이것은 중요합니다'],
      ['시작', '시작 합니다'],
      ['하나 둘', '둘'],
    ] as const) {
      for (const { start, end, from, to } of changedWords(was, now, true)) {
        expect(/\p{L}/u.test(was.slice(start, end)), was).toBe(true)
        expect(/\p{L}/u.test(now.slice(from, to)), now).toBe(true)
      }
    }
  })

  it('do not go over a tab, a line break or a placeholder to find one', () => {
    expect(changes('가\n', '가\n나', true)).toEqual(['>나'])
    expect(changes('[￼]', '[￼] 가', true)).toEqual(['> 가'])
  })

  it('never cut a character', () => {
    const letters = [
      '가',
      '각',
      '\u1100\u1161\u11a8',
      'e\u0301',
      '👍🏽',
      '🇰🇷',
      '1️⃣',
      'ก',
      'ำ',
      'שָ',
      'नि',
      '한',
      ' ',
      ',',
      '1',
      '.',
      '\n',
      '漢',
      '\u00a0',
      '\u200d',
    ]
    let seed = 7
    const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n
    const graphemes = new Intl.Segmenter('en', { granularity: 'grapheme' })
    const edgesOf = (text: string) =>
      new Set([...graphemes.segment(text)].map(({ index }) => index).concat(text.length))
    for (let n = 0; n < 3000; n++) {
      const some = () => Array.from({ length: random(12) }, () => letters[random(letters.length)]!)
      const old = some()
      const wanted = [...old]
      wanted.splice(random(old.length + 1), random(4), ...some().slice(0, random(4)))
      const [was, now] = [old.join(''), wanted.join('')]
      changes(was, now)
      changes(was, now, true)
      const [edges, newEdges] = [edgesOf(was), edgesOf(now)]
      for (const { start, end, from, to } of changedWords(was, now, n % 2 === 0)) {
        const cuts = [edges.has(start), edges.has(end), newEdges.has(from), newEdges.has(to)]
        expect(cuts, JSON.stringify([was, now])).toEqual([true, true, true, true])
      }
    }
  })

  it('of a long text that is all new are one', () => {
    const long = (word: string) => Array.from({ length: 3000 }, (_, n) => `${word}${n}`).join(' ')
    const began = performance.now()
    expect(changes(long('가'), long('나')).length).toBeGreaterThan(0)
    expect(performance.now() - began).toBeLessThan(2000)
  })

  it('are shown as one when they are close', () => {
    const [was, now] = ['가 나 다 라 마 바 사', '갸 나 댜 라 마 바 샤']
    const words = changedWords(was, now)
    expect(words).toHaveLength(3)
    const shown = together(words, 3).map(({ start, end }) => was.slice(start, end))
    expect(shown).toEqual(['가 나 다', '사'])
  })
})

it('words are the text again', () => {
  const text = '일시: 2027. 3. 13.(토) 14:00~16:00, "문화센터" 2층\t비고\n끝 '
  expect(wordsOf(text).join('')).toBe(text)
  expect(wordsOf(text)).toContain('14:00~16:00')
})
