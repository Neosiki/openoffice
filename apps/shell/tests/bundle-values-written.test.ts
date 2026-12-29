import { LANGS } from '@genoffice/i18n'
import { describe, expect, it } from 'vitest'
import {
  parseShared,
  sameValue,
  sayValue,
  writeLike,
  writtenValues,
} from '../src/main/projects/bundle/values'

/** Every value written in a text, and values as people type them and as the screen says them */

describe('writtenValues', () => {
  const written = (text: string) =>
    writtenValues(text).map(
      ({ kind, value, monthDay, weekday, currency, start, end, text: was }) => {
        expect(was).toBe(text.slice(start, end))
        return {
          kind,
          value,
          ...(monthDay && { monthDay }),
          ...(weekday !== undefined && { weekday }),
          ...(currency && { currency }),
          was,
        }
      },
    )

  it('gives every date, time and amount in the order of the text', () => {
    expect(
      written('2027. 3. 13.(토) 14:00~17:00, 회비 125만 원($1,250), 5월 7일까지. 4/2 오후 3시'),
    ).toEqual([
      { kind: 'date', value: '2027-03-13', monthDay: '03-13', weekday: 6, was: '2027. 3. 13.(토)' },
      { kind: 'time', value: '14:00', was: '14:00' },
      { kind: 'time', value: '17:00', was: '17:00' },
      { kind: 'amount', value: 1_250_000, currency: 'KRW', was: '125만 원' },
      { kind: 'amount', value: 1250, currency: 'USD', was: '$1,250' },
      { kind: 'date', value: null, monthDay: '05-07', was: '5월 7일' },
      { kind: 'date', value: null, monthDay: '04-02', was: '4/2' },
      { kind: 'time', value: '15:00', was: '오후 3시' },
    ])
  })

  it('leaves out what can be read in more than one way', () => {
    expect(written('03/04/2027, 2시, 1:30, 27/3/13')).toEqual([])
    expect(written('27. 3. 13.')).toEqual([
      { kind: 'date', value: '2027-03-13', monthDay: '03-13', was: '27. 3. 13.' },
    ])
  })

  it('leaves out addresses, paths and numbers that are no values', () => {
    expect(
      written('https://example.com/2027-03-13, 자료/2027-03-13/a.docx, 192.168.3.13, 5:80, 12명'),
    ).toEqual([])
  })

  it('does not take the number of a section for a date', () => {
    expect(written('11.2.6의 지시기, 10.10.20')).toEqual([])
    expect(written('26.05.29.')).toHaveLength(1)
  })

  it('leaves out amounts whose size it cannot tell', () => {
    expect(written('US$ 2 million, $3M, 1 250 €, 5.000 €, ¥125万, ￦5 USD')).toEqual([])
    expect(written('$1,250 CAD')).toEqual([
      { kind: 'amount', value: 1250, currency: 'CAD', was: '$1,250 CAD' },
    ])
  })

  it('gives a cell that is only a number without a currency', () => {
    expect(written(' 1,250,000 ')).toEqual([{ kind: 'amount', value: 1_250_000, was: '1,250,000' }])
    expect(written('1,250,000 이하')).toEqual([])
    expect(written('12')).toEqual([])
  })

  it('tells yen from yuan by the letters around it', () => {
    expect(written('参加費は¥1,250です')[0]).toMatchObject({ currency: 'JPY' })
    expect(written('费用为¥1,250')[0]).toMatchObject({ currency: 'CNY' })
    expect(written('회비 ¥1,250')[0]).toMatchObject({ currency: 'JPY' })
  })
})

