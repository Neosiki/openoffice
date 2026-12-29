import { describe, expect, it } from 'vitest'
import { findPlaces } from '../src/main/projects/bundle/values'
import type { SharedValue } from '../src/main/projects/bundle/values/types'

/** Whose place it is: old values, and shared items that hold or held the same value */

function day(id: string, value: string, ...was: string[]): SharedValue {
  return { id, kind: 'date', value, was: was.map((old) => ({ value: old })) }
}

const seen = (text: string, ...shared: SharedValue[]) =>
  findPlaces(text, shared).map(({ sharedId, was, now, tier, reason, others, current }) => ({
    id: sharedId,
    was,
    now,
    tier,
    ...(reason && { reason }),
    ...(others && { others }),
    current,
  }))

describe('old values', () => {
  it('looks for every one of them (A → B → C)', () => {
    const event = day('event', '2027-03-28', '2027-03-21', '2027-03-13')
    expect(seen('3월 13일, 3월 21일, 3월 28일', event)).toEqual([
      { id: 'event', was: '3월 13일', now: '3월 28일', tier: 'sure', current: false },
      { id: 'event', was: '3월 21일', now: '3월 28일', tier: 'sure', current: false },
      { id: 'event', was: '3월 28일', now: '', tier: 'sure', current: true },
    ])
  })

  it('says which value of the item each place holds', () => {
    const held = (text: string, ...shared: SharedValue[]) =>
      findPlaces(text, shared).map((place) => place.held)
    const event = day('event', '2027-03-28', '2027-03-21', '2026-03-13')
    // the whole value, also where the text leaves out the year or has another notation
    expect(held('3월 13일, 3/21(일), 3월 28일', event)).toEqual([
      '2026-03-13',
      '2027-03-21',
      '2027-03-28',
    ])
    const total: SharedValue = {
      id: 'total',
      kind: 'amount',
      value: 1_180_000,
      was: [{ value: 1_250_000 }],
    }
    expect(held('125만 원, 1,180,000원', total)).toEqual([1_250_000, 1_180_000])
    const start: SharedValue = { id: 's', kind: 'time', value: '13:30', was: [{ value: '14:00' }] }
    expect(held('오후 2시', start)).toEqual(['14:00'])
    // a short form stands for its text
    const hall: SharedValue = {
      id: 'hall',
      kind: 'text',
      value: '문화센터 3층 회의실',
      short: '문화센터',
      was: [{ value: '시민회관 2층 대강당', short: '시민회관' }],
    }
    expect(held('시민회관은 멀고 문화센터는 가깝다', hall)).toEqual([
      '시민회관 2층 대강당',
      '문화센터 3층 회의실',
    ])
    // each of two items its own
    expect(held('3월 13일', day('a', '2027-03-13'), event)).toEqual(['2027-03-13', '2026-03-13'])
  })

  it('holds the current value again after going back (A → B → A)', () => {
    expect(seen('3월 13일, 3월 21일', day('event', '2027-03-13', '2027-03-21'))).toEqual([
      { id: 'event', was: '3월 13일', now: '', tier: 'sure', current: true },
      { id: 'event', was: '3월 21일', now: '3월 13일', tier: 'sure', current: false },
    ])
  })

  it('moved to the same day of another year: only what tells them apart is old', () => {
    const yearly = day('event', '2027-03-13', '2026-03-13')
    expect(seen('3월 13일, 3월 13일(금)', yearly)).toEqual([
      { id: 'event', was: '3월 13일', now: '', tier: 'sure', current: true },
      { id: 'event', was: '3월 13일(금)', now: '3월 13일(토)', tier: 'sure', current: false },
    ])
    expect(seen('2026. 3. 13.(금)', yearly)).toEqual([
      {
        id: 'event',
        was: '2026. 3. 13.(금)',
        now: '2027. 3. 13.(토)',
        tier: 'sure',
        current: false,
      },
    ])
  })
})

