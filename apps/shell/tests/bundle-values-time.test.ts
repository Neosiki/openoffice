import { describe, expect, it } from 'vitest'
import { findPlaces } from '../src/main/projects/bundle/values'
import type { SharedValue } from '../src/main/projects/bundle/values/types'

/** Times: the notations a document uses, read as one time of the day and written the same way */

function time(value: string, ...was: string[]): SharedValue {
  return { id: 'start', kind: 'time', value, was: was.map((old) => ({ value: old })) }
}

const seen = (text: string, ...shared: SharedValue[]) =>
  findPlaces(text, shared).map((place) => ({
    was: place.was,
    now: place.now,
    tier: place.tier,
    ...(place.reason && { reason: place.reason }),
  }))

const sure = (was: string, now: string) => ({ was, now, tier: 'sure' })
const check = (was: string, now: string, reason: string) => ({ was, now, tier: 'check', reason })

const EARLIER = time('13:30', '14:00')

describe('times: the notations of a document', () => {
  it.each([
    ['오후 2시', '오후 1시 30분'],
    ['오후 2시 00분', '오후 1시 30분'],
    ['오후 2:00', '오후 1:30'],
    ['14시', '13시 30분'],
    ['14시 00분', '13시 30분'],
    ['14:00', '13:30'],
    ['14 : 00', '13 : 30'],
    ['2 PM', '1:30 PM'],
    ['2:00 p.m.', '1:30 p.m.'],
    ['2pm', '1:30pm'],
  ])('%s → %s', (before, after) => {
    const text = `(시작 ${before}, 2층)`
    expect(findPlaces(text, [EARLIER])).toEqual([
      {
        sharedId: 'start',
        start: 4,
        end: 4 + before.length,
        was: before,
        now: after,
        held: '14:00',
        tier: 'sure',
        current: false,
      },
    ])
    expect(findPlaces(`(시작 ${after}, 2층)`, [EARLIER])).toEqual([
      expect.objectContaining({ was: after, now: '', tier: 'sure', current: true }),
    ])
  })

  it.each([
    ['오후 1시 30분', '오후 2시'],
    ['오후 1:30', '오후 2:00'],
    ['13시 30분', '14시'],
    ['13:30', '14:00'],
    ['13 : 30', '14 : 00'],
    ['1:30 PM', '2:00 PM'],
    ['1:30 p.m.', '2:00 p.m.'],
    ['1:30pm', '2:00pm'],
  ])('to the full hour: %s → %s', (before, after) => {
    expect(seen(before, time('14:00', '13:30'))).toEqual([sure(before, after)])
  })

  it.each([
    ['낮 12시', '12:00', '13:30', '낮 1시 30분'],
    ['낮 12시', '12:00', '10:00', '오전 10시'],
    ['저녁 7시', '19:00', '18:00', '저녁 6시'],
    ['저녁 7시', '19:00', '13:30', '오후 1시 30분'],
    ['밤 10시 30분', '22:30', '23:00', '밤 11시'],
    ['밤 10시 30분', '22:30', '19:00', '오후 7시'],
    ['아침 9시', '09:00', '08:30', '아침 8시 30분'],
    ['아침 9시', '09:00', '10:00', '오전 10시'],
    ['새벽 5시', '05:00', '04:30', '새벽 4시 30분'],
    ['새벽 5시', '05:00', '06:00', '오전 6시'],
    ['밤 12시', '00:00', '23:00', '밤 11시'],
  ])('%s at %s, now %s → %s', (before, was, now, after) => {
    expect(seen(before, time(now, was))).toEqual([sure(before, after)])
  })

  it.each([
    ['오후 2시', '14:00', '09:00', '오전 9시'],
    ['오후 2시 00분', '14:00', '15:00', '오후 3시 00분'],
    ['오후2시', '14:00', '13:30', '오후1시30분'],
    ['오후 2시 반', '14:30', '15:30', '오후 3시 반'],
    ['오후 2시 반', '14:30', '15:45', '오후 3시 45분'],
    ['오후 2시 반', '14:30', '15:00', '오후 3시'],
    ['오후 2시 05분', '14:05', '15:07', '오후 3시 07분'],
    ['오후 02:00', '14:00', '15:00', '오후 03:00'],
    ['14:00', '14:00', '09:00', '09:00'],
    ['09:00', '09:00', '14:30', '14:30'],
    ['14시', '14:00', '09:00', '9시'],
    ['09시', '09:00', '08:00', '08시'],
    ['14시30분', '14:30', '15:10', '15시10분'],
    ['오후 14:00', '14:00', '13:30', '오후 13:30'],
    ['PM 2:00', '14:00', '09:30', 'AM 9:30'],
    ['2 PM', '14:00', '09:00', '9 AM'],
    ['2 pm', '14:00', '09:00', '9 am'],
    ['12 PM', '12:00', '00:30', '12:30 AM'],
    ['12:30 AM', '00:30', '12:00', '12:00 PM'],
    ['오전 0시', '00:00', '01:00', '오전 1시'],
    ['１４：００', '14:00', '13:30', '１３：３０'],
    ['午後2時', '14:00', '09:30', '午前9時30分'],
    ['14時30分', '14:30', '15:00', '15時'],
    ['下午2点', '14:00', '15:30', '下午3点30分'],
    // midnight is hour 0 in these languages, and 12 where the clock has twelve hours
    ['오후 2시', '14:00', '00:05', '오전 0시 5분'],
    ['下午2:00', '14:00', '00:05', '上午0:05'],
    ['2:00 PM', '14:00', '00:05', '12:05 AM'],
    ['2:00 CH', '14:00', '00:05', '12:05 SA'],
    ['2:00 م', '14:00', '00:05', '12:05 ص'],
  ])('keeps the zeros, the blanks and the words: %s (%s → %s) → %s', (before, was, now, after) => {
    expect(seen(before, time(now, was))).toEqual([sure(before, after)])
  })

  it('tells the minutes of a time from a length of time after it', () => {
    const half = time('15:30', '14:30')
    expect(seen('오후 2시 30분 간담회', half)).toEqual([sure('오후 2시 30분', '오후 3시 30분')])
    expect(seen('오후 2시 30분 간담회', EARLIER)).toEqual([])
    for (const text of ['오후 2시 30분간', '오후 2시, 30분 간격으로', '오후 2시 30분 동안']) {
      expect(seen(text, EARLIER)).toEqual([sure('오후 2시', '오후 1시 30분')])
      expect(seen(text, half)).toEqual([])
    }
  })

  it('fits the particle after it to the new last sound', () => {
    expect(seen('오후 2시로 바꿈', EARLIER)).toEqual([sure('오후 2시로', '오후 1시 30분으로')])
    expect(seen('13시 30분을', time('14:00', '13:30'))).toEqual([sure('13시 30분을', '14시를')])
    expect(seen('오후 2시에', EARLIER)).toEqual([sure('오후 2시', '오후 1시 30분')])
  })

  it('finds a time right beside a date', () => {
    const text = '2027. 3. 13.(토) 14:00~17:00'
    const date: SharedValue = {
      id: 'day',
      kind: 'date',
      value: '2027-03-21',
      was: [{ value: '2027-03-13' }],
    }
    expect(seen(text, date, EARLIER)).toEqual([
      sure('2027. 3. 13.(토)', '2027. 3. 21.(일)'),
      sure('14:00', '13:30'),
    ])
  })
})