describe('parseShared', () => {
  it.each([
    ['2027-03-21', '2027-03-21'],
    [' 2027-3-21 ', '2027-03-21'],
    ['2027. 3. 21.(일)', '2027-03-21'],
    ['2027년 3월 21일', '2027-03-21'],
    ['March 21, 2027', '2027-03-21'],
    ['21. März 2027', '2027-03-21'],
    ['21/03/2027', '2027-03-21'],
    ['2028-02-29', '2028-02-29'],
    ['27. 3. 21.', '2027-03-21'],
  ])('a date: %j', (raw, value) => {
    expect(parseShared('date', raw)).toEqual({ value })
  })

  it.each([
    '',
    '3월 21일',
    '2027-02-29',
    '2027-13-01',
    '03/04/2027',
    '27/3/21',
    '2027-03-21, 2027-03-22',
    '다음 주 토요일',
    '14:00',
  ])('no date: %j', (raw) => {
    expect(parseShared('date', raw)).toBeNull()
  })

  it.each([
    ['13:30', '13:30'],
    ['9:00', '09:00'],
    ['09:05', '09:05'],
    ['오후 1시 30분', '13:30'],
    ['13시', '13:00'],
    ['1:30 PM', '13:30'],
    ['00:00', '00:00'],
  ])('a time: %j', (raw, value) => {
    expect(parseShared('time', raw)).toEqual({ value })
  })

  it.each(['', '24:00', '2시', '13:60', '1시간', '오후', '13:30~14:00', '2027-03-13'])(
    'no time: %j',
    (raw) => {
      expect(parseShared('time', raw)).toBeNull()
    },
  )

  it.each([
    ['1,180,000', undefined, 1_180_000, 'KRW'],
    ['1180000', 'KRW', 1_180_000, 'KRW'],
    ['1180000', 'USD', 1_180_000, 'USD'],
    ['1,180', 'usd', 1180, 'USD'],
    ['118만', undefined, 1_180_000, 'KRW'],
    ['118만 원', undefined, 1_180_000, 'KRW'],
    ['1억 2,000만원', undefined, 120_000_000, 'KRW'],
    ['일백십팔만원', undefined, 1_180_000, 'KRW'],
    ['1250.00', 'EUR', 1250, 'EUR'],
    // what the person wrote says more than what the picker was left at
    ['$1,250', 'KRW', 1250, 'USD'],
    ['1,250 EUR', undefined, 1250, 'EUR'],
  ])('an amount: %j in %s', (raw, currency, value, expected) => {
    expect(parseShared('amount', raw, currency)).toEqual({ value, currency: expected })
  })

  it.each([
    ['', undefined],
    ['0', undefined],
    ['-5', undefined],
    ['1,250.5', 'USD'],
    ['1,25', undefined],
    ['1000', 'WON'],
    ['1000', '원'],
    ['열두 개', undefined],
    ['1,000원 2,000원', undefined],
    ['99999999999999999999', undefined],
  ])('no amount: %j in %s', (raw, currency) => {
    expect(parseShared('amount', raw, currency)).toBeNull()
  })

  it('a text: one line of up to 200 characters, its blanks made plain', () => {
    expect(parseShared('text', '  시민회관\u00a02층  대강당 ')).toEqual({
      value: '시민회관 2층 대강당',
    })
    expect(parseShared('text', '가'.repeat(200))).toEqual({ value: '가'.repeat(200) })
    expect(parseShared('text', '가'.repeat(201))).toBeNull()
    expect(parseShared('text', '   ')).toBeNull()
    expect(parseShared('text', '한 줄\n두 줄')).toBeNull()
    expect(parseShared('text', '종\u0007소리')).toBeNull()
  })
})

describe('sameValue', () => {
  it('compares meanings', () => {
    expect(sameValue('date', { value: '2027-03-13' }, { value: '2027-03-13' })).toBe(true)
    expect(sameValue('date', { value: '2027-03-13' }, { value: '2027-03-21' })).toBe(false)
    expect(sameValue('time', { value: '09:00' }, { value: '09:00' })).toBe(true)
    expect(sameValue('text', { value: '시민회관 2층' }, { value: '시민회관\u00a0 2층' })).toBe(true)
    expect(sameValue('text', { value: 'Hall' }, { value: 'hall' })).toBe(false)
  })

  it('takes an amount without a currency for won', () => {
    expect(sameValue('amount', { value: 5000 }, { value: 5000, currency: 'KRW' })).toBe(true)
    expect(sameValue('amount', { value: 5000 }, { value: 5000, currency: 'USD' })).toBe(false)
  })

  it('tells two texts apart by their short forms where both have one', () => {
    const hall = { value: '시민회관 2층 대강당' }
    expect(sameValue('text', hall, { ...hall, short: '시민회관' })).toBe(true)
    expect(sameValue('text', { ...hall, short: '대강당' }, { ...hall, short: '시민회관' })).toBe(
      false,
    )
  })
})

