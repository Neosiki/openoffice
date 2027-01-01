/** Which line of a document is which line of the file a person may have changed since */
import { describe, expect, it } from 'vitest'
import { matchLines, type MatchLine } from '../src/main/projects/bundle/revise/match'

const lines = (...texts: string[]): MatchLine[] => texts.map((text) => ({ place: 'body', text }))
/** Rows of a table */
const rows = (...cells: string[][]): MatchLine[] =>
  cells.flatMap((row) => row.map((text, n) => ({ place: `table ${n}`, text, row, column: n })))
const partners = (was: MatchLine[], now: MatchLine[]) => {
  const match = matchLines(was, now)
  return was.map((_line, at) => match.partner(at))
}

describe('a line has the same line as its partner', () => {
  it('and none when it reads differently or is gone', () => {
    const was = lines(
      '인사말을 적습니다',
      '장소는 시민회관',
      '비용은 없습니다',
      '끝인사를 적습니다',
    )
    const now = lines('인사말을 적습니다', '새 문단입니다', '장소는 문화센터', '끝인사를 적습니다')
    expect(partners(was, now)).toEqual([0, -1, -1, 3])
    const match = matchLines(was, now)
    expect([match.successor(1), match.successor(2)]).toEqual([2, -1])
    expect([match.isGone(0), match.isGone(1), match.isGone(2)]).toEqual([false, true, true])
  })

  it('and never one of another place', () => {
    const [header, body] = [
      { place: 'header', text: '제목' },
      { place: 'body', text: '제목' },
    ]
    expect(partners([header], [body])).toEqual([-1])
  })
})

describe('equal lines', () => {
  it('are told apart by what stands beside them', () => {
    const was = lines('첫째 항목', '없음', '둘째 항목', '없음', '셋째 항목', '없음')
    const now = lines('첫째 항목', '없음', '셋째 항목', '없음')
    // whether 1 or 3 went with the second item nobody can say, and no other is in doubt
    expect(partners(was, now)).toEqual([0, -1, -1, -1, 2, 3])
    const longer = lines('첫째 항목', '없음', '더한 문단', '둘째 항목', '없음', '셋째 항목', '없음')
    expect(partners(was, longer)).toEqual([0, 1, 3, 4, 5, 6])
  })

  it('are told apart by the row they are in', () => {
    const was = rows(['식비', '0', '0'], ['교통비', '0', '0'])
    const now = rows(['식비', '0', '0'], ['숙박비', '0', '0'], ['교통비', '0', '0'])
    expect(partners(was, now)).toEqual([0, 1, 2, 6, 7, 8])
    expect(partners(now, was)).toEqual([0, 1, 2, -1, -1, -1, 3, 4, 5])
  })

  it('that cannot be told apart have none', () => {
    expect(partners(lines('-', '-', '-'), lines('-', '-'))).toEqual([-1, -1, -1])
    expect(partners(lines('가', '-', '-', '나'), lines('가', '-', '나'))).toEqual([0, -1, -1, 2])
    // the new pair may have come before or behind the one that was there
    expect(partners(lines('가', '-', '나'), lines('가', '-', '다', '-', '나'))).toEqual([0, -1, 4])
  })

  it('all stay partners when nothing else changed', () => {
    expect(partners(lines('-', '-', '가', '-'), lines('-', '-', '나', '-'))).toEqual([0, 1, -1, 3])
  })
})

describe('next to no text', () => {
  it('between rewritten lines is not taken for what was there', () => {
    // 5 went, and the person typed another 5 two lines on
    expect(partners(lines('가', '5', '나', '7'), lines('다', '9', '라', '5'))).toEqual([
      -1, -1, -1, -1,
    ])
  })

  it('counts where it stood', () => {
    expect(partners(lines('가', '5', '나', '끝'), lines('다', '5', '라', '끝'))).toEqual([
      -1, 1, -1, 3,
    ])
  })
})

describe('a long document', () => {
  const timed = (was: MatchLine[], now: MatchLine[]) => {
    const began = performance.now()
    const match = matchLines(was, now)
    expect(performance.now() - began).toBeLessThan(3000)
    return match
  }
  const COUNT = 20_000

  it('is matched quickly', () => {
    const was = lines(...Array.from({ length: COUNT }, (_, n) => (n % 3 ? `문단 ${n}` : '없음')))
    const now = was.flatMap((line, n) =>
      n % 50 === 1
        ? lines(`고친 ${n}`)
        : n % 77 === 1
          ? [line, ...lines(`더한 ${n}`, '없음')]
          : [line],
    )
    const match = timed(was, now)
    was.forEach((line, n) => {
      const partner = match.partner(n)
      if (partner >= 0) expect(now[partner]).toEqual(line)
    })
    expect(was.filter((_line, n) => match.partner(n) < 0).length).toBeLessThan(1000)
  })

  it('with one line over and over is, too', () => {
    const was = lines(...Array.from({ length: COUNT }, () => '0'))
    const now = was.map((line, n) => (n % 10 === 5 ? lines(`${n}`)[0]! : line))
    timed(was, now)
    timed(was, was.slice(1000))
    timed(was, lines(...Array.from({ length: COUNT }, (_, n) => (n % 2 ? '0' : '-'))))
    const [a, b] = [now, now.map(({ text }) => lines(text === '0' ? '1' : text)[0]!)]
    timed(a, b)
  })
})
