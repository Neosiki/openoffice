import { LANGS, type Lang } from '@genoffice/i18n'
import { describe, expect, it } from 'vitest'
import { findPlaces } from '../src/main/projects/bundle/values'
import type { FoundPlace, SharedValue } from '../src/main/projects/bundle/values/types'

/** Dates: every notation is found by meaning and written again in the notation of its place */

/** One shared date: its value now, then the old ones, newest first */
function day(value: string, ...was: string[]): SharedValue {
  return { id: 'day', kind: 'date', value, was: was.map((old) => ({ value: old })) }
}

/** 2027-03-13 is a Saturday, 2027-03-21 a Sunday */
const MOVED = day('2027-03-21', '2027-03-13')
const MOVED_BACK = day('2027-03-13', '2027-03-21')

function rewritten(text: string, places: readonly FoundPlace[]): string {
  let out = ''
  let at = 0
  for (const place of places) {
    out += text.slice(at, place.start) + (place.current ? place.was : place.now)
    at = place.end
  }
  return out + text.slice(at)
}

/** The text after the offered places were taken */
const aligned = (text: string, ...shared: SharedValue[]) =>
  rewritten(text, findPlaces(text, shared))

/** What a place is, without where it is */
const seen = (text: string, ...shared: SharedValue[]) =>
  findPlaces(text, shared).map((place) => ({
    was: place.was,
    now: place.now,
    tier: place.tier,
    ...(place.reason && { reason: place.reason }),
  }))

const sure = (was: string, now: string) => ({ was, now, tier: 'sure' })
const check = (was: string, now: string, reason: string) => ({ was, now, tier: 'check', reason })

const KOREAN: [string, string][] = [
  ['2027년 3월 13일(토)', '2027년 3월 21일(일)'],
  ['2027년3월13일 토요일', '2027년3월21일 일요일'],
  ['3월 13일', '3월 21일'],
  ['3월 13일(토)', '3월 21일(일)'],
  ['2027. 3. 13.(토)', '2027. 3. 21.(일)'],
  ['2027.3.13', '2027.3.21'],
  ['2027.03.13.', '2027.03.21.'],
  ['’27. 3. 13.(토)', '’27. 3. 21.(일)'],
  ["'27.3.13", "'27.3.21"],
  ['‘27.03.13.', '‘27.03.21.'],
  ['3. 13.(토)', '3. 21.(일)'],
  ['3.13(토)', '3.21(일)'],
  ['3/13(토)', '3/21(일)'],
  ['2027-03-13', '2027-03-21'],
  ['2027/03/13', '2027/03/21'],
  ['2027-3-13', '2027-3-21'],
]
const WESTERN: [string, string][] = [
  ['March 13, 2027', 'March 21, 2027'],
  ['Mar 13, 2027', 'Mar 21, 2027'],
  ['13 March 2027', '21 March 2027'],
  ['Saturday, March 13', 'Sunday, March 21'],
  ['March 13th', 'March 21st'],
  ['13. März 2027', '21. März 2027'],
  ['13 mars 2027', '21 mars 2027'],
  ['13 de marzo de 2027', '21 de marzo de 2027'],
]

