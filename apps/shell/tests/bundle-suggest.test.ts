/** Values that several documents repeat */
import { describe, expect, it } from 'vitest'
import {
  amountsToConfirm,
  suggest,
  type SuggestFrom,
  type Suggestion,
} from '../src/main/projects/bundle/suggest'
import { valuesIn } from '../src/main/projects/bundle/values-in'
import { BUDGET, DAY, typedCell, units } from './helpers/bundle-reader'

type Given = Record<string, string | string[][]>

/** Documents as text, a line each; workbooks as rows of cells, where a bare number is one */
function documentsOf(given: Given): Pick<SuggestFrom, 'documents' | 'cells'> {
  const cells: NonNullable<SuggestFrom['cells']>[number][] = []
  const documents = Object.entries(given).map(([path, content]) => {
    if (typeof content === 'string') {
      // a table row of the other formats comes as its cells, each with the first one's text
      const own = content.split('\n').flatMap((line) => {
        const [first, ...rest] = line.split(' | ')
        return [first!, ...rest.map((text) => ({ text, rowLabel: first! }))]
      })
      return { path, found: valuesIn(units(...own)) }
    }
    const own = content.flatMap(([label, ...values], row) => [
      label!,
      ...values.flatMap((value, column) => {
        const cell = `${String.fromCharCode(66 + column)}${row + 1}`
        if (/^\d+$/.test(value)) {
          cells.push({ path, sheet: '표', cell, label: label!, value: Number(value) })
          return [typedCell(cell, 'number', Number(value), { rowLabel: label! })]
        }
        const isDate = /^\d{4}-\d\d-\d\d$/.test(value)
        return isDate ? [typedCell(cell, 'date', value, { rowLabel: label! })] : [value]
      }),
    ])
    return { path, found: valuesIn(units(...own)) }
  })
  return { documents, cells }
}

function suggestions(given: Given, more: Partial<SuggestFrom> = {}): Suggestion[] {
  const { documents, cells } = documentsOf(given)
  const wanted = new Set(amountsToConfirm(documents))
  return suggest({
    documents,
    cells: cells!.filter(({ value }) => wanted.has(value)),
    shared: [],
    dismissed: [],
    ...more,
  })
}

const short = (found: Suggestion[]) =>
  found.map(({ key, documents, places, name }) => `${key} ${documents}/${places} ${name}`)

const rows = (text: string) => text.split('\n').map((line) => line.split(' | '))

