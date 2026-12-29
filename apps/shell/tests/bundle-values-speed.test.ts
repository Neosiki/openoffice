import { describe, expect, it } from 'vitest'
import {
  findNear,
  findPlaces,
  parseShared,
  writeLike,
  writtenValues,
} from '../src/main/projects/bundle/values'
import type { SharedValue } from '../src/main/projects/bundle/values/types'

/** One paragraph of a megabyte, whatever is in it, is read in under a second */

const SIZE = 1_000_000
const filled = (part: string) => part.repeat(Math.ceil(SIZE / part.length)).slice(0, SIZE)

const SHARED: SharedValue[] = [
  { id: 'date', kind: 'date', value: '2027-03-21', was: [{ value: '2027-03-13' }] },
  { id: 'end', kind: 'date', value: '2027-03-22', was: [{ value: '2027-01-01' }] },
  { id: 'time', kind: 'time', value: '13:30', was: [{ value: '14:00' }, { value: '01:11' }] },
  { id: 'total', kind: 'amount', value: 1_180_000, was: [{ value: 1_250_000 }, { value: 111 }] },
  {
    id: 'place',
    kind: 'text',
    value: '문화센터 3층 회의실',
    short: '문화센터',
    was: [
      { value: '시민회관 2층 대강당', short: '시민회관' },
      { value: '1 1 1' },
      { value: 'aaaa' },
    ],
  },
]

const TEXTS: [string, string][] = [
  ['digits', filled('1')],
  ['digits and blanks', filled('1 ')],
  ['digits and dots', filled('1.')],
  ['digits, dots and blanks', filled('1. ')],
  ['digits and commas', filled('1,111,')],
  ['digits and colons', filled('11:11:')],
  ['digits and slashes', filled('1/1/')],
  ['digits and dashes', filled('1-1-')],
  ['digits and tildes', filled('1~1~')],
  ['blanks', filled(' ')],
  ['dots', filled('.')],
  ['letters', filled('a')],
  ['a digit and many blanks', filled(`1${' '.repeat(40)}`)],
  ['a year and many blanks', filled(`2027년${' '.repeat(300)}`)],
  ['brackets', filled('(')],
  ['months without a day', filled('March ')],
  ['numerals in Hangul', filled('일이삼사오육칠팔구십백천만억')],
  ['numerals in Hangul and blanks', filled('일 이 ')],
  ['addresses', filled('https://a.b/c ')],
  ['one address', `https://a.b/${filled('(1')}`],
  ['addresses broken off', filled('http://')],
  ['mail addresses', filled('a@a.')],
  ['paths', filled('C:\\a\\')],
  ['paths broken off', filled('C:\\a b')],
  ['slashes', filled('/a/')],
  ['file names', filled('a.docx')],
  ['the text, its blanks stretched', filled(`시민회관${' '.repeat(50)}2층 `)],
  ['a date and many days', `3/13${filled(', 1')}`],
  ['days joined to nothing', filled('3/12~13 and 14 ')],
  ['numbers parted by blanks', filled('$1 250 ')],
  ['hours in words', filled('두 시 ')],
]

const LIMIT = 1000

/** Nothing but dates or amounts, up to 200,000 of them, each a find to weigh and to write anew */
const DENSE: [string, string][] = [
  ['days and months', filled('13 March ')],
  ['amounts broken off', filled('1억 2천만 3백 ')],
  ['short fractions', filled('3/13 ')],
  ['the values themselves', filled('2027. 3. 13.(토) 14:00~17:00, 1,250,000원, 시민회관은 ')],
  ['marks of a text file', filled('3월 13일**')],
  ['near misses', filled('3월 13·14일, 14h00, 약 125만 ')],
]
/** These take 0.5 to 0.8 seconds where the others take less than 0.3: room for a slower machine */
const DENSE_LIMIT = 2 * LIMIT

/** The best of a few runs when the first is too slow: the machine does other work as well */
function milliseconds(run: () => unknown, limit = LIMIT): number {
  let best = Infinity
  for (let i = 0; i < 5 && best >= limit; i++) {
    const start = performance.now()
    run()
    best = Math.min(best, performance.now() - start)
  }
  return best
}

describe('a paragraph of 1 MB', () => {
  it.each(TEXTS)('%s', (_name, text) => {
    expect(milliseconds(() => findPlaces(text, SHARED))).toBeLessThan(LIMIT)
    expect(milliseconds(() => findNear(text, SHARED, []))).toBeLessThan(LIMIT)
    expect(milliseconds(() => writtenValues(text))).toBeLessThan(LIMIT)
  })

  it.each(DENSE)('%s', (_name, text) => {
    const best = (run: () => unknown) => milliseconds(run, DENSE_LIMIT)
    expect(best(() => findPlaces(text, SHARED))).toBeLessThan(DENSE_LIMIT)
    expect(best(() => findNear(text, SHARED, []))).toBeLessThan(DENSE_LIMIT)
    expect(best(() => writtenValues(text))).toBeLessThan(DENSE_LIMIT)
  })

  it('as a typed value', () => {
    for (const [, text] of [...TEXTS, ...DENSE])
      for (const kind of ['date', 'time', 'amount', 'text'] as const) {
        expect(milliseconds(() => parseShared(kind, text))).toBeLessThan(LIMIT)
      }
    expect(
      milliseconds(() => writeLike(filled('13 '), 'date', { value: '2027-03-13' }, SHARED[0]!)),
    ).toBeLessThan(LIMIT)
  })
})