describe('dates: the notations of a document', () => {
  it.each([...KOREAN, ...WESTERN])('%s ↔ %s', (before, after) => {
    const around = (date: string) => `(${date}, 2층)`
    expect(findPlaces(around(before), [MOVED])).toEqual([
      {
        sharedId: 'day',
        start: 1,
        end: 1 + before.length,
        was: before,
        now: after,
        held: '2027-03-13',
        tier: 'sure',
        current: false,
      },
    ])
    expect(seen(around(after), MOVED_BACK)).toEqual([sure(after, before)])
    // where the value is already the current one there is nothing to write
    expect(findPlaces(around(after), [MOVED])).toEqual([
      expect.objectContaining({ was: after, now: '', tier: 'sure', current: true }),
    ])
  })

  it.each([
    ['행사는 2027년 3월 13일(토)에 연다.', '행사는 2027년 3월 21일(일)에 연다.'],
    ['일시: 2027. 3. 13.(토) 14:00~17:00', '일시: 2027. 3. 21.(일) 14:00~17:00'],
    ['3월 13일은 쉽니다', '3월 21일은 쉽니다'],
    ['접수는 3. 13.(토)까지', '접수는 3. 21.(일)까지'],
    ['We meet on March 13 in the hall.', 'We meet on March 21 in the hall.'],
    ['공고(2027-03-13)와 계약(2027.3.13.)', '공고(2027-03-21)와 계약(2027.3.21.)'],
    ['3월 13일 간담회', '3월 21일 간담회'],
    ['2027년 3월 13일 간부 회의', '2027년 3월 21일 간부 회의'],
    // the marks of a text file around a value
    ['**3월 13일**(토)에', '**3월 21일**(일)에'],
    ['3월 13일*(토)', '3월 21일*(일)'],
    ['2027. 3. 13. **토요일**', '2027. 3. 21. **일요일**'],
  ])('leaves the sentence around it alone: %s', (before, after) => {
    const places = findPlaces(before, [MOVED])
    expect(places.every((place) => place.tier === 'sure')).toBe(true)
    expect(rewritten(before, places)).toBe(after)
  })
})

describe('dates: zeros are kept where they were written', () => {
  it.each([
    ['2027년 3월 13일(토)', '2027년 3월 5일(금)'],
    ['2027년 03월 13일', '2027년 03월 05일'],
    ['2027. 3. 13.(토)', '2027. 3. 5.(금)'],
    ['2027.03.13.', '2027.03.05.'],
    ['2027.3.13', '2027.3.5'],
    ['’27. 3. 13.(토)', '’27. 3. 5.(금)'],
    ['3.13(토)', '3.5(금)'],
    ['03.13(토)', '03.05(금)'],
    ['3/13(토)', '3/5(금)'],
    ['2027-03-13', '2027-03-05'],
    ['2027-3-13', '2027-3-5'],
    ['2027/03/13', '2027/03/05'],
    ['March 13, 2027', 'March 5, 2027'],
    ['March 13th', 'March 5th'],
    ['13. März 2027', '5. März 2027'],
  ])('%s ↔ %s', (two, one) => {
    expect(seen(two, day('2027-03-05', '2027-03-13'))).toEqual([sure(two, one)])
    expect(seen(one, day('2027-03-13', '2027-03-05'))).toEqual([sure(one, two)])
  })

  it.each([
    ['2027. 3. 13.(토)', '2027. 10. 5.(화)'],
    ['2027.03.13.', '2027.10.05.'],
    ['3월 13일(토)', '10월 5일(화)'],
    ['3.13(토)', '10.5(화)'],
    ['2027-03-13', '2027-10-05'],
    ['Saturday, March 13', 'Tuesday, October 5'],
    ['Mar 13, 2027', 'Oct 5, 2027'],
    ['Mar. 13, 2027', 'Oct. 5, 2027'],
    ['MARCH 13, 2027', 'OCTOBER 5, 2027'],
    ['13. März 2027', '5. Oktober 2027'],
    ['13 mars 2027', '5 octobre 2027'],
    ['13 de marzo de 2027', '5 de octubre de 2027'],
    ['13 марта 2027', '5 октября 2027'],
    ['13 marca 2027', '5 października 2027'],
    ['13. března 2027', '5. října 2027'],
    ['13 Mart 2027 Cumartesi', '5 Ekim 2027 Salı'],
  ])('into another month and back: %s ↔ %s', (march, october) => {
    expect(seen(march, day('2027-10-05', '2027-03-13'))).toEqual([sure(march, october)])
    expect(seen(october, day('2027-03-13', '2027-10-05'))).toEqual([sure(october, march)])
  })

  it.each([
    ['2027. 12. 30.(목)', '2028. 1. 5.(수)'],
    ['’27. 12. 30.(목)', '’28. 1. 5.(수)'],
    ['12월 30일(목)', '1월 5일(수)'],
    ['2027-12-30', '2028-01-05'],
    ['Dec 30, 2027', 'Jan 5, 2028'],
  ])('over the turn of the year: %s → %s', (before, after) => {
    expect(seen(before, day('2028-01-05', '2027-12-30'))).toEqual([sure(before, after)])
  })

  it('takes the zeros of the other dates of the paragraph when its own numbers do not tell', () => {
    const moved = day('2027-03-05', '2027-10-13')
    expect(aligned('2027.10.13., 2027.11.05.', moved)).toBe('2027.03.05., 2027.11.05.')
    expect(aligned('2027.10.13., 2027.11.5.', moved)).toBe('2027.3.5., 2027.11.5.')
  })
})