describe('times: places to check', () => {
  it.each([
    ['2시', '14:00', '13:30', '1시 30분'],
    ['2시', '02:00', '03:00', '3시'],
    ['9시 30분', '09:30', '10:00', '10시'],
    ['12시', '12:00', '13:00', '13시'],
    ['1:30', '13:30', '14:00', '2:00'],
    ['1:30', '01:30', '02:00', '2:00'],
    ['9:00', '09:00', '14:00', '14:00'],
  ])('without a word for the half of the day: %s at %s, now %s', (before, was, now, after) => {
    expect(seen(before, time(now, was))).toEqual([check(before, after, 'no-meridiem')])
  })

  it.each([
    ['14:00~17:00', '14:00', '13:30', '13:30'],
    ['14:00~17:00', '17:00', '18:00', '18:00'],
    ['오후 2시~5시', '14:00', '13:30', '오후 1시 30분'],
    ['오후 2시 ~ 오후 5시', '17:00', '18:00', '오후 6시'],
    ['14:00부터 17:00까지', '14:00', '13:30', '13:30'],
    ['14:00~', '14:00', '18:00', '18:00'],
    ['3. 13.(토) 14:00 ~ 3. 14.(일) 12:00', '14:00', '15:00', '15:00'],
    ['2 PM to 5 PM', '14:00', '13:30', '1:30 PM'],
  ])('a period that still runs forward is sure: %s, %s → %s', (text, was, now, after) => {
    expect(seen(text, time(now, was))).toEqual([
      expect.objectContaining({ now: after, tier: 'sure' }),
    ])
  })

  it.each([
    ['14:00~17:00', '14:00', '18:00'],
    ['14:00~17:00', '17:00', '13:00'],
    ['14:00 ~ 행사 종료', '14:00', '13:30'],
    ['14~17시', '17:00', '18:00'],
    // "5시" would read as five in the morning beside "오전 3시"
    ['오후 2시~5시', '14:00', '03:00'],
  ])('a period that would run backwards, or cannot be read: %s, %s → %s', (text, was, now) => {
    expect(seen(text, time(now, was))).toEqual([
      expect.objectContaining({ tier: 'check', reason: 'range' }),
    ])
  })
})

describe('times: what is not the value', () => {
  it.each([
    '2시간',
    '14시간',
    '5:80',
    '1:45',
    '114:00',
    '14:000',
    '14:00:35',
    '14:0',
    '오전 2시',
    '2 AM',
    '제14시리즈',
    '14.00',
    'https://example.com/14:00',
  ])('%s is not 14:00', (text) => {
    expect(findPlaces(text, [EARLIER])).toEqual([])
  })

  it.each(['24:00', '25:00', '24시', '5:80'])('%s is no time of the day', (text) => {
    expect(findPlaces(text, [time('01:00', '00:00', '05:00')])).toEqual([])
  })
})
