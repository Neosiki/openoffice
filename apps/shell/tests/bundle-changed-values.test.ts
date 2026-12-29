/** Which shared values a person changed in a document, from its paragraphs before and after */
import { describe, expect, it } from 'vitest'
import {
  compareValues,
  type NamedValue,
  type OwnValue,
} from '../src/main/projects/bundle/changed-values'
import { gapsBetween, matchWords } from '../src/main/projects/bundle/changed-order'
import type { TextUnit } from '../src/main/projects/bundle/files/types'
import { paragraphHash } from '../src/main/projects/bundle/paragraph'
import type { StoredKeptPlace } from '@genoffice/project-store/bundle-api'
import { typedCell, units } from './helpers/bundle-reader'

const DAY: NamedValue = { id: 'day', name: '행사일', kind: 'date', value: '2027-03-13', was: [] }
const DUE: NamedValue = { id: 'due', name: '마감', kind: 'date', value: '2027-03-05', was: [] }
const START: NamedValue = { id: 'start', name: '시작', kind: 'time', value: '14:00', was: [] }
const BUDGET: NamedValue = {
  id: 'budget',
  name: '총예산',
  kind: 'amount',
  value: 1_250_000,
  currency: 'KRW',
  was: [],
}
const HALL: NamedValue = {
  id: 'hall',
  name: '장소',
  kind: 'text',
  value: '시민회관 2층 대강당',
  short: '시민회관',
  was: [],
}
const ALL = [DAY, DUE, START, BUDGET, HALL]

type Given = Parameters<typeof units>
interface More {
  shared?: NamedValue[]
  kept?: StoredKeptPlace[]
  own?: OwnValue[]
  linked?: { sheet: string; cell: string }[]
}

function compare(before: Given | null, after: Given, more: More = {}) {
  const what = { shared: ALL, kept: [], linked: [], own: [], ...more }
  const read = (given: TextUnit[], held: ReturnType<typeof compareValues>['held'] | null) =>
    compareValues(given, { ...what, before: held })
  return read(unitsOf(after), before && read(unitsOf(before), null).held)
}
/** `units` for more than a call takes */
const unitsOf = (given: Given) =>
  given.flatMap((one, n) => units(one).map((unit) => ({ ...unit, id: String(n) })))
const changed = (before: Given, after: Given, more?: More) =>
  compare(before, after, more).changed.map(({ id, value, short }) =>
    short === undefined ? [id, value] : [id, value, short],
  )

describe('a value written anew in its paragraph', () => {
  it('is told for each kind, in whatever notation', () => {
    expect(changed(['일시: 2027년 3월 13일(토)'], ['일시: 2027년 3월 21일(일)'])).toEqual([
      ['day', '2027-03-21'],
    ])
    expect(changed(['3월 13일 오후 2시에 모입니다'], ['3월 13일 오후 3시에 모입니다'])).toEqual([
      ['start', '15:00'],
    ])
    expect(changed(['총 125만원을 씁니다'], ['총 118만원을 씁니다'])).toEqual([
      ['budget', 1_180_000],
    ])
  })

  it('names the paragraph it stands in now', () => {
    const { changed } = compare(['일시: 3월 13일'], ['일시: 3월 21일'])
    expect(changed).toEqual([
      { id: 'day', value: '2027-03-21', text: paragraphHash('일시: 3월 21일') },
    ])
  })

  it('keeps the year it had where none is written, unless the weekday says another', () => {
    expect(changed(['3월 13일(토)'], ['3월 21일(일)'])).toEqual([['day', '2027-03-21']])
    // 10 January 2028 is a Monday
    expect(changed(['3월 13일(토)'], ['1월 10일(월)'])).toEqual([['day', '2028-01-10']])
  })

  it('is one of several in one paragraph and in several', () => {
    const before = [
      '3월 13일(토) 14:00, 시민회관 2층 대강당',
      '그대로',
      '예산 1,250,000원',
    ] as const
    const after = ['3월 21일(일) 13:30, 시민회관 2층 대강당', '그대로', '예산 1,180,000원'] as const
    expect(changed([...before], [...after])).toEqual([
      ['day', '2027-03-21'],
      ['start', '13:30'],
      ['budget', 1_180_000],
    ])
  })

  it('is the one in its place when a paragraph has more of them', () => {
    expect(changed(['접수 3월 5일, 행사 3월 13일'], ['접수 3월 5일, 행사 3월 21일'])).toEqual([
      ['day', '2027-03-21'],
    ])
    expect(changed(['접수 3월 5일, 행사 3월 13일'], ['접수 3월 8일, 행사 3월 21일'])).toEqual([
      ['due', '2027-03-08'],
      ['day', '2027-03-21'],
    ])
  })

  it('is found in the cells of a sheet, but not in one that is linked or only a number', () => {
    const at = (day: string, sum: number): Given => [
      '일시',
      typedCell('B1', 'date', day),
      typedCell('B2', 'number', sum),
    ]
    expect(changed(at('2027-03-13', 1_250_000), at('2027-03-21', 1_180_000))).toEqual([
      ['day', '2027-03-21'],
    ])
    const linked = [{ sheet: '집계', cell: 'B1' }]
    expect(changed(at('2027-03-13', 1), at('2027-03-21', 1), { linked })).toEqual([])
  })

  it('goes by the name beside it where two items have one value', () => {
    const signed: NamedValue = { ...DAY, id: 'signed', name: '계약일' }
    const shared = [DAY, signed]
    expect(changed(['계약일: 3월 13일'], ['계약일: 3월 21일'], { shared })).toEqual([
      ['signed', '2027-03-21'],
    ])
    expect(changed(['3월 13일'], ['3월 21일'], { shared })).toEqual([
      ['day', '2027-03-21'],
      ['signed', '2027-03-21'],
    ])
  })
})

