import { describe, expect, it } from 'vitest'
import { findNear, findPlaces } from '../src/main/projects/bundle/values'
import type { SharedValue } from '../src/main/projects/bundle/values/types'

/** Texts that may hold an old value in a notation the finder does not know: shown, never changed */

const EVENT: SharedValue = {
  id: 'event',
  kind: 'date',
  value: '2027-03-21',
  was: [{ value: '2027-03-13' }],
}
const START: SharedValue = { id: 'start', kind: 'time', value: '13:30', was: [{ value: '14:00' }] }
const TOTAL: SharedValue = {
  id: 'total',
  kind: 'amount',
  value: 1_180_000,
  was: [{ value: 1_250_000 }],
}

const near = (text: string, ...shared: SharedValue[]) =>
  findNear(text, shared, findPlaces(text, shared)).map((found) => {
    expect(found.text).toBe(text.slice(found.start, found.end))
    return [found.sharedId, found.text]
  })

describe('near misses of a date', () => {
  it.each([
    ['3월중순(13일)', '3월중순(13일)'],
    ['봄 행사는 3월 13·14일에 연다', '3월 13·14일'],
    ['13일(3월)에 만난다', '13일(3월)'],
    ['3월 12~13일', '3월 12~13일'],
    ['3월 셋째 주 토요일(13일)', '3월 셋째 주 토요일(13일)'],
    ['3월 13(토)', '3월 13(토)'],
    ['배포일 3.13', '3.13'],
    ['3-13', '3-13'],
    ['20270313', '20270313'],
    ['du 13 au 15 mars 2027', '13 au 15 mars'],
    ['March the 13th', 'March the 13th'],
    ['13.03.27', '13.03.27'],
  ])('%s', (text, expected) => {
    expect(near(text, EVENT)).toEqual([['event', expected]])
  })

  it.each([
    ['3. 12.(금)~13.(토)', '13.(토)'],
    ['2027. 3. 12.(금) ~ 13.(토)', '13.(토)'],
    ['3월 12일(금)~13일(토)', '13일(토)'],
    ['3월 12일부터 13일까지', '13일'],
    ['3. 11.(목), 12.(금), 13.(토)', '13.(토)'],
    ['March 12 and 13', '13'],
    ['March 12–13, 2027', '13'],
  ])('the day after a date, which has the month: %s', (text, expected) => {
    expect(near(text, EVENT)).toEqual([['event', expected]])
  })

  it.each([
    '2026. 3. 12.(목) ~ 13.(금)',
    '4. 12.(월)~13.(화)',
    '3. 12.(금) ~ 13:00',
    '3. 12.(금), 13명',
    '3월 12일 ~ 4월 13일',
    '3월 12일, 13시',
  ])('no such day: %s', (text) => {
    expect(near(text, EVENT)).toEqual([])
  })

  it.each([
    '3월 13일',
    '2026년 3월 13일',
    '2026년 3월중순(13일)',
    '3월에는 13명이 왔다',
    '3월 14·15일',
    '4월 13·14일',
    '13일(4월)',
    '20260313',
    'https://example.com/3.13/map',
    '아무 값도 없는 글',
  ])('is quiet about %s', (text) => {
    expect(near(text, EVENT)).toEqual([])
  })

  it('looks for the old values only, and never where a place was found', () => {
    expect(near('3월 21·22일', EVENT)).toEqual([])
    expect(near('3월 13일, 3월 13·14일', EVENT)).toEqual([['event', '3월 13·14일']])
    // the same day of another year is not what changed
    const yearly: SharedValue = { ...EVENT, value: '2028-03-13' }
    expect(near('3월 13·14일', yearly)).toEqual([])
  })

  it('names an item once for one text, however many of its old values fit', () => {
    const twice: SharedValue = { ...EVENT, was: [{ value: '2027-03-13' }, { value: '2026-03-13' }] }
    expect(near('3월 13·14일', twice)).toEqual([['event', '3월 13·14일']])
  })
})

describe('near misses of a time', () => {
  it.each([
    ['14h00', '14h00'],
    ['ab 14.00 Uhr', '14.00'],
    ['14 Uhr', '14 Uhr'],
    ['14:00:00', '14:00:00'],
    ['14~17시', '14~17시'],
  ])('%s', (text, expected) => {
    expect(near(text, START)).toEqual([['start', expected]])
  })

  it.each(['14:00', '14:30', '14명 00', '2시간', '14.05', '114.00', '오후 2시 정각'])(
    'is quiet about %s',
    (text) => {
      expect(near(text, START)).toEqual([])
    },
  )

  it('reads the hour in Korean words', () => {
    const half: SharedValue = { ...START, was: [{ value: '14:30' }] }
    expect(near('오후 두 시에 모여', START)).toEqual([['start', '두 시']])
    expect(near('낮 두시부터', START)).toEqual([['start', '두시']])
    expect(near('오후 두 시 반', half)).toEqual([['start', '두 시 반']])
    expect(near('오후 두 시 30분', half)).toEqual([['start', '두 시 30분']])
    for (const text of ['두 시간', '두 시기', '열두 시', '모두 시작', '두 시 반'])
      expect(near(text, START)).toEqual([])
  })

  it('reads the hour of the twelve-hour clock as well', () => {
    const half: SharedValue = { ...START, was: [{ value: '14:30' }] }
    expect(near('2h30', half)).toEqual([['start', '2h30']])
    expect(near('2.30pm', half)).toEqual([['start', '2.30']])
  })
})

describe('near misses of an amount', () => {
  it.each([
    ['약 125만', '125만'],
    ['예산 1.25M', '1.25'],
    ['1 250 000', '1 250 000'],
    ['1.250.000', '1.250.000'],
    ['표의 값 1,250 (단위: 천원)', '1,250'],
    ['총 1,250,000 이내', '1,250,000'],
    ['125만여 원', '125만'],
    ['1,250,000 won', '1,250,000'],
    ['¥125万', '125'],
    ['$1.25 million', '1.25'],
    // a cell of a table in units of ten thousand
    ['125', '125'],
  ])('%s', (text, expected) => {
    expect(near(text, TOTAL)).toEqual([['total', expected]])
  })

  it('finds a rounded amount with at least three of its first digits', () => {
    const odd: SharedValue = { ...TOTAL, was: [{ value: 1_183_450 }] }
    expect(near('약 118만', odd)).toEqual([['total', '118만']])
    expect(near('약 118.3만', odd)).toEqual([['total', '118.3만']])
    expect(near('약 12만', odd)).toEqual([])
  })

  it.each([
    '1,250,000원',
    '$1,250,000',
    '12.5만',
    '125만 원',
    '1,250명',
    '125쪽',
    '125㎡',
    '02-1250-0000',
    '1,259',
    '12,534',
  ])('is quiet about %s', (text) => {
    expect(near(text, TOTAL)).toEqual([])
  })
})

it('has no near misses for texts', () => {
  const hall: SharedValue = {
    id: 'a',
    kind: 'text',
    value: '문화센터',
    was: [{ value: '시민회관' }],
  }
  expect(near('시민 회관', hall)).toEqual([])
})
