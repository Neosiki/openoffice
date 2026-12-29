import { describe, expect, it } from 'vitest'
import { findPlaces } from '../src/main/projects/bundle/values'
import type { HeldValue, SharedValue } from '../src/main/projects/bundle/values/types'

/** Amounts: a whole number and its currency, in the unit and the numerals of each place */

const won = (value: number): HeldValue => ({ value, currency: 'KRW' })
const usd = (value: number): HeldValue => ({ value, currency: 'USD' })

function total(now: HeldValue, ...was: HeldValue[]): SharedValue {
  return { id: 'total', kind: 'amount', ...now, was }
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

const LOWERED = total(won(1_180_000), won(1_250_000))
const RAISED = total(won(1_250_000), won(1_180_000))

describe('amounts: the notations of a document', () => {
  it.each([
    ['1,250,000원', '1,180,000원'],
    ['1250000원', '1180000원'],
    ['₩1,250,000', '₩1,180,000'],
    ['￦1,250,000', '￦1,180,000'],
    ['125만 원', '118만 원'],
    ['125만원', '118만원'],
    ['일백이십오만원', '일백일십팔만원'],
    ['1,250,000 원', '1,180,000 원'],
    ['KRW 1,250,000', 'KRW 1,180,000'],
    ['1,250,000 KRW', '1,180,000 KRW'],
    ['1,250천원', '1,180천원'],
    ['1.25백만원', '1.18백만원'],
    ['１，２５０，０００원', '１，１８０，０００원'],
    ['1，250，000원', '1，180，000원'],
  ])('%s ↔ %s', (before, after) => {
    const around = (amount: string) => `총 ${amount}이다`
    expect(findPlaces(around(before), [LOWERED])).toEqual([
      {
        sharedId: 'total',
        start: 2,
        end: 2 + before.length,
        was: before,
        now: after,
        held: 1_250_000,
        tier: 'sure',
        current: false,
      },
    ])
    expect(seen(around(after), RAISED)).toEqual([sure(after, before)])
  })

  it.each([
    ['12.5만원', 125_000, 118_000, '11.8만원'],
    ['12.5만원', 125_000, 130_000, '13만원'],
    ['12억 3,456만 원', 1_234_560_000, 1_180_000_000, '11억 8,000만 원'],
    ['12억 3,456만 원', 1_234_560_000, 1_200_000_000, '12억 원'],
    ['12억 3,456만 원', 1_234_560_000, 98_760_000, '9,876만 원'],
    ['12억 3,456만 7,890원', 1_234_567_890, 1_300_000_500, '13억 500원'],
    ['17조1260억원', 17_126_000_000_000, 5_109_000_000_000, '5조1090억원'],
    ['1억2천만원', 120_000_000, 118_000_000, '1억1천8백만원'],
    ['1억2천만원', 120_000_000, 200_000_000, '2억원'],
    ['3억5천만 원', 350_000_000, 90_000_000, '9천만 원'],
    ['125만 5천원', 1_255_000, 1_183_000, '118만 3천원'],
    ['29억원', 2_900_000_000, 3_100_000_000, '31억원'],
    ['29억원', 2_900_000_000, 2_950_000_000, '29.5억원'],
    ['1.6조원', 1_600_000_000_000, 1_800_000_000_000, '1.8조원'],
    ['7.5억 원', 750_000_000, 800_000_000, '8억 원'],
    ['8천만원', 80_000_000, 90_000_000, '9천만원'],
    ['8천만원', 80_000_000, 75_000_000, '7천5백만원'],
    ['8천만원', 80_000_000, 120_000_000, '1억2천만원'],
    ['844백만원', 844_000_000, 900_000_000, '900백만원'],
    ['340천원', 340_000, 1_180_000, '1,180천원'],
    ['340천원', 340_000, 350_500, '350.5천원'],
    ['5천원', 5_000, 12_000, '1만2천원'],
    ['500원', 500, 1_200, '1,200원'],
    ['금 일백이십오만원정', 1_250_000, 1_180_000, '금 일백일십팔만원정'],
    ['일금 일백이십오만원정', 1_250_000, 1_183_450, '일금 일백일십팔만삼천사백오십원정'],
    ['금이백구십이만원', 2_920_000, 3_100_000, '금삼백일십만원'],
    ['금 일억 이천만 원정', 120_000_000, 135_000_000, '금 일억 삼천오백만 원정'],
    ['금백십만원', 1_100_000, 1_110_000, '금백십일만원'],
  ])('%s: %i → %i = %s', (before, was, now, after) => {
    const places = findPlaces(before, [total(won(now), won(was))])
    expect(places).toHaveLength(1)
    expect(places[0]).toMatchObject({ tier: 'sure', current: false })
    const { start, end } = places[0]!
    expect(before.slice(0, start) + places[0]!.now + before.slice(end)).toBe(after)
  })

  it.each([
    ['$1,250', '$1,180'],
    ['US$1,250.00', 'US$1,180.00'],
    ['1,250 USD', '1,180 USD'],
    ['USD 1,250', 'USD 1,180'],
    ['1,250달러', '1,180달러'],
  ])('dollars: %s → %s', (before, after) => {
    expect(seen(before, total(usd(1180), usd(1250)))).toEqual([sure(before, after)])
  })

  it('euros: €1,250', () => {
    const eur = (value: number): HeldValue => ({ value, currency: 'EUR' })
    expect(seen('€1,250', total(eur(1180), eur(1250)))).toEqual([sure('€1,250', '€1,180')])
  })

  it('finds the figure and the amount in words of a contract', () => {
    expect(seen('￦1,250,000원(금 일백이십오만원정)', LOWERED)).toEqual([
      sure('￦1,250,000원', '￦1,180,000원'),
      sure('일백이십오만원', '일백일십팔만원'),
    ])
  })

  it('reads a value without a currency as won', () => {
    const plain: SharedValue = {
      id: 'a',
      kind: 'amount',
      value: 1180000,
      was: [{ value: 1250000 }],
    }
    expect(seen('125만 원', plain)).toEqual([sure('125만 원', '118만 원')])
  })

  it('writes the new currency where the currency changed', () => {
    const changed = total(won(1_180_000), usd(1250))
    expect(seen('$1,250', changed)).toEqual([sure('$1,250', '₩1,180,000')])
    expect(seen('1,250 USD', changed)).toEqual([sure('1,250 USD', '1,180,000 KRW')])
    expect(seen('125만 원', total(usd(1180), won(1_250_000)))[0]!.now).toBe('1,180달러')
    expect(seen('125만 원을 낸다', total(usd(1180), won(1_250_000)))[0]!.now).toBe('1,180달러를')
  })
})

describe('amounts: places to check', () => {
  it.each([
    ['125만 원', 1_250_000, 1_183_450, '1,183,450원'],
    ['125만원', 1_250_000, 1_183_450, '1,183,450원'],
    ['29억원', 2_900_000_000, 3_045_000_000, '30억 4,500만원'],
    ['29억 원', 2_900_000_000, 3_045_000_000, '30억 4,500만 원'],
    ['1.6조원', 1_600_000_000_000, 1_650_000_000_000, '1조 6,500억원'],
    ['12억 3,456만 원', 1_234_560_000, 1_180_000_500, '1,180,000,500원'],
    ['12.5만원', 125_000, 118_350, '118,350원'],
  ])('%s does not come out even: %i → %i = %s', (before, was, now, after) => {
    expect(seen(before, total(won(now), won(was)))).toEqual([check(before, after, 'inexact')])
  })

  it.each([
    ['7-10만 원', 100_000, 120_000, '10만 원', '12만 원'],
    ['100만원~125만원', 1_250_000, 1_300_000, '125만원', '130만원'],
    ['125만원~200만원', 1_250_000, 1_300_000, '125만원', '130만원'],
    ['5천만 ~ 3억 원', 300_000_000, 400_000_000, '3억 원', '4억 원'],
  ])('one side of a range: %s', (text, was, now, before, after) => {
    expect(seen(text, total(won(now), won(was)))).toEqual([check(before, after, 'range')])
  })

  it('a list dash is not a range', () => {
    expect(seen('- 1,250,000원 - 3명', LOWERED)[0]!.tier).toBe('sure')
  })

  it.each([
    ['1,250,000', '1,180,000'],
    ['  1,250,000 ', '1,180,000'],
    ['1250000', '1180000'],
  ])('a cell or a paragraph that is only the number: %j', (text, after) => {
    expect(seen(text, LOWERED)).toEqual([check(text.trim(), after, 'bare-number')])
  })
})

describe('amounts: what is not the value', () => {
  it.each([
    '1,250,001원',
    '11,250,000원',
    '1,250,000.5원',
    '1,250,000달러',
    '$1,250,000',
    '1,250,000 USD',
    '1,250,000명',
    '1,250,000㎡',
    '총 1,250,000 이하',
    '125만 명',
    '125만',
    '1,25만원',
    '△1,250,000원',
    '1.250.000원',
    '제125만원칙',
    'https://example.com/?won=1,250,000원',
  ])('%s', (text) => {
    expect(findPlaces(text, [LOWERED])).toEqual([])
  })

  it('compares the currency as well', () => {
    const both = [
      { ...total(won(1180), won(1250)), id: 'won' },
      { ...total(usd(1300), usd(1250)), id: 'usd' },
    ]
    const places = findPlaces('1,250원, $1,250, ¥1,250, HK$1,250', both)
    expect(places.map((place) => [place.sharedId, place.now])).toEqual([
      ['won', '1,180원'],
      ['usd', '$1,300'],
    ])
  })

  it('takes the currency both signs of an amount can mean', () => {
    const canadian = total({ value: 1300, currency: 'CAD' }, { value: 1250, currency: 'CAD' })
    expect(seen('$1,250 CAD', canadian)).toEqual([sure('$1,250 CAD', '$1,300 CAD')])
    expect(findPlaces('$1,250 CAD', [total(usd(1300), usd(1250))])).toEqual([])
    expect(findPlaces('￦1,250 USD', [total(usd(1300), usd(1250))])).toEqual([])
  })

  it.each([
    ['1 250 €', 250],
    ['12\u00a0250\u202f€', 250],
    ['1.000 €', 1],
    ['5.000원', 5],
    ['US$ 2 million', 2],
    ['$2M', 2],
    ['$2bn', 2],
    ['€2 Mio.', 2],
    ['¥125万', 125],
    ['￥2億', 2],
  ])('does not take part of a larger amount for one: %s', (text, value) => {
    const currency = /€/.test(text) ? 'EUR' : /[¥￥]/.test(text) ? 'JPY' : 'USD'
    for (const each of [currency, 'KRW'])
      expect(
        findPlaces(text, [total({ value: 700, currency: each }, { value, currency: each })]),
      ).toEqual([])
  })

  it('does not read words that begin with the letter for won', () => {
    const small = total(won(5), won(3), won(1))
    expect(findPlaces('3원칙, 4.3.4.1 원칙적으로, 3. 원격 교육', [small])).toEqual([])
  })

  it('does not read other words as amounts in words', () => {
    const small = total(won(5), won(1), won(10_000))
    expect(findPlaces('강남구 일원, 사원, 조원, 만원 버스', [small])).toEqual([])
    // the unit of a table, unlike the sum of a contract
    const million = total(won(2_000_000), won(1_000_000))
    expect(findPlaces('(단위: 백만원)', [million])).toEqual([])
    expect(seen('금 백만원정', million)).toEqual([sure('백만원', '이백만원')])
  })

  it('does not read a variable of a script as dollars', () => {
    expect(findPlaces('log1$O_S.dbf', [total(usd(2), usd(1))])).toEqual([])
  })
})
