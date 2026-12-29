import { expect, it } from 'vitest'
import { countWords } from '../src/count-words'

it.each([
  ['', 0],
  ['Hello, brave new world', 4],
  ["it's well-known", 2],
  ['한국어 문서', 5],
  ['한국어 문서'.normalize('NFD'), 5],
  ['AI로 쓴 보고서 2026', 7],
  ['Привет, мир', 2],
  ['مرحبا بالعالم', 2],
  ['Tiếng Việt', 2],
  ['日本語。', 4],
  ['—  … !', 0],
])('counts %j', (text, words) => {
  expect(countWords(text)).toBe(words)
})
