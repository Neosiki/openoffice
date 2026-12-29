import { describe, expect, it } from 'vitest'
import { familyBeforeStyle, windowsNamesake } from '../src/main/windows-faces'

describe('the family a name begins with', () => {
  it('has a style, or what follows a dash, a comma or a bracket, cut off', () => {
    const cut: Record<string, string> = {
      'Arial Bold': 'Arial',
      'Times New Roman Bold Italic': 'Times New Roman',
      'Cambria Regular': 'Cambria',
      'georgia italic': 'georgia',
      'Georgia-BoldItalic': 'Georgia',
      'HY견고딕,Bold': 'HY견고딕',
      'Calibri (본문)': 'Calibri',
      'Noto Sans KR Medium Bold': 'Noto Sans KR Medium',
    }
    for (const [name, family] of Object.entries(cut)) expect(familyBeforeStyle(name)).toBe(family)
  })

  it('is not told by any other word', () => {
    for (const name of [
      'Arial',
      'Verdana Light',
      'Pretendard SemiBold',
      '굴림 Medium',
      '-윤고딕330',
    ])
      expect(familyBeforeStyle(name)).toBeUndefined()
  })
})

describe('the font of Windows a name stands for', () => {
  // [name, what PowerPoint set its letters in, and with a Korean character set], measured
  const measured: Array<[string, string | undefined, string | undefined]> = [
    ['Helvetica', 'Arial', 'Arial'],
    ['Helvetica Bold', 'Arial', undefined],
    ['Helvetica Neue', 'Arial', undefined],
    ['ArialMT', 'Arial', 'Arial'],
    ['Arial Unicode MS', 'Arial', 'Arial'],
    ['Times', 'Times New Roman', 'Times New Roman'],
    ['CG Times', 'Times New Roman', undefined],
    ['CourierNewPSMT', 'Courier New', 'Courier New'],
    ['Lucida Grande', 'Segoe UI', undefined],
    ['Segoe Condensed', 'Tahoma', undefined],
    ['Futura Bk BT', 'Century Gothic', undefined],
    ['Palatino LT Std', 'Palatino Linotype', undefined],
    ['나눔고딕 에코', 'Segoe UI', undefined],
    ['나눔바른고딕', 'Malgun Gothic', undefined],
    ['휴먼명조', 'Malgun Gothic', undefined],
    ['HY그래픽', 'Malgun Gothic', undefined],
    ['ＭＳ Ｐ明朝', 'Yu Gothic', 'Yu Gothic'],
    ['HG丸ｺﾞｼｯｸM-PRO', 'Yu Gothic', 'Yu Gothic'],
    ['黑体', 'Microsoft YaHei', 'Microsoft YaHei'],
    ['新細明體', 'Microsoft JhengHei', 'Microsoft JhengHei'],
    // Calibri, for want of any other sign
    ['Avenir Next', undefined, undefined],
    ['Comic Sans', undefined, undefined],
    ['NanumSquareRound', undefined, undefined],
    ['KoPub바탕체 Medium', undefined, undefined],
    ['HY태고딕', undefined, undefined],
    ['标楷体', undefined, undefined],
  ]
  it.each(measured)('%s', (name, plain, korean) => {
    expect(windowsNamesake(name)?.family).toBe(plain)
    expect(windowsNamesake(name, 'ko')?.family).toBe(korean)
  })

  it('is told apart from a substitute where PowerPoint takes the two for one', () => {
    expect(windowsNamesake('Helvetica')!.same).toBe(true)
    expect(windowsNamesake('Helvetica Neue')!.same).toBe(false)
  })
})
