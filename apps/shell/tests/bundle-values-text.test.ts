import { describe, expect, it } from 'vitest'
import { findPlaces } from '../src/main/projects/bundle/values'
import type { HeldValue, SharedValue } from '../src/main/projects/bundle/values/types'

/** Texts: the same letters with any blanks, their short form, and the particle after them */

const HALL: HeldValue = { value: '시민회관 2층 대강당', short: '시민회관' }
const CENTER: HeldValue = { value: '문화센터 3층 회의실', short: '문화센터' }

function place(now: HeldValue, ...was: HeldValue[]): SharedValue {
  return { id: 'place', kind: 'text', ...now, was }
}

const MOVED = place(CENTER, HALL)

const seen = (text: string, ...shared: SharedValue[]) =>
  findPlaces(text, shared).map((found) => ({
    was: found.was,
    now: found.now,
    tier: found.tier,
    ...(found.reason && { reason: found.reason }),
  }))

const sure = (was: string, now: string) => ({ was, now, tier: 'sure' })
const check = (was: string, now: string, reason: string) => ({ was, now, tier: 'check', reason })

describe('texts', () => {
  it('finds the full text and writes the new one', () => {
    expect(findPlaces('장소: 시민회관 2층 대강당(주차 가능)', [MOVED])).toEqual([
      {
        sharedId: 'place',
        start: 4,
        end: 15,
        was: '시민회관 2층 대강당',
        now: '문화센터 3층 회의실',
        held: '시민회관 2층 대강당',
        tier: 'sure',
        current: false,
      },
    ])
  })

  it.each([
    '시민회관  2층   대강당',
    '시민회관\u00a02층\u00a0대강당',
    '시민회관\u30002층\u3000대강당',
    '시민회관\u202f2층\t대강당',
    '시민회관2층 대강당',
    '시민회관 2층대강당',
  ])('whatever the blanks are: %j', (text) => {
    expect(seen(`장소는 ${text}입니다`, MOVED)).toEqual([sure(text, '문화센터 3층 회의실')])
  })

  it('keeps the line breaks of a title', () => {
    const title = place({ value: '2028 봄 걷기 대회' }, { value: '2027 봄 걷기 대회' })
    expect(seen('2027\n봄 걷기 대회', title)).toEqual([
      sure('2027\n봄 걷기 대회', '2028\n봄 걷기 대회'),
    ])
    expect(seen('2027 봄\n  걷기 대회', title)).toEqual([
      sure('2027 봄\n  걷기 대회', '2028 봄\n  걷기 대회'),
    ])
  })

  it('keeps the blanks of texts in other letters apart', () => {
    const room = place({ value: 'Room 21' }, { value: 'Hall 2 1' })
    expect(seen('Hall  2 1, Hall 21, Hall2 1', room)).toEqual([sure('Hall  2 1', 'Room 21')])
  })

  it('tells capitals from small letters', () => {
    const hall = place({ value: 'City Hall' }, { value: 'Blue Hall' })
    expect(seen('Blue Hall, blue hall, BLUE HALL', hall)).toEqual([sure('Blue Hall', 'City Hall')])
  })

  it.each([
    ['시민회관은 넓다', '시민회관은', '문화센터는'],
    ['시민회관이 넓다', '시민회관이', '문화센터가'],
    ['시민회관을 빌렸다', '시민회관을', '문화센터를'],
    ['시민회관과 가깝다', '시민회관과', '문화센터와'],
    ['시민회관으로 오세요', '시민회관으로', '문화센터로'],
    ['시민회관으로는 못 온다', '시민회관으로는', '문화센터로는'],
    ['시민회관과의 계약', '시민회관과의', '문화센터와의'],
    // the particle after a closing quote or a mark of a text file is said after the word too
    ['“시민회관”은 넓다', '시민회관”은', '문화센터”는'],
    ['「시민회관」을 빌렸다', '시민회관」을', '문화센터」를'],
    ['**시민회관**이 넓다', '시민회관**이', '문화센터**가'],
  ])('fits the particle to the new word: %s', (text, was, now) => {
    expect(seen(text, MOVED)).toEqual([sure(was, now)])
  })

  it.each([
    '시민회관에서',
    '시민회관의',
    '시민회관에서는',
    '시민회관까지',
    '시민회관입니다',
    '시민회관도',
    '시민회관부터',
    '시민회관,',
    '시민회관(2층)',
    '시민회관 역',
    '"시민회관"',
    '「시민회관」에서',
    '본관(시민회관)은',
    '장소:시민회관',
  ])('a particle or a mark after it leaves it sure: %s', (text) => {
    expect(seen(text, MOVED)).toEqual([sure('시민회관', '문화센터')])
  })

  it.each([
    '시민회관역',
    '시민회관로',
    '시민회관앞',
    '구시민회관',
    '시민회관2',
    '제1시민회관',
    'A시민회관',
  ])('part of another word is to be checked: %s', (text) => {
    expect(seen(text, MOVED)).toEqual([check('시민회관', '문화센터', 'part-of-word')])
  })

  it('does not take the neighbour in a script without blanks for the same word', () => {
    const hall = place({ value: '文化中心' }, { value: '市民会館' })
    expect(seen('会場は市民会館です', hall)).toEqual([sure('市民会館', '文化中心')])
    const center = place({ value: 'Hall' }, { value: 'Center' })
    expect(seen('Centers', center)).toEqual([check('Center', 'Hall', 'part-of-word')])
  })

  it('looks for the characters, not for a pattern', () => {
    const odd = place({ value: 'B동 (신관)' }, { value: 'A.동 (구관)*' })
    expect(seen('장소 A.동 (구관)*, Ax동 (구관)', odd)).toEqual([
      sure('A.동 (구관)*', 'B동 (신관)'),
    ])
  })

  it.each([
    'https://example.com/시민회관/map',
    'www.example.com/시민회관',
    '자료/시민회관/배치도.pdf',
    'C:\\행사\\시민회관 배치도.pdf',
  ])('is not counted inside an address or a path: %s', (text) => {
    expect(findPlaces(text, [MOVED])).toEqual([])
  })
})