describe('a text written anew', () => {
  it('is what stands where the old one stood, without the particle', () => {
    expect(
      changed(['장소는 시민회관 2층 대강당입니다'], ['장소는 문화센터 3층 회의실입니다']),
    ).toEqual([['hall', '문화센터 3층 회의실']])
    expect(changed(['내일 시민회관은 쉽니다'], ['내일 문화센터는 쉽니다'])).toEqual([
      ['hall', '문화센터'],
    ])
    expect(changed(['장소:시민회관.'], ['장소:문화센터.'])).toEqual([['hall', '문화센터']])
  })

  it('is told apart from other words changed beside it', () => {
    expect(changed(['오는 토요일 시민회관에서'], ['다음 일요일 문화센터에서'])).toEqual([
      ['hall', '문화센터'],
    ])
    // as many words cannot be laid side by side: nobody knows which are the place
    expect(changed(['오는 토요일 시민회관에서 봅시다'], ['문화센터에서 봅시다'])).toEqual([])
  })

  it('takes the short form along when that changed too', () => {
    const before: Given = ['장소: 시민회관 2층 대강당', '시민회관에서 만나요']
    expect(changed(before, ['장소: 문화센터 3층', '문화센터에서 만나요'])).toEqual([
      ['hall', '문화센터 3층', '문화센터'],
      ['hall', '문화센터 3층', '문화센터'],
    ])
    expect(changed(before, ['장소: 문화센터 3층', '시민회관에서 만나요'])).toEqual([
      ['hall', '문화센터 3층'],
    ])
  })

  it('is no text of one letter, and none when the words are only gone', () => {
    expect(changed(['장소: 시민회관'], ['장소: 집'])).toEqual([])
    expect(changed(['장소: 시민회관 앞'], ['장소: 앞'])).toEqual([])
    expect(changed(['장소: 시민회관'], ['장소: 시민회관 별관'])).toEqual([])
  })
})