describe('two items with one value', () => {
  const contract = day('contract', '2027-03-13')

  it('both hold it now: the place counts for both', () => {
    expect(seen('3월 13일', contract, day('start', '2027-03-13'))).toEqual([
      { id: 'contract', was: '3월 13일', now: '', tier: 'sure', current: true },
      { id: 'start', was: '3월 13일', now: '', tier: 'sure', current: true },
    ])
  })

  it('one of them changed: the place may be the other one', () => {
    const start = day('start', '2027-03-21', '2027-03-13')
    expect(seen('3월 13일(토)', contract, start)).toEqual([
      { id: 'contract', was: '3월 13일(토)', now: '', tier: 'sure', current: true },
      {
        id: 'start',
        was: '3월 13일(토)',
        now: '3월 21일(일)',
        tier: 'check',
        reason: 'same-as-other',
        others: ['contract'],
        current: false,
      },
    ])
  })

  it('both changed: only one of them can take the place', () => {
    const signed = day('contract', '2027-03-20', '2027-03-13')
    const start = day('start', '2027-03-21', '2027-03-13')
    expect(seen('3월 13일', signed, start)).toEqual([
      {
        id: 'contract',
        was: '3월 13일',
        now: '3월 20일',
        tier: 'check',
        reason: 'two-items',
        others: ['start'],
        current: false,
      },
      {
        id: 'start',
        was: '3월 13일',
        now: '3월 21일',
        tier: 'check',
        reason: 'two-items',
        others: ['contract'],
        current: false,
      },
    ])
  })

  it('both changed to the same value: one sure place that stands for both', () => {
    const signed = day('contract', '2027-03-21', '2027-03-13')
    const start = day('start', '2027-03-21', '2027-03-13')
    expect(seen('3월 13일', signed, start)).toEqual([
      {
        id: 'contract',
        was: '3월 13일',
        now: '3월 21일',
        tier: 'sure',
        others: ['start'],
        current: false,
      },
    ])
  })

  it('three of them: the place is one of each item it can belong to', () => {
    const [signed, start, report] = ['2027-03-21', '2027-03-21', '2027-03-22'].map((now, i) =>
      day(['signed', 'start', 'report'][i]!, now, '2027-03-13'),
    ) as [SharedValue, SharedValue, SharedValue]
    const whose = (...shared: SharedValue[]) =>
      seen('3월 13일', ...shared).map(({ id, reason, others }) => [id, reason, others])
    expect(whose(contract, signed, start)).toEqual([
      ['contract', undefined, undefined],
      ['signed', 'same-as-other', ['contract']],
      ['start', 'same-as-other', ['contract']],
    ])
    expect(whose(signed, start, report)).toEqual([
      ['signed', 'two-items', ['start', 'report']],
      ['start', 'two-items', ['signed', 'report']],
      ['report', 'two-items', ['signed', 'start']],
    ])
  })

  it('tells them apart by the year or the weekday where one is written', () => {
    const deadline = day('deadline', '2026-03-20')
    const event = day('event', '2027-03-27', '2027-03-20')
    // no year: it can be either
    expect(seen('3월 20일', deadline, event).map((place) => [place.id, place.reason])).toEqual([
      ['deadline', undefined],
      ['event', 'same-as-other'],
    ])
    // the 20th was a Saturday in 2027 only
    expect(seen('3월 20일(토)', deadline, event)).toEqual([
      { id: 'event', was: '3월 20일(토)', now: '3월 27일(토)', tier: 'sure', current: false },
    ])
    expect(seen('2027. 3. 20.', deadline, event).map((place) => place.id)).toEqual(['event'])
  })

  it('says the same of amounts, times and texts', () => {
    const items: SharedValue[] = [
      { id: 'a', kind: 'amount', value: 500_000, was: [] },
      { id: 'b', kind: 'amount', value: 700_000, was: [{ value: 500_000 }] },
      { id: 'c', kind: 'time', value: '09:00', was: [] },
      { id: 'd', kind: 'time', value: '10:00', was: [{ value: '09:00' }] },
      { id: 'e', kind: 'text', value: '시민회관', was: [] },
      { id: 'f', kind: 'text', value: '문화센터', was: [{ value: '시민회관' }] },
    ]
    const places = seen('50만 원, 09:00, 시민회관은', ...items)
    expect(places.map((place) => [place.id, place.now, place.reason, place.others])).toEqual([
      ['a', '', undefined, undefined],
      ['b', '70만 원', 'same-as-other', ['a']],
      ['c', '', undefined, undefined],
      ['d', '10:00', 'same-as-other', ['c']],
      ['e', '', undefined, undefined],
      ['f', '문화센터는', 'same-as-other', ['e']],
    ])
  })

  it('two texts that took one place cover the same characters, the particle too', () => {
    const items: SharedValue[] = [
      { id: 'a', kind: 'text', value: '문화센터', was: [{ value: '시민회관' }] },
      { id: 'b', kind: 'text', value: '예술회관', was: [{ value: '시민회관' }] },
    ]
    expect(findPlaces('시민회관은 넓다', items)).toEqual([
      expect.objectContaining({ sharedId: 'a', start: 0, end: 5, now: '문화센터는' }),
      expect.objectContaining({ sharedId: 'b', start: 0, end: 5, now: '예술회관은' }),
    ])
  })
})

describe('places that overlap', () => {
  it('the longest wins', () => {
    const event = day('event', '2027-03-21', '2027-03-13')
    const title: SharedValue = {
      id: 'title',
      kind: 'text',
      value: '가을 걷기 대회',
      was: [{ value: '3월 13일 걷기 대회' }],
    }
    expect(seen('3월 13일 걷기 대회, 3월 13일', event, title)).toEqual([
      {
        id: 'title',
        was: '3월 13일 걷기 대회',
        now: '가을 걷기 대회',
        tier: 'sure',
        current: false,
      },
      { id: 'event', was: '3월 13일', now: '3월 21일', tier: 'sure', current: false },
    ])
  })

  it('gives the places in the order of the text, and none for a text without any', () => {
    const items: SharedValue[] = [
      { id: 'place', kind: 'text', value: '문화센터', was: [{ value: '시민회관' }] },
      { id: 'total', kind: 'amount', value: 1_180_000, was: [{ value: 1_250_000 }] },
      { id: 'start', kind: 'time', value: '13:30', was: [{ value: '14:00' }] },
      day('event', '2027-03-21', '2027-03-13'),
    ]
    const text = '2027. 3. 13.(토) 14:00, 시민회관, 총 125만 원'
    expect(findPlaces(text, items).map((place) => place.sharedId)).toEqual([
      'event',
      'start',
      'place',
      'total',
    ])
    expect(findPlaces('', items)).toEqual([])
    expect(findPlaces('아무 값도 없는 글', items)).toEqual([])
    expect(findPlaces(text, [])).toEqual([])
  })

  it('leaves out a value it cannot read instead of failing', () => {
    const broken: SharedValue[] = [
      { id: 'a', kind: 'date', value: '2027-02-31', was: [{ value: 'soon' }] },
      { id: 'b', kind: 'time', value: 1400, was: [{ value: '99:99' }] },
      { id: 'c', kind: 'amount', value: 'many', was: [{ value: -5 }] },
      { id: 'd', kind: 'text', value: '', was: [{ value: '' }] },
    ]
    expect(findPlaces('2027. 2. 31., 14:00, 5원', broken)).toEqual([])
  })
})
