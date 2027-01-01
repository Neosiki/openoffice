import { describe, expect, it } from 'vitest'
import { fieldDateText } from '../src/renderer/editor/field-dates'

const NOW = new Date(2026, 11, 30, 15, 5)
// 오후 in the app; newer ICU data, as in some versions of Node, writes PM
const AFTERNOON = new Intl.DateTimeFormat('ko-KR', { hour: 'numeric', hour12: true })
  .formatToParts(NOW)
  .find((part) => part.type === 'dayPeriod')!.value

describe('fieldDateText', () => {
  it('follows the picture of the field', () => {
    expect(fieldDateText('DATE \\@ "yyyy년 M월 d일"', NOW, 'ko-KR')).toBe('2026년 12월 30일')
    expect(fieldDateText('DATE \\@ yyyy-MM-dd \\* MERGEFORMAT', NOW, 'ko-KR')).toBe('2026-12-30')
    expect(fieldDateText('TIME \\@ "HH:mm"', NOW, 'ko-KR')).toBe('15:05')
  })

  it('writes the names of days and months in the language of the screen', () => {
    expect(fieldDateText('DATE \\@ "yyyy년 M월 d일 dddd"', NOW, 'ko-KR')).toBe(
      '2026년 12월 30일 수요일',
    )
    expect(fieldDateText('TIME \\@ "AM/PM h:mm"', NOW, 'ko-KR')).toBe(`${AFTERNOON} 3:05`)
    expect(fieldDateText('DATE \\@ "dddd, MMMM d, yyyy"', NOW, 'en-US')).toBe(
      'Wednesday, December 30, 2026',
    )
  })

  it('takes the short form of the language when there is no picture', () => {
    expect(fieldDateText('DATE', NOW, 'en-US')).toBe('12/30/2026')
    expect(fieldDateText('DATE', NOW, 'ko-KR')).toBe('2026. 12. 30.')
    expect(fieldDateText('TIME', NOW, 'ko-KR')).toContain(AFTERNOON)
  })
})