describe('dates: other spellings of the same notations', () => {
  it.each([
    ['2027년 3월 13일（토）', '2027년 3월 21일（일）'],
    ['3월 13일 (토요일)', '3월 21일 (일요일)'],
    ['3월 13일[토]', '3월 21일[일]'],
    ['3월 13일(토, 오후 2시)', '3월 21일(일, 오후 2시)'],
    ['토요일(3월 13일)', '일요일(3월 21일)'],
    ['토(3/13)', '일(3/21)'],
    ['토요일인 3월 13일', '일요일인 3월 21일'],
    ['3월 13일은 토요일', '3월 21일은 일요일'],
    ['2027. 3월 13일', '2027. 3월 21일'],
    ['’27년 3월 13일', '’27년 3월 21일'],
    ['2027년\u00a03월\u00a013일', '2027년\u00a03월\u00a021일'],
    ['2027.　3.　13.', '2027.　3.　21.'],
    ['２０２７．３．１３．', '２０２７．３．２１．'],
    ['2027年3月13日（土）', '2027年3月21日（日）'],
    ['3月13日土曜日', '3月21日日曜日'],
    ['2027年3月13日星期六', '2027年3月21日星期日'],
    ['3月13日（周六）', '3月21日（周日）'],
    ['3月13日(六)', '3月21日(日)'],
    ['13.03.2027', '21.03.2027'],
    ['13-03-2027', '21-03-2027'],
    ['Sat, 13 March 2027', 'Sun, 21 March 2027'],
    ['Samstag, 13. März 2027', 'Sonntag, 21. März 2027'],
    ['Samstag, den 13. März 2027', 'Sonntag, den 21. März 2027'],
    ['Sa., 13.03.2027', 'So., 21.03.2027'],
    ['Thứ 7, 13 tháng 3, 2027', 'CN, 21 tháng 3, 2027'],
    ['March 13 (Sat)', 'March 21 (Sun)'],
    ['the 13th of March', 'the 21st of March'],
    ['13-Mar-2027', '21-Mar-2027'],
    ['2027-03-13 (SAT)', '2027-03-21 (SUN)'],
    ['2027-03-13T14:00', '2027-03-21T14:00'],
  ])('%s → %s', (before, after) => {
    const places = findPlaces(before, [MOVED])
    expect(places).toHaveLength(1)
    expect(places[0]).toMatchObject({ tier: 'sure', current: false })
    expect(rewritten(before, places)).toBe(after)
  })

  it('reads a weekday two languages share as the one that day is', () => {
    const [saturday, sunday] = [day('2027-03-21', '2027-03-13'), day('2027-03-13', '2027-03-21')]
    // Saturday in Czech, Sunday in German
    expect(seen('13.03.2027 (SO)', saturday)).toEqual([sure('13.03.2027 (SO)', '21.03.2027 (NE)')])
    expect(seen('21.03.2027 (SO)', sunday)).toEqual([sure('21.03.2027 (SO)', '13.03.2027 (SA)')])
  })

  it('writes the first of the month as French does', () => {
    expect(seen('1er mars 2027', day('2027-04-13', '2027-03-01'))).toEqual([
      sure('1er mars 2027', '13 avril 2027'),
    ])
    expect(seen('13 avril 2027', day('2027-03-01', '2027-04-13'))).toEqual([
      sure('13 avril 2027', '1er mars 2027'),
    ])
  })
})

