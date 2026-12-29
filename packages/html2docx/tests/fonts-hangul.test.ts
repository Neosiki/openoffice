import { describe, expect, it } from 'vitest'
import { mapFont, runFont } from '../src/generate/fonts'

describe('the Word font of Korean text', () => {
  it('is a Korean face when the page asks for a Korean or a joint CJK web font', () => {
    expect(mapFont('"Noto Sans KR", sans-serif', false, '매출 보고')).toBe('Malgun Gothic')
    expect(mapFont('"Noto Sans CJK KR"', false, '매출 보고')).toBe('Malgun Gothic')
    expect(mapFont('"Noto Serif CJK KR", serif', false, '매출 보고')).toBe('Batang')
    expect(runFont('"Noto Sans KR"', false, '2026년')).toMatchObject({
      ascii: 'Arial',
      eastAsia: 'Malgun Gothic',
    })
  })

  it('leaves Chinese text in those fonts as it was', () => {
    expect(mapFont('"Noto Sans SC", "Noto Sans KR"', false, '报告')).toBe('Microsoft YaHei')
    expect(mapFont('"Noto Serif SC"', false, '报告')).toBe('SimSun')
  })
})
