import { describe, expect, it } from 'vitest'
import { compareWords } from '../src/renderer/compare-words'

const said = (mine: string, other: string) =>
  compareWords(mine, other)
    .map((p) => (p.in === 'both' ? p.text : p.in === 'mine' ? `[-${p.text}]` : `[+${p.text}]`))
    .join('')

describe('two texts as one', () => {
  it('shows only the words that are not the same', () => {
    expect(said('Second line of body', 'Second changed of body')).toBe(
      'Second [-line][+changed] of body',
    )
    expect(said('우리 회사 소개', '우리 회사의 소개')).toBe('우리 [-회사][+회사의] 소개')
    expect(said('one\ntwo', 'one\ntwo\nthree')).toBe('one\ntwo[+\nthree]')
    expect(said('', 'new')).toBe('[+new]')
    expect(said('gone', '')).toBe('[-gone]')
    expect(said('same', 'same')).toBe('same')
  })

  it('reads words changed in a row as one change', () => {
    expect(said('a red big box', 'a blue small box')).toBe('a [-red big][+blue small] box')
  })

  it('gives both texts back whole, whatever changed', () => {
    const texts = ['a b c d', 'b a d c', 'a  b\nc', '', '가 나 다', 'x'.repeat(50), '(a) b.']
    for (const mine of texts)
      for (const other of texts) {
        const pieces = compareWords(mine, other)
        const of = (side: string) =>
          pieces
            .filter((p) => p.in === 'both' || p.in === side)
            .map((p) => p.text)
            .join('')
        expect([of('mine'), of('other')]).toEqual([mine, other])
      }
  })

  it('does not count the words of a book', () => {
    const long = (n: number) => Array.from({ length: 4000 }, (_x, i) => `w${i * n}`).join(' ')
    const t0 = performance.now()
    compareWords(long(2), long(3))
    expect(performance.now() - t0).toBeLessThan(500)
  })
})

it('takes Hangul and accents written in their parts for the same words', () => {
  expect(said('우리 회사 소개'.normalize('NFD'), '우리 회사 소개')).toBe('우리 회사 소개')
  expect(said('우리 회사 소개', '우리 새 회사 소개'.normalize('NFD'))).toBe('우리 [+새 ]회사 소개')
  expect(said('Café menu'.normalize('NFD'), 'Café menu')).toBe('Café menu')
})