describe('sayValue', () => {
  it('says a value the way Korean writes it', () => {
    expect(sayValue('date', { value: '2027-03-21' }, 'ko')).toBe('2027년 3월 21일(일)')
    expect(sayValue('time', { value: '14:00' }, 'ko')).toBe('오후 2시')
    expect(sayValue('time', { value: '13:30' }, 'ko')).toBe('오후 1시 30분')
    expect(sayValue('time', { value: '00:05' }, 'ko')).toBe('오전 0시 5분')
    expect(sayValue('amount', { value: 1_180_000, currency: 'KRW' }, 'ko')).toBe('1,180,000원')
    expect(sayValue('amount', { value: 1_180_000 }, 'ko')).toBe('1,180,000원')
    expect(sayValue('text', { value: '시민회관 2층', short: '시민회관' }, 'ko')).toBe(
      '시민회관 2층',
    )
  })

  it('says it in the language of the screen', () => {
    expect(sayValue('date', { value: '2027-03-21' }, 'en')).toBe('Sun, March 21, 2027')
    expect(sayValue('time', { value: '13:30' }, 'de')).toBe('13:30')
    expect(sayValue('amount', { value: 1180, currency: 'USD' }, 'en')).toBe('$1,180')
    expect(sayValue('amount', { value: 1_180_000, currency: 'KRW' }, 'en')).toBe('₩1,180,000')
  })

  it.each(LANGS)('has a date, a time and an amount to show in %s', (lang) => {
    for (const said of [
      sayValue('date', { value: '2027-03-21' }, lang),
      sayValue('time', { value: '13:30' }, lang),
      sayValue('amount', { value: 1_180_000, currency: 'KRW' }, lang),
    ])
      expect(said).toMatch(/\d/)
  })
})

describe('writeLike', () => {
  const was = { value: '2027-03-13' }
  const now = { value: '2027-03-21' }

  it('writes a value the way one place writes it', () => {
    expect(writeLike('3. 13.(토)', 'date', was, now)).toEqual({ text: '3. 21.(일)', exact: true })
    expect(writeLike('오후 2시', 'time', { value: '14:00' }, { value: '13:30' })).toEqual({
      text: '오후 1시 30분',
      exact: true,
    })
    const [total, lowered] = [{ value: 1_250_000 }, { value: 1_180_000 }]
    expect(writeLike('금 일백이십오만원정', 'amount', total, lowered)).toEqual({
      text: '금 일백일십팔만원정',
      exact: true,
    })
    expect(writeLike('시민회관은', 'text', { value: '시민회관' }, { value: '문화센터' })).toEqual({
      text: '문화센터는',
      exact: true,
    })
  })

  it('says when the amount does not come out even', () => {
    expect(writeLike('125만 원', 'amount', { value: 1250000 }, { value: 1183450 })).toEqual({
      text: '1,183,450원',
      exact: false,
    })
  })

  it('leaves a text that already holds the new value', () => {
    expect(writeLike('3월 21일', 'date', was, now)).toEqual({ text: '3월 21일', exact: true })
  })

  it('writes a notation it does not know plainly', () => {
    expect(writeLike('3월중순(13일)', 'date', was, now)).toEqual({
      text: '2027-03-21',
      exact: false,
    })
    expect(writeLike('약 125만', 'amount', { value: 1250000 }, { value: 1180000 })).toEqual({
      text: '1,180,000원',
      exact: false,
    })
  })
})