describe('dates in the languages of the app', () => {
  /** Words that tell apart two languages that share the names of a month or a weekday */
  const LEAD: Partial<Record<Lang, string>> = {
    ms: 'Tarikh: ',
    id: 'Tanggal: ',
    es: 'Se celebra el ',
    pt: 'Dia ',
  }
  const utc = (month: number, date: number) => new Date(Date.UTC(2027, month, date))
  const iso = (date: Date) => date.toISOString().slice(0, 10)

  it.each(LANGS)('%s: weekday, day, month and year, any month into any other', (lang) => {
    const full = new Intl.DateTimeFormat(lang, { dateStyle: 'full', timeZone: 'UTC' })
    for (let month = 0; month < 12; month++) {
      const from = utc(month, 13 + (month % 7))
      // two digits on both sides: some languages pad a single one here, some do not
      const to = utc((month + 5) % 12, 10 + ((month * 7) % 18))
      const text = (LEAD[lang] ?? '') + full.format(from)
      const places = findPlaces(text, [day(iso(to), iso(from))])
      expect(places, text).toHaveLength(1)
      expect(places[0]!.tier, text).toBe('sure')
      expect(rewritten(text, places)).toBe((LEAD[lang] ?? '') + full.format(to))
    }
  })

  it.each(LANGS)('%s: the shorter form', (lang) => {
    const medium = new Intl.DateTimeFormat(lang, { dateStyle: 'medium', timeZone: 'UTC' })
    const text = medium.format(utc(2, 13))
    const places = findPlaces(text, [MOVED])
    expect(places, text).toHaveLength(1)
    expect(rewritten(text, places)).toBe(medium.format(utc(2, 21)))
  })
})

