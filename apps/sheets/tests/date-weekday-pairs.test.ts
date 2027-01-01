import { expect, it } from 'vitest'
import { parseKoreanDateText } from '../src/renderer/korean-date-input'
it.each(['2026년 10월 29일 (목', '10월 29일 목요일)'])(
  'leaves incomplete input untouched: %s',
  (text) => {
    expect(parseKoreanDateText(text, new Date(2026, 0, 1))).toBeNull()
  },
)
it.each(['10월 29일 목', '10월 29일 ( 목요일 )', '2026년10월29일(목)'])('accepts %s', (text) => {
  expect(parseKoreanDateText(text, new Date(2026, 0, 1))).toBe(46324)
})