describe('four sets of documents', () => {
  it('an event', () => {
    const plan = `운영 계획서
일시 | 2027년 3월 13일(토) 오후 2시
장소 | 시민회관 2층 대강당
예산 | 금 일백이십오만원(1,250,000원)
1. 추진 배경
주민이 함께 준비하는 봄 행사를 연다.
2. 준비 일정
접수는 3월 5일까지 받고 3월 13일 오전에 자리를 놓는다.`
    const found = suggestions({
      '참가 안내문.docx': `참가 안내문
일시: 2027. 3. 13.(토) 14:00
장소: 시민회관 2층 대강당
식비 250,000원은 주최 측에서 낸다.`,
      '발표 자료.pptx': `봄 행사
3/13(토) 오후 2시
총예산 125만 원`,
      '예산안.xlsx': rows('강사비 | 700000\n식비 | 250000\n인쇄비 | 300000\n합계 | 1250000'),
      '운영 계획서.hwpx': plan,
      '운영 계획서(사본).hwp': plan,
      '홍보 글.md': `# 봄 행사에 오세요\n3. 13.(토) 시민회관에서 만나요.`,
    })
    expect(short(found)).toEqual([
      'date:2027-03-13 4/5 일시',
      'amount:KRW:1250000 3/4 예산',
      'time:14:00 3/3 ',
      'amount:KRW:250000 2/2 식비',
    ])
    expect(found[1]).toMatchObject({
      link: { path: '예산안.xlsx', label: '합계' },
      from: { path: '예산안.xlsx', sheet: '표', cell: 'B4', label: '합계' },
    })
  })

  it('a contract', () => {
    const found = suggestions({
      '견적서.xlsx': rows(
        '작성일 | 2027-04-20\n철거 | 3200000\n전기 | 8300000\n바닥 | 12000000\n칸막이 | 15000000\n합계 | 38500000',
      ),
      '계약서.hwp': `제1조 공사 기간은 2027년 5월 10일부터 2027년 6월 18일까지로 한다.
제2조 계약 금액은 38,500,000원(금 삼천팔백오십만원)으로 한다.
제3조 계약금 11,550,000원은 계약한 날에, 잔금 26,950,000원은 준공 검사 뒤 14일 안에 지급한다.
제4조 지체상금은 하루에 계약 금액의 1,000분의 1로 한다.
2027년 4월 23일`,
      '착공 안내문.docx': `공사 기간: 2027. 5. 10.(월) ~ 6. 18.(금)
작업 시간: 09:00~18:00
소음이 큰 작업은 5월 12일과 5월 13일에 합니다.
문의: 02-1234-5678`,
      '계약금 청구서.docx': `금액: 11,550,000원
계약일: 2027. 4. 23.
입금 기한: 2027. 4. 30.`,
      '진행 메모.md': `5/10 착공. 오전 9시에 현장에서 만난다.
6/18 준공 검사 오후 2시.
잔금 2,695만 원은 검사 뒤에 보낸다.
주차 3/4은 지하에 한다.`,
    })
    expect(short(found).sort()).toEqual(
      [
        'date:2027-05-10 3/3 기간',
        'date:2027-06-18 3/3 공사 기간',
        'amount:KRW:38500000 2/3 금액',
        'amount:KRW:11550000 2/2 계약금',
        'amount:KRW:26950000 2/2 잔금',
        'date:2027-04-23 2/2 계약일',
        'time:09:00 2/2 작업 시간',
      ].sort(),
    )
  })

  it('minutes of meetings', () => {
    const found = suggestions({
      '1월 회의록.hwp': `일시: 2027. 1. 13.(수) 15:00
회비는 50,000원으로 한다.
회비 수입 1,450,000원
다음 회의는 2월 10일 오후 3시에 한다.`,
      '2월 회의록.hwp': `일시: 2027. 2. 10.(수) 15:00
회비 수입 1,500,000원, 회비 50,000원을 그대로 둔다.
다음 회의는 3월 10일이다.`,
      '3월 회의록.hwp': `일시: 2027. 3. 10.(수) 15:00
봄 나들이는 4월 24일에 가고 참가비는 30,000원이다.
다음 회의는 4월 14일이다.`,
      '연간 계획.xlsx': rows(
        '1월 회의 | 2027-01-13\n2월 회의 | 2027-02-10\n3월 회의 | 2027-03-10\n4월 회의 | 2027-04-14\n봄 나들이 | 2027-04-24',
      ),
    })
    expect(short(found).map((line) => line.split(' ').slice(0, 2).join(' '))).toEqual([
      'time:15:00 3/4',
      'date:2027-02-10 3/3',
      'date:2027-03-10 3/3',
      'date:2027-01-13 2/2',
      'amount:KRW:50000 2/2',
      'date:2027-04-24 2/2',
      'date:2027-04-14 2/2',
    ])
  })

  it('results of a quarter', () => {
    const found = suggestions({
      '1분기 보고서.docx': `기준일: 2027년 3월 31일
매출은 1,234,560,000원으로 지난해 같은 기간(1,102,000,000원)보다 12% 늘었다.
영업이익은 98,700,000원이다.`,
      '발표.pptx': `2027년 1분기 실적(3월 31일 기준)
매출 12억 3,456만 원
영업이익 9,870만 원`,
      '보도자료.docx': `배포일: 2027. 4. 15.(목)
매출 12억 3,456만 원, 지난해 1분기 11억 200만 원`,
      '실적표.xlsx': rows(
        '항목 | 2026년 1분기 | 2027년 1분기\n매출 | 1102000000 | 1234560000\n영업이익 | 81200000 | 98700000',
      ),
    })
    expect(short(found)).toEqual([
      'amount:KRW:1234560000 4/4 매출',
      'amount:KRW:1102000000 3/3 기간',
      'amount:KRW:98700000 3/3 영업이익',
      'date:2027-03-31 2/2 기준일',
    ])
  })
})

