import { describe, expect, it } from 'vitest'
import { detectKoreanPii } from '../src/pseudonym/pii-rules'
import { evaluatePrivateField } from '../src/pseudonym/local-calc'
import { PseudonymVault } from '../src/pseudonym/vault'

/** A number that passes the check digit; no real person's. */
function fakeRrn(first12: string): string {
  const sum = [2, 3, 4, 5, 6, 7, 8, 9, 2, 3, 4, 5].reduce(
    (t, w, i) => t + w * Number(first12[i]),
    0,
  )
  return first12 + String((11 - (sum % 11)) % 10)
}

const found = (text: string) => detectKoreanPii(text).map((span) => [span.kind, span.value])

describe('a phone number', () => {
  it.each([
    '010 1234 5678',
    '01012345678',
    '010 12345678',
    '010-12345678',
    '010–1234–5678',
    '011 234 5678',
    '+82-10-1234-5678',
    '+82 10 1234 5678',
    '+821012345678',
    '+82 (0)10-1234-5678',
    '+82-010-1234-5678',
    '+82 2 123 4567',
    '+82-31-123-4567',
    '0082 10 1234 5678',
    '82-10-1234-5678',
    '010-1234-5678',
    '02-123-4567',
  ])('is found whole as %s', (number) => {
    expect(found(`연락처: ${number} 입니다`)).toEqual([['phone', number]])
    expect(found(`${number}로 전화`)).toEqual([['phone', number]])
  })

  it.each([
    '접수 201012345678 건',
    '코드 010123456789',
    '비율 0.01012345678',
    '금액 1,010,123',
    '문서번호: 01012345678',
    '0111234567',
    '82 1012 3456',
    '2026 1012 3456',
  ])('is not read into %s', (text) => {
    expect(found(text)).toEqual([])
  })
})

describe('a resident registration number without its hyphen', () => {
  const rrn = fakeRrn('850315123456')

  it.each([rrn, `${rrn.slice(0, 6)} ${rrn.slice(6)}`])('is found as %s', (number) => {
    const spans = detectKoreanPii(`주민등록번호 ${number}`)
    expect(spans).toMatchObject([{ kind: 'rrn', value: number, hint: '1980년대·남' }])
    expect(spans[0]!.doubtful).toBeUndefined()
  })

  it('is not read into numbers that only have as many digits', () => {
    const wrong = rrn.slice(0, 12) + String((Number(rrn[12]) + 1) % 10)
    // the check digit does not hold; an ISBN; a corporate number; a barcode "born" in 2088
    for (const text of [
      wrong,
      '9788966262281',
      `법인등록번호: ${rrn}`,
      '8801043036068',
      `1${rrn}`,
    ]) {
      expect(found(text), text).toEqual([])
    }
  })

  it('is doubtful when it reads as a barcode just as well, unless a label says what it is', () => {
    const ean = (d: string) => [...d].reduce((t, c, i) => t + Number(c) * (i % 2 ? 3 : 1), 0) % 10
    let both = ''
    for (let n = 10000; !both; n++) {
      const candidate = fakeRrn(`8801051${n}`)
      if (ean(candidate) === 0) both = candidate
    }
    expect(detectKoreanPii(`품목 ${both}`)).toMatchObject([{ kind: 'rrn', doubtful: true }])
    expect(detectKoreanPii(`주민등록번호: ${both}`)[0]!.doubtful).toBeUndefined()
    expect(new PseudonymVault().maskText(`품목 ${both}`)).not.toContain(both)
  })
})

describe('one number written in several ways', () => {
  const text = '대표 010-1234-5678, 문자 010 1234 5678, 해외 +82 10-1234-5678, 앱 01012345678'

  it('goes out as one identity and comes back as each was written', () => {
    const vault = new PseudonymVault()
    const masked = vault.maskText(text)
    expect(masked).toBe(
      '대표 {{전화번호1}}, 문자 {{전화번호1|표기2}}, 해외 {{전화번호1|표기3}}, 앱 {{전화번호1|표기4}}',
    )
    expect(vault.maskText(text)).toBe(masked)
    expect(vault.unmaskText(masked)).toBe(text)
    expect(evaluatePrivateField(vault, { op: 'count', kind: 'phone' })).toEqual({
      ok: true,
      value: 1,
    })
    expect(
      evaluatePrivateField(vault, {
        op: 'same',
        tagA: '{{전화번호1}}',
        tagB: '{{전화번호1|표기3}}',
      }),
    ).toEqual({ ok: true, value: true })
  })

  it('works for a resident number, whose marker has a hint already', () => {
    const rrn = fakeRrn('850315123456')
    const both = `${rrn.slice(0, 6)}-${rrn.slice(6)} / ${rrn}`
    const vault = new PseudonymVault()
    const masked = vault.maskText(both)
    expect(masked).toBe('{{주민번호1|1980년대·남}} / {{주민번호1|1980년대·남|표기2}}')
    expect(vault.unmaskText(masked)).toBe(both)
  })

  it('keeps one marker for the PDF tools, which never turn it back', () => {
    const vault = new PseudonymVault()
    const first = vault.register('phone', '010-1234-5678')
    expect(vault.register('phone', '+82 10 1234 5678')).toBe(first)
  })
})