describe('dates: places to check', () => {
  it.each(['작년', '지난해', '재작년', '내년', '전년'])('%s before it', (word) => {
    expect(seen(`${word} 3월 13일`, MOVED)).toEqual([
      check('3월 13일', '3월 21일', 'other-year-word'),
    ])
  })

  it('looks for those words in the 14 characters before the value', () => {
    expect(seen(`작년${'가'.repeat(11)} 3월 13일`, MOVED)[0]!.tier).toBe('check')
    expect(seen(`작년${'가'.repeat(12)} 3월 13일`, MOVED)[0]!.tier).toBe('sure')
  })

  it.each([
    '2026년 결과를 보고 3월 13일에 다시 모인다',
    '2026학년도에는 없던 3월 13일 행사',
    '3월 13일(토) 행사는 2026. 3. 14.(토) 행사와 같다',
    'After 2026 we meet on 3월 13일',
  ])('another year in the paragraph and none here: %s', (text) => {
    expect(seen(text, MOVED)).toEqual([
      expect.objectContaining({ tier: 'check', reason: 'other-year-nearby' }),
    ])
  })

  it('is sure when the paragraph names only the year of the value', () => {
    expect(seen('2027학년도 3월 13일', MOVED)).toEqual([sure('3월 13일', '3월 21일')])
    expect(seen('참가자 2026명, 3월 13일', MOVED)[0]!.tier).toBe('sure')
  })

  it('checks a place without a year when the year itself moves on', () => {
    const moved = day('2028-01-05', '2027-12-30')
    expect(seen('2027년 사업은 12월 30일에 끝난다', moved)).toEqual([
      check('12월 30일', '1월 5일', 'other-year-nearby'),
    ])
    // here the only other mention of the year is rewritten too
    expect(seen('2027년 12월 30일(12월 30일 접수)', moved).map((place) => place.tier)).toEqual([
      'sure',
      'sure',
    ])
  })

  it.each([
    ['27. 3. 13.', '27. 3. 21.', 'two-digit-year'],
    ['27.3.13', '27.3.21', 'two-digit-year'],
    ['27년 3월 13일', '27년 3월 21일', 'two-digit-year'],
    ['3/13', '3/21', 'no-weekday'],
    ['3.13.', '3.21.', 'no-weekday'],
    ['3. 13.', '3. 21.', 'no-weekday'],
    ['3월 13일(금)', '3월 21일(일)', 'wrong-weekday'],
    ['2027. 3. 13.(금)', '2027. 3. 21.(일)', 'wrong-weekday'],
    ['Friday, March 13', 'Sunday, March 21', 'wrong-weekday'],
  ])('%s → %s (%s)', (before, after, reason) => {
    expect(seen(before, MOVED)).toEqual([check(before, after, reason)])
  })

  it.each([
    '3월 13일(토·일)',
    '3월 13일(토, 일)',
    '3월 13일(놀토)',
    '3월 13일(둘째 토요일)',
    '3월 13일(공휴일)',
    'lördag 13 mars 2027',
    '13 mars 2027 (lördag)',
  ])('a weekday it cannot write anew stays as it is: %s', (text) => {
    const places = findPlaces(text, [MOVED])
    expect(places).toHaveLength(1)
    expect(places[0]).toMatchObject({ tier: 'check', reason: 'unknown-weekday' })
    expect(rewritten(text, places)).toBe(text.replace('13', '21'))
  })

  it('does not take any word in brackets for a weekday', () => {
    expect(seen('3월 13일(예정)', MOVED)).toEqual([sure('3월 13일', '3월 21일')])
    expect(seen('3월 13일 일정, 3월 13일 토론회', MOVED).map((place) => place.now)).toEqual([
      '3월 21일',
      '3월 21일',
    ])
    expect(aligned('매주 토요일, 3월 13일부터', MOVED)).toBe('매주 토요일, 3월 21일부터')
  })

  it('reads a day and a month in either order, and checks when the order cannot be told', () => {
    expect(seen('03/04/2027', day('2027-03-21', '2027-03-04'))).toEqual([
      check('03/04/2027', '03/21/2027', 'day-month-order'),
    ])
    expect(seen('03/04/2027', day('2027-04-21', '2027-04-03'))).toEqual([
      check('03/04/2027', '21/04/2027', 'day-month-order'),
    ])
    expect(seen('13/03/2027', MOVED)).toEqual([sure('13/03/2027', '21/03/2027')])
    expect(seen('03/13/2027', MOVED)).toEqual([sure('03/13/2027', '03/21/2027')])
    expect(seen('13/03/2027', day('2027-10-05', '2027-03-13'))).toEqual([
      sure('13/03/2027', '05/10/2027'),
    ])
    // with dots the day always comes first
    expect(seen('03.04.2027', day('2027-04-21', '2027-04-03'))).toEqual([
      sure('03.04.2027', '21.04.2027'),
    ])
    expect(seen('03.04.2027', day('2027-03-21', '2027-03-04'))).toEqual([])
  })
})