describe('a suggestion', () => {
  const twice = (text: string) => ({ 'a.txt': text, 'b.txt': `다른 문서 ${text}` })

  it('needs two documents, and shows a sentence of up to three', () => {
    expect(suggestions({ 'a.txt': '2027-03-13\n2027-03-13' })).toEqual([])
    const given = Object.fromEntries(
      ['a', 'b', 'c', 'd'].map((n) => [`${n}.txt`, `${n} 2027-03-13`]),
    )
    const [found] = suggestions(given)
    expect(found).toMatchObject({ documents: 4, places: 4, kind: 'date', value: '2027-03-13' })
    expect(found!.examples).toEqual(
      ['a', 'b', 'c'].map((n) => ({
        path: `${n}.txt`,
        before: `${n} `,
        hit: '2027-03-13',
        after: '',
      })),
    )
  })

  it('counts copies of one document once', () => {
    const lines = Array.from({ length: 10 }, (_, n) => `이 문서의 ${n}번째 줄입니다`)
    const first = [...lines, '2027-03-13'].join('\n')
    const copy = [...lines.slice(0, 8), '새로 쓴 줄입니다', '2027-03-13'].join('\n')
    const draft = [...lines.slice(0, 6), '새로 쓴 줄', '또 새로 쓴 줄', '2027-03-13'].join('\n')
    expect(suggestions({ 'a.txt': first, 'b.txt': copy })).toEqual([])
    expect(suggestions({ 'a.txt': first, 'b.txt': draft })).toHaveLength(1)
    // a short notice that quotes two lines of the plan is a document of its own
    const notice = [...lines.slice(0, 2), '3/13'].join('\n')
    expect(suggestions({ 'a.txt': first, 'b.txt': notice })).toHaveLength(1)
  })

  it('gives a date without a year the year it has elsewhere', () => {
    const keys = (given: Given) => suggestions(given).map(({ key }) => key)
    expect(keys(twice('3월 13일'))).toEqual([])
    expect(keys({ 'a.txt': '2027-03-13', 'b.txt': '3월 13일(금)' })).toEqual(['date:2027-03-13'])
    // 2027-03-13 is a Saturday, 2026-03-13 a Friday
    const years = '2026-03-13\n2026-03-13\n2027-03-13'
    expect(keys({ 'a.txt': years, 'b.txt': '3월 13일(토)' })).toEqual(['date:2027-03-13'])
    expect(keys({ 'a.txt': years, 'b.txt': '3월 13일' })).toEqual(['date:2026-03-13'])
  })

  it('is no value that is shared already, was, or was dismissed', () => {
    const given = twice('2027-03-13, 2027-03-21, 1,250,000원, 1,180,000원, $1,250,000')
    expect(suggestions(given, { shared: [DAY, BUDGET] }).map(({ key }) => key)).toEqual([
      'amount:USD:1250000',
    ])
    const dismissed = ['amount:USD:1250000', 'date:2027-03-13']
    expect(suggestions(given, { dismissed, shared: [BUDGET] }).map(({ key }) => key)).toEqual([
      'date:2027-03-21',
    ])
  })

  it('is not made by numbers alone, which only confirm an amount', () => {
    const number = [['합계', '1250000']]
    expect(suggestions({ 'a.xlsx': number, 'b.xlsx': number })).toEqual([])
    expect(suggestions({ 'a.txt': '1,250,000', 'b.txt': '1,250,000' })).toEqual([])
    const [found] = suggestions({ 'a.xlsx': number, 'b.txt': '예산 1,250,000원' })
    expect(found).toMatchObject({ documents: 2, places: 2, link: { path: 'a.xlsx' } })
  })

  it('offers no link to a cell whose row has no name', () => {
    const [found] = suggestions({ 'a.xlsx': [['', '1250000']], 'b.txt': '예산 1,250,000원' })
    expect(found!.documents).toBe(2)
    expect(found).not.toHaveProperty('link')
  })

  it('has the name most of them use, or none', () => {
    const named = (...texts: string[]) =>
      suggestions(Object.fromEntries(texts.map((text, n) => [`${n}.txt`, text])))[0]!.name
    expect(
      named('모임: 2027-03-13', '행사: 2027-03-13', '행사일은 2027-03-13', '3. 행사: 2027-03-13'),
    ).toBe('행사')
    expect(named('금 3,000원', '3,000원')).toBe('')
  })

  it('has a name of its own: the later of two with the same one has none', () => {
    const given = twice('일시: 2027-03-13 14:00')
    expect(suggestions(given).map(({ kind, name }) => [kind, name])).toEqual([
      ['date', '일시'],
      ['time', ''],
    ])
    const [time] = suggestions(given, { shared: [{ ...DAY, name: '일시', value: '2027-03-13' }] })
    expect(time).toMatchObject({ kind: 'time', name: '' })
  })
})