describe('the short form of a text', () => {
  it('looks for the full text first and for the short form in the rest', () => {
    const text = '장소는 시민회관 2층 대강당입니다. 시민회관은 역에서 가깝습니다.'
    expect(seen(text, MOVED)).toEqual([
      sure('시민회관 2층 대강당', '문화센터 3층 회의실'),
      sure('시민회관은', '문화센터는'),
    ])
  })

  it('offers the full new text where the new value has no short form', () => {
    expect(seen('시민회관은 넓다', place({ value: '문화센터 3층 회의실' }, HALL))).toEqual([
      check('시민회관', '문화센터 3층 회의실', 'no-short'),
    ])
    expect(seen('시민회관은 넓다', place({ value: '문화센터' }, HALL))).toEqual([
      check('시민회관은', '문화센터는', 'no-short'),
    ])
  })

  it('is the current value where both values share it', () => {
    const upstairs = place({ value: '시민회관 3층 소강당', short: '시민회관' }, HALL)
    expect(findPlaces('시민회관 2층 대강당, 시민회관', [upstairs])).toEqual([
      expect.objectContaining({ was: '시민회관 2층 대강당', now: '시민회관 3층 소강당' }),
      expect.objectContaining({ was: '시민회관', now: '', current: true }),
    ])
  })

  it('follows a short form that alone changed', () => {
    const renamed = place({ value: '시민회관 2층 대강당', short: '대강당' }, HALL)
    expect(findPlaces('시민회관 2층 대강당, 시민회관', [renamed])).toEqual([
      expect.objectContaining({ was: '시민회관 2층 대강당', current: true }),
      expect.objectContaining({ was: '시민회관', now: '대강당', tier: 'sure', current: false }),
    ])
  })

  it('does not see the old text inside the new one', () => {
    const longer = place({ value: '시민회관 대강당' }, { value: '대강당' })
    expect(findPlaces('시민회관 대강당과 대강당', [longer])).toEqual([
      expect.objectContaining({ was: '시민회관 대강당', current: true }),
      expect.objectContaining({ was: '대강당', now: '시민회관 대강당', current: false }),
    ])
  })
})
