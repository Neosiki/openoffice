import { expect, it } from 'vitest'
import { findInText } from '../src/find-text'
const opts = { wholeWord: true, matchCase: true }
it.each([
  ['𐐀cat cat', 'cat', 6],
  ['cat𐐀 cat', 'cat', 6],
  ['cafe\u0301 cafe', 'cafe', 6],
  ['cat😀cat', 'cat', 0],
] as const)('checks word boundaries in %s', (source, query, start) => {
  expect(findInText(source, query, opts)).toEqual(start === 0 ? [0, 5] : [start])
})
it('retains substring matches when whole words are disabled', () => {
  expect(findInText('𐐀cat cat', 'cat', { ...opts, wholeWord: false })).toEqual([2, 6])
})
