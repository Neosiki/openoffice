import { expect, it } from 'vitest'
import { linkAddress } from '../src/renderer/link-address'

it.each([
  ['https://example.com/a', 'https://example.com/a'],
  [' mailto:a@example.com ', 'mailto:a@example.com'],
  ['tel:02-123-4567', 'tel:02-123-4567'],
  ['www.example.com', 'https://www.example.com'],
  ['WWW.example.com', 'https://WWW.example.com'],
  ['naver.com', 'https://naver.com'],
  ['blog.example.co.kr/post?id=1#a', 'https://blog.example.co.kr/post?id=1#a'],
  ['example.com:8080/x', 'https://example.com:8080/x'],
  ['한글.한국', 'https://한글.한국'],
  ['kim@example.com', 'mailto:kim@example.com'],
])('reads %s', (typed, address) => {
  expect(linkAddress(typed)).toBe(address)
})

it.each(['', 'naver', '3.14', 'two words.com', 'end.', '12', '.com', 'a..b'])(
  'takes no address in %j',
  (typed) => {
    expect(linkAddress(typed)).toBeNull()
  },
)
