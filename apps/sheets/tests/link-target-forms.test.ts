import { describe, expect, it } from 'vitest'
import { normalizeLinkTarget } from '../src/renderer/univer-sync'

describe('normalizeLinkTarget', () => {
  it('takes a range of the workbook', () => {
    expect(normalizeLinkTarget('요약!A1:C10')).toBe('#요약!A1:C10')
    expect(normalizeLinkTarget("#'1분기 매출'!$A$1:$C$3")).toBe("#'1분기 매출'!$A$1:$C$3")
    expect(normalizeLinkTarget('Sheet1!A1')).toBe('#Sheet1!A1')
  })

  it('takes a mail address', () => {
    expect(normalizeLinkTarget('kim.garam@example.co.kr')).toBe('mailto:kim.garam@example.co.kr')
  })

  it('takes ports, questions and Korean domains', () => {
    expect(normalizeLinkTarget('example.com:8080/a')).toBe('https://example.com:8080/a')
    expect(normalizeLinkTarget('example.com?q=1')).toBe('https://example.com?q=1')
    expect(normalizeLinkTarget('한글.한국')).toBe('https://한글.한국')
    expect(normalizeLinkTarget('naver.com')).toBe('https://naver.com')
  })

  it('still refuses what is no address', () => {
    for (const text of ['', '합계', '보고서.xlsx', '요약!A1:', 'kim@', 'javascript:alert(1)'])
      expect(normalizeLinkTarget(text), text).toBeNull()
  })
})
