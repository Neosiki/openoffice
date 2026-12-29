import { describe, expect, it } from 'vitest'
import { alignMarkAt, locateAlignMarks, type AlignMark } from '../src/align-marks.js'

/** The mark of `now` in the paragraph as it was written into the file */
function markOf(paragraph: string, now: string, nth = 0): AlignMark {
  let start = paragraph.indexOf(now)
  for (let i = 0; i < nth; i++) start = paragraph.indexOf(now, start + 1)
  if (start < 0) throw new Error(`${now} is not in ${paragraph}`)
  return alignMarkAt(paragraph, start, start + now.length)
}

/** The places found, as the texts they cover and the text they are in */
function found(texts: readonly string[], marks: readonly AlignMark[]): [number, string][] {
  return locateAlignMarks(texts, marks).map(({ index, start, end }) => [
    index,
    texts[index]!.slice(start, end),
  ])
}

describe('alignMarkAt', () => {
  it('keeps the new text and the letters and digits around it, without blanks and symbols', () => {
    const paragraph = '- **행사일**: 2027. 3. 21.(일) 13:30, 시민회관 (2층)'
    expect(markOf(paragraph, '2027. 3. 21.(일)')).toEqual({
      now: '2027. 3. 21.(일)',
      before: '행사일',
      after: '1330시민회관2층',
    })
  })

  it('keeps 24 of them on each side, the nearest ones', () => {
    const mark = markOf(`${'가'.repeat(30)}나 X 다${'라'.repeat(30)}`, 'X')
    expect(mark.before).toBe(`${'가'.repeat(23)}나`)
    expect(mark.after).toBe(`다${'라'.repeat(23)}`)
  })
})