describe('dates: periods', () => {
  it.each([
    ['5. 10.(월) ~ 6. 18.(금)', '2027-05-10', '2027-05-12', '5. 12.(수) ~ 6. 18.(금)'],
    ['5. 10.(월) ~ 6. 18.(금)', '2027-06-18', '2027-06-25', '5. 10.(월) ~ 6. 25.(금)'],
    ['2027. 5. 10. ~ 2027. 6. 18.', '2027-06-18', '2027-06-25', '2027. 5. 10. ~ 2027. 6. 25.'],
    ['5월 10일부터 6월 18일까지', '2027-05-10', '2027-05-12', '5월 12일부터 6월 18일까지'],
    ['12. 20.(월) ~ 1. 5.(수)', '2027-12-20', '2027-12-27', '12. 27.(월) ~ 1. 5.(수)'],
    ['12. 20.(월) ~ 1. 5.(수)', '2028-01-05', '2028-01-07', '12. 20.(월) ~ 1. 7.(금)'],
    ['~ 3. 13.(토)', '2027-03-13', '2027-03-21', '~ 3. 21.(일)'],
    ['접수기간: ~3. 13.(토)', '2027-03-13', '2027-03-21', '접수기간: ~3. 21.(일)'],
    ['3. 13.(토) ~', '2027-03-13', '2027-03-21', '3. 21.(일) ~'],
    ['3월 13일부터 3일간', '2027-03-13', '2027-03-21', '3월 21일부터 3일간'],
    ['3월 13일부터 신청하세요', '2027-03-13', '2027-03-21', '3월 21일부터 신청하세요'],
    ['3월 13일(토) - 시민회관', '2027-03-13', '2027-03-21', '3월 21일(일) - 시민회관'],
    ['3. 13.(토) 14:00 ~ 17:00', '2027-03-13', '2027-03-21', '3. 21.(일) 14:00 ~ 17:00'],
    ['March 10 – March 13, 2027', '2027-03-13', '2027-03-21', 'March 10 – March 21, 2027'],
  ])('is sure while the period still runs forward: %s', (text, was, now, after) => {
    const places = findPlaces(text, [day(now, was)])
    expect(places.map((place) => place.tier)).toEqual(['sure'])
    expect(rewritten(text, places)).toBe(after)
  })

  it.each([
    ['5. 10.(월) ~ 6. 18.(금)', '2027-05-10', '2027-07-01'],
    ['5. 10.(월) ~ 6. 18.(금)', '2027-06-18', '2027-05-01'],
    ['12. 20.(월) ~ 1. 5.(수)', '2027-12-20', '2028-01-10'],
    ['2027. 3. 13.(토) 14:00 ~ 2027. 3. 14.(일) 12:00', '2027-03-13', '2027-03-21'],
    ['3. 13.(토)~14.(일)', '2027-03-13', '2027-03-14'],
    ['3월 13일부터 14일까지', '2027-03-13', '2027-03-14'],
    ['3월 13일~15일', '2027-03-13', '2027-03-14'],
    ['3월 13일부터 공사 종료일까지', '2027-03-13', '2027-03-14'],
    ['공고일 ~ 3. 13.(토)', '2027-03-13', '2027-03-21'],
    ['March 13–15, 2027', '2027-03-13', '2027-03-14'],
    ['10-13 March 2027', '2027-03-13', '2027-03-14'],
    ['du 10 au 13 mars 2027', '2027-03-13', '2027-03-14'],
  ])('is to be checked when it would run backwards or cannot be read: %s', (text, was, now) => {
    expect(seen(text, day(now, was))).toEqual([
      expect.objectContaining({ tier: 'check', reason: 'range' }),
    ])
  })

  it('looks at both ends together when both move', () => {
    const start: SharedValue = { ...day('2027-03-27', '2027-03-13'), id: 'start' }
    const end: SharedValue = { ...day('2027-03-28', '2027-03-14'), id: 'end' }
    const text = '3. 13.(토) ~ 3. 14.(일)'
    const places = findPlaces(text, [start, end])
    expect(places.map((place) => [place.sharedId, place.tier])).toEqual([
      ['start', 'sure'],
      ['end', 'sure'],
    ])
    expect(rewritten(text, places)).toBe('3. 27.(토) ~ 3. 28.(일)')
    // the other end stays where it is when it is only a place to check
    expect(findPlaces('3. 13.(토) ~ 3. 14.', [start, end])[0]).toMatchObject({ reason: 'range' })
  })

  it.each([
    '3월 13일, 14일',
    '2027년 3월 13일과 14일',
    '3. 13.(토), 14.(일)',
    '2027. 3. 13.(토)·14.(일)',
    '3/13(토), 14(일)',
    'March 13 and 14',
    'March 13th, 14th and 15th, 2027',
    '12 and 13 March 2027',
    '12. und 13. März 2027',
    'le 12 et 13 mars',
  ])('checks a date whose month moves away from another day of it: %s', (text) => {
    expect(seen(text, day('2027-04-03', '2027-03-13'))).toEqual([
      expect.objectContaining({ tier: 'check', reason: 'range' }),
    ])
    expect(seen(text, MOVED)[0]!.tier).toBe('sure')
  })

  it.each([
    '3월 13일, 14명',
    '3월 13일, 14:00',
    '3월 13일과 4월 14일',
    'March 13, 14:00',
    'March 13 and April 14',
    'in 2 rooms on 13 March 2027',
  ])('a number beside a date that is no day of that month: %s', (text) => {
    expect(seen(text, day('2027-04-03', '2027-03-13'))[0]!.tier).toBe('sure')
  })
})