describe('what is no change of a value', () => {
  const same = (before: Given, after: Given, more?: More) =>
    expect(changed(before, after, more)).toEqual([])

  it('is a paragraph that moved, went away or came', () => {
    const [a, b, c] = ['일시: 3월 13일', '다른 말', '셋째 줄']
    same([a!, b!, c!], [b!, c!, a!])
    same([a!, b!, c!], [b!, c!])
    same([a!, b!], [a!, '새 일시: 3월 21일', b!])
    // gone here, and another date stood elsewhere all along
    same([a!, b!, '접수: 4월 2일'], [b!, '접수: 4월 2일'])
    // a whole other sentence in its place
    same([a!, b!], ['회의록은 4월 2일까지 냅니다', b!])
  })

  it('is a paragraph cut in two, or two that became one', () => {
    same(['3월 13일 모임, 4월 2일 정리'], ['3월 13일 모임', '4월 2일 정리'])
    same(['3월 13일 모임', '4월 2일 정리'], ['3월 13일 모임, 4월 2일 정리'])
  })

  it('is one without a new value of its kind', () => {
    same(['일시: 3월 13일'], ['일시: 추후 공지'])
    same(['일시: 3월 13일'], ['일시: 14:00'])
    same(['행사는 3월 13일'], ['행사는 3월 13일, 정리는 4월 2일'])
  })

  it('is another shared value, or the current one in place of an old one', () => {
    same(['일시: 3월 13일'], ['일시: 3월 5일'])
    const old = { ...DAY, value: '2027-03-21', was: [{ value: '2027-03-13' }] }
    same(['일시: 3월 13일'], ['일시: 3월 21일'], { shared: [old] })
  })

  it('is a place the person left as it is', () => {
    const kept = {
      path: 'a.txt',
      id: 'day',
      value: '2027-03-13',
      against: '2027-03-21',
      text: paragraphHash('예비일은 3월 13일'),
    }
    const old = { ...DAY, value: '2027-03-21', was: [{ value: '2027-03-13' }] }
    const lines = [['예비일은 3월 13일'], ['예비일은 3월 14일']] as [Given, Given]
    expect(changed(...lines, { shared: [old] })).toEqual([['day', '2027-03-14']])
    same(...lines, { shared: [old], kept: [kept] })
  })

  it('is anything in a document nobody looked at before', () => {
    expect(compare(null, ['일시: 3월 21일']).changed).toEqual([])
  })
})

describe('what only this document says', () => {
  const own = (line: string, value = '2027-03-21'): OwnValue => ({
    id: 'day',
    value,
    text: paragraphHash(line),
  })

  it('is followed until it is gone', () => {
    const line = '일시: 3월 21일'
    const after = (next: string) => compare([line, '끝'], [next, '끝'], { own: [own(line)] })
    expect(after(line)).toMatchObject({ changed: [], own: [own(line)] })
    // the weekday is still the old one
    const wrong = '일시: 3월 21일(토)'
    expect(after(wrong)).toMatchObject({ changed: [], own: [own(wrong)] })
    expect(compare([wrong], ['일시: 3월 22일(월)'], { own: [own(wrong)] })).toMatchObject({
      changed: [{ value: '2027-03-22' }],
      own: [null],
    })
    // changed once more
    expect(after('일시: 3월 22일')).toMatchObject({
      changed: [own('일시: 3월 22일', '2027-03-22')],
      own: [null],
    })
    // and back to what the others say
    expect(after('일시: 3월 13일')).toMatchObject({ changed: [], own: [null] })
  })

  it('is gone with its paragraph', () => {
    const line = '일시: 3월 21일'
    expect(compare([line, '끝'], ['끝'], { own: [own(line)] }).own).toEqual([null])
  })
})

describe('two versions side by side', () => {
  it('finds the parts that differ', () => {
    const at = (gaps: ReturnType<typeof gapsBetween>) =>
      gaps.map(({ was, now }) => [was.from, was.to, now.from, now.to])
    expect(at(gapsBetween([1, 2, 3], [1, 2, 3]))).toEqual([])
    expect(at(gapsBetween([1, 2, 3, 4, 5], [1, 9, 3, 4, 8, 5]))).toEqual([
      [1, 2, 1, 2],
      [4, 4, 4, 5],
    ])
    expect(matchWords(['a', 'b', 'c'], ['x', 'b', 'c']).partner(1)).toBe(1)
    expect(matchWords(['a', 'b', 'c'], ['b', 'x', 'c']).partner(0)).toBe(-1)
  })

  it('takes a moment for a very long document', () => {
    const lines = Array.from({ length: 200_000 }, (_, n) =>
      n % 100 === 0 ? `${n}번 일정은 3월 13일` : `${n}번 줄`,
    )
    const next = [...lines]
    next[100] = '100번 일정은 3월 21일'
    next[150_000] = '150000번 일정은 3월 22일'
    next.splice(80_000, 1)
    const began = performance.now()
    expect(changed(lines, next)).toEqual([
      ['day', '2027-03-21'],
      ['day', '2027-03-22'],
    ])
    expect(performance.now() - began).toBeLessThan(15_000)
  })
})