describe('locateAlignMarks', () => {
  it('finds the new text where the letters around it are the same', () => {
    const paragraph = '봄 워크숍은 2027. 3. 21.(일)에 엽니다.'
    const texts = ['신청 마감은 2027. 3. 21.(일)입니다.', '안내', paragraph]
    expect(locateAlignMarks(texts, [markOf(paragraph, '2027. 3. 21.(일)')])).toEqual([
      { index: 2, start: 7, end: 22 },
    ])
  })

  it('reads a mark whose context still has its blanks and symbols', () => {
    expect(
      found(
        ['행사일은 3월 21일(일)입니다.'],
        [{ now: '3월 21일(일)', before: '행사일은 ', after: '입니다.' }],
      ),
    ).toEqual([[0, '3월 21일(일)']])
  })

  it('does not mind the symbols an editor shows or leaves out', () => {
    const line = '- **일시**: 2027. 3. 21.(일) | [시민회관](                 )'
    expect(
      found(['일시: 2027. 3. 21.(일) | 시민회관'], [markOf(line, '2027. 3. 21.(일)')]),
    ).toEqual([[0, '2027. 3. 21.(일)']])
  })

  it('does not mind a number or a letter the source has in front of a line', () => {
    const line = '1. 행사일 3월 21일'
    expect(found(['준비', '행사일 3월 21일'], [markOf(line, '3월 21일')])).toEqual([
      [1, '3월 21일'],
    ])
  })

  it('does not mind which blanks stand inside the new text', () => {
    const paragraph = '행사일은 3월 21일 (일)입니다.'
    const mark = markOf(paragraph, '3월 21일 (일)')
    expect(found(['행사일은 3월\u00a021일\u2009(일)입니다.'], [mark])).toEqual([
      [0, '3월\u00a021일\u2009(일)'],
    ])
    // tags of an HTML source blanked out in the middle of it
    expect(found(['  행사일은    3월    21일\n   (일)   입니다.'], [mark])).toEqual([
      [0, '3월    21일\n   (일)'],
    ])
  })

  it('finds a place in a text that is a piece of the paragraph, or holds several', () => {
    const paragraph = '봄 워크숍은 3월 21일에 시민회관에서 엽니다.'
    const mark = markOf(paragraph, '3월 21일')
    expect(found(['봄 워크', '숍은 ', '3월 21일에', ' 시민회관에서 엽니다.'], [mark])).toEqual([
      [2, '3월 21일'],
    ])
    expect(found([`공고\n${paragraph}\n문의 02-000-0000`], [mark])).toEqual([[0, '3월 21일']])
  })

  it('gives two equal sentences to two marks, one each and in order', () => {
    const paragraph = '일시: 3월 21일'
    const mark = markOf(paragraph, '3월 21일')
    const texts = [paragraph, '중간 글', paragraph]
    expect(found(texts, [mark, mark])).toEqual([
      [0, '3월 21일'],
      [2, '3월 21일'],
    ])
    expect(found(texts, [mark])).toEqual([[0, '3월 21일']])
    expect(found([paragraph], [mark, mark])).toEqual([[0, '3월 21일']])
  })

  it('tells the same text twice in one sentence apart', () => {
    const paragraph = '3월 21일 10시와 3월 21일 14시'
    const start = paragraph.lastIndexOf('3월')
    expect(locateAlignMarks([paragraph], [markOf(paragraph, '3월 21일', 1)])).toEqual([
      { index: 0, start, end: start + '3월 21일'.length },
    ])
  })

  it('tells equal cells apart by the cells beside them', () => {
    const row = (name: string) => `| ${name} | 3월 21일 | 시민회관 |`
    const cells = ['개회식', '3월 21일', '시민회관', '폐회식', '3월 21일', '시민회관']
    expect(locateAlignMarks(cells, [markOf(row('폐회식'), '3월 21일')])).toEqual([
      { index: 4, start: 0, end: 6 },
    ])
  })

  it('prefers a cell that holds nothing else for a mark that had nothing beside it', () => {
    const texts = ['행사는 3월 21일에 엽니다', '3월 21일', '접수는 3월 21일에 엽니다']
    expect(found(texts, [markOf('3월 21일', '3월 21일')])).toEqual([[1, '3월 21일']])
    // a line of a longer text counts as one too
    expect(
      locateAlignMarks(['행사는 3월 21일에\n3월 21일\n끝'], [markOf('3월 21일', '3월 21일')]),
    ).toEqual([{ index: 0, start: 12, end: 18 }])
  })

  it('gives a place to the mark that knows more of what is around it', () => {
    const paragraph = '행사는 3월 21일에 엽니다'
    const cell = markOf('3월 21일', '3월 21일')
    expect(found([paragraph], [cell, markOf(paragraph, '3월 21일')])).toEqual([[0, '3월 21일']])
    expect(found([paragraph, '3월 21일'], [cell, markOf(paragraph, '3월 21일')])).toEqual([
      [0, '3월 21일'],
      [1, '3월 21일'],
    ])
  })

  it('finds nothing once the person rewrote what is around it, or the text itself', () => {
    const mark = markOf('행사일은 3월 21일입니다.', '3월 21일')
    expect(locateAlignMarks(['모집일은 3월 21일입니다.'], [mark])).toEqual([])
    expect(locateAlignMarks(['행사일은 3월 21일이다.'], [mark])).toEqual([])
    expect(locateAlignMarks(['행사일은 3월 28일입니다.'], [mark])).toEqual([])
    expect(locateAlignMarks(['3월 21일'], [mark])).toEqual([])
    expect(locateAlignMarks([], [mark])).toEqual([])
    expect(locateAlignMarks(['행사일은 3월 21일입니다.'], [])).toEqual([])
    expect(locateAlignMarks(['행사일은'], [{ now: ' ', before: '', after: '' }])).toEqual([])
  })

  it('does not take a part of a longer number', () => {
    const cell = markOf('3. 21.', '3. 21.')
    expect(locateAlignMarks(['13. 21.'], [cell])).toEqual([])
    expect(locateAlignMarks(['1,250'], [markOf('250', '250')])).toEqual([])
    expect(locateAlignMarks(['2,500'], [markOf('2', '2')])).toEqual([])
  })

  it('never gives two marks one stretch of text', () => {
    const long = markOf('2027. 3. 21.', '2027. 3. 21.')
    const short = markOf('3. 21.', '3. 21.')
    expect(found(['2027. 3. 21.'], [short, long])).toEqual([[0, '2027. 3. 21.']])
  })

  it('stays quick in a long document with many marks', () => {
    const rows = Array.from({ length: 4_000 }, () => '3월 21일')
    const prose = `${'봄 워크숍 안내문입니다. '.repeat(80_000)}행사일은 3월 28일입니다.`
    const cell = markOf('3월 21일', '3월 21일')
    const began = performance.now()
    const places = locateAlignMarks(
      [...rows, prose],
      [...rows.map(() => cell), markOf('행사일은 3월 28일입니다.', '3월 28일')],
    )
    expect(places).toHaveLength(4_001)
    expect(performance.now() - began).toBeLessThan(2_000)
  })
})
