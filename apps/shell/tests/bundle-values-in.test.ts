/** Every date, time and amount of one document, and what it is called there */
import { describe, expect, it } from 'vitest'
import type { TextUnit } from '../src/main/projects/bundle/files/types'
import { valuesIn } from '../src/main/projects/bundle/values-in'
import { typedCell, units } from './helpers/bundle-reader'

const namesIn = (...given: Parameters<typeof units>) =>
  valuesIn(units(...given)).values.map(({ value, monthDay, names }) => [
    value ?? monthDay,
    names.map(({ name }) => name),
  ])

describe('the values of a document', () => {
  it('are counted by what they mean, with the first sentence that holds one', () => {
    const { values } = valuesIn(
      units('모임은 2027년 3월 13일(토)이다', '2027-03-13', '3월 13일(토)', '3/13(토)', '3월 13일'),
    )
    expect(values).toEqual([
      {
        kind: 'date',
        value: '2027-03-13',
        monthDay: '03-13',
        weekday: 6,
        places: 2,
        names: [{ name: '모임', count: 1 }],
        example: { before: '모임은 ', hit: '2027년 3월 13일(토)', after: '이다' },
      },
      expect.objectContaining({ value: null, monthDay: '03-13', weekday: 6, places: 2 }),
      expect.objectContaining({ value: null, monthDay: '03-13', places: 1 }),
    ])
    expect(values[2]).not.toHaveProperty('weekday')
  })

  it('tell amounts of two currencies apart, and one without a currency', () => {
    const { values } = valuesIn(units('$1,250', '1,250원', '1,250'))
    expect(values.map(({ value, currency }) => [value, currency])).toEqual([
      [1250, 'USD'],
      [1250, 'KRW'],
      [1250, undefined],
    ])
  })

  it('take in date and time cells, and no plain numbers', () => {
    const { values } = valuesIn(
      units(
        typedCell('B1', 'date', '2027-03-13', { rowLabel: '행사' }),
        typedCell('C1', 'datetime', '2027-03-13 14:00', { rowLabel: '행사' }),
        typedCell('D1', 'time', '14:00:30'),
        typedCell('E1', 'number', 1_250_000),
      ),
    )
    expect(values.map(({ kind, value, places, names }) => [kind, value, places, names])).toEqual([
      ['date', '2027-03-13', 2, [{ name: '행사', count: 2 }]],
      ['time', '14:00', 1, [{ name: '행사', count: 1 }]],
    ])
  })

  it('leave out what programs read and what follows the calendar', () => {
    const only = (manual: TextUnit['manual']) =>
      valuesIn(units({ text: '2027-03-13', editable: false, manual })).values.length
    expect([only('code'), only('auto-date'), only('format'), only('formula')]).toEqual([0, 0, 1, 1])
  })
})

describe('the name of a value', () => {
  it('is the heading before it on its line', () => {
    expect(
      namesIn(
        '1. 일시: 2027. 3. 13.(토) 14:00',
        '공사 기간: 2027. 5. 10.(월) ~ 2027. 6. 18.(금)',
        '- **총 예산**: 1,250,000원',
        '금액:30,000원',
      ),
    ).toEqual([
      ['2027-03-13', ['일시']],
      ['14:00', ['일시']],
      ['2027-05-10', ['공사 기간']],
      ['2027-06-18', ['공사 기간']],
      [1_250_000, ['총 예산']],
      [30_000, ['금액']],
    ])
  })

  it('is no heading that speaks of something else', () => {
    expect(
      namesIn(
        '장소: 시민회관, 참가비 30,000원',
        '참고: 작년과 같다. 회비는 50,000원',
        '시작 09:00~18:00',
      ),
    ).toEqual([
      [30_000, ['참가비']],
      [50_000, ['회비']],
      ['09:00', ['시작']],
      ['18:00', ['시작']],
    ])
  })

  it('is the first cell of its row next, unless that is a value too', () => {
    expect(
      namesIn(
        { text: '운영비 1,250,000원', rowLabel: '합계\n(부가세 포함)' },
        { text: '행사 30,000원', rowLabel: '3월 13일' },
        { text: '비고: 50,000원', rowLabel: '식비' },
        '| 날짜 | 2027-03-13 |',
      ),
    ).toEqual([
      [1_250_000, ['합계 (부가세 포함)']],
      [30_000, ['행사']],
      [50_000, ['비고']],
      ['2027-03-13', ['날짜']],
    ])
  })

  it('is the word right before it last, without its particle', () => {
    expect(
      namesIn(
        '총예산이 1,250,000원이다',
        '다음 회의는 2027년 4월 14일이다',
        '회의 2027년 4월 15일',
        '2027년 5월 10일부터 2027년 6월 18일까지',
        'The budget is $900 and the deposit (€700)',
        '금 3,000원',
      ),
    ).toEqual([
      [1_250_000, ['총예산']],
      ['2027-04-14', ['회의']],
      ['2027-04-15', ['회의']],
      ['2027-05-10', []],
      ['2027-06-18', []],
      [900, []],
      [700, ['deposit']],
      [3_000, []],
    ])
  })
})

describe('the lines of a document', () => {
  it('are the longer ones, once each and whatever their blanks', () => {
    const { lines } = valuesIn(
      units('다섯 글자', '여섯 글자다', '여섯  글자다 ', '첫째 줄이 있고\n둘째 줄이 있다'),
    )
    expect(lines).toHaveLength(3)
    expect(new Set(lines).size).toBe(3)
    expect(lines.every((line) => /^[0-9a-f]{16}$/.test(line))).toBe(true)
  })
})