describe('dates: what is not the value', () => {
  it.each([
    '2026년 3월 13일',
    '2026. 3. 13.(금)',
    '’26. 3. 13.',
    '26. 3. 13.',
    'March 13, 2026',
    '13. März 2026',
    '918년 3월 13일',
    '3월 14일',
    '13월 13일',
    '3월 130일',
    '3월 13일간의 여행',
    '3월 13일 동안',
    '3月13日間',
    '2027. 3. 131.',
    '3.13',
    '3.13%',
    '버전 3.13.2',
    '1.3.13',
    'v27.3.13',
    '192.168.3.13',
    '10.3.13.5',
    '02-313-1313',
    '010-2027-0313',
    '제2027-3-13호',
    '12027-03-13',
    '2027-03-13-001',
    '1/3/13/27',
    '쪽 3-13',
    'March 2027',
    'Mar 13:30',
  ])('%s', (text) => {
    expect(findPlaces(text, [MOVED])).toEqual([])
  })

  it.each([
    ['2027-09-01', 'USB 케이블 1 SET, 1 set'],
    ['2027-01-02', '2 LED 조명'],
    ['2027-12-01', '1. Pro*C 사용법'],
    ['2027-05-13', 'Of the 20 invited, 13 may attend'],
    ['2027-03-03', '3 Mac'],
    ['2027-01-02', 'SunOS 4.1 / 2.5'],
    ['2027-05-01', 'Solaris 2.5.1 / 2.6'],
  ])('a word or a number that only looks like %s: %s', (value, text) => {
    expect(findPlaces(text, [day('2027-06-30', value)])).toEqual([])
  })

  it('reads two digits of a year as the nearer century', () => {
    expect(seen('’96. 5. 25.', day('1996-06-01', '1996-05-25'))).toEqual([
      sure('’96. 5. 25.', '’96. 6. 1.'),
    ])
    expect(findPlaces('’96. 5. 25.', [day('2096-06-01', '2096-05-25')])).toEqual([])
  })

  it.each([
    'https://example.com/2027-03-13/notice',
    'https://example.com/event?day=2027-03-13&room=2',
    'www.example.com/2027/03/13',
    'plan-2027-03-13@example.com',
    'C:\\자료\\2027-03-13\\안내문.docx',
    'C:\\자료\\봄 행사\\3월 13일 안내문.hwp',
    '\\\\server\\share\\2027-03-13\\plan.txt',
    '/home/user/2027-03-13/plan.txt',
    '자료/2027-03-13/안내문.hwp',
    '안내문_2027-03-13.docx',
  ])('inside an address or a path: %s', (text) => {
    expect(findPlaces(text, [MOVED])).toEqual([])
    expect(findPlaces(`붙임: ${text} 1부`, [MOVED])).toEqual([])
  })

  it('counts a value beside an address', () => {
    expect(seen('https://example.com (2027-03-13 기준)', MOVED)).toHaveLength(1)
    expect(seen('me@example.com, 3월 13일', MOVED)).toHaveLength(1)
    expect(seen('3/13(토) https://example.com/3/13', MOVED)).toHaveLength(1)
  })
})
