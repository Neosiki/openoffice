import { describe, expect, it } from 'vitest'
import { verifyInfographicRequest, type InfographicRow } from '../src/infographics/index'

const row = (
  label: string,
  value: number,
  evidence: string,
  more: Partial<InfographicRow> = {},
) => ({
  label,
  text: '',
  value,
  unit: '',
  period: '',
  evidence,
  ...more,
})
const check = (text: string, rows: InfographicRow[], title = '지역별 비용', kind = 'bar') =>
  verifyInfographicRequest({ kind, title, sample: false, rows }, [{ name: '실적.xlsx', text }])
const reasons = (r: ReturnType<typeof check>) =>
  r.ok ? '' : r.problems.map((p) => p.reason).join('\n')

// the way the app's reader writes a sheet, a Markdown table, and tabs
const SHEET = '# Sheet1\n지역 | 매출 | 비용\n서울 | 120 | 130\n부산 | 80 | 90'
const MARKDOWN =
  '| 지역 | 매출 | 비용 |\n| --- | ---: | ---: |\n| 서울 | 120 | 130 |\n| 부산 | 80 | 90 |'
const TABS = '지역\t매출\t비용\n서울\t120\t130\n부산\t80\t90'

describe('a value from a table', () => {
  it.each([
    ['sheet', SHEET, '서울 | 120 | 130', '부산 | 80 | 90'],
    ['Markdown', MARKDOWN, '| 서울 | 120 | 130 |', '| 부산 | 80 | 90 |'],
    ['tabs', TABS, '서울\t120\t130', '부산 80 90'],
  ])('is taken from the second number column of a %s', (_name, text, seoul, busan) => {
    const r = check(text, [row('서울', 130, seoul), row('부산', 90, busan)])
    expect(reasons(r)).toBe('')
  })

  it('takes a quote that runs from the header to the line', () => {
    const quote = '지역 | 매출 | 비용\n서울 | 120 | 130\n부산 | 80 | 90'
    expect(check(SHEET, [row('서울', 130, quote), row('부산', 90, quote)]).ok).toBe(true)
  })

  it('keeps its columns when the corner or cells between are empty', () => {
    // the reader drops nothing at the front and writes a long empty run as its count
    const corner = '# Sheet1\n | 매출 | 비용\n서울 | 120 | 130\n부산 | 80 | 90'
    const seoul = row('서울', 130, '서울 | 120 | 130')
    expect(check(corner, [seoul, row('부산', 90, '부산 | 80 | 90')]).ok).toBe(true)
    const sales = [row('서울', 130, '서울 | 120 | 130'), row('부산', 90, '부산 | 80 | 90')]
    expect(check(corner, sales, '지역별 매출').ok).toBe(false)
    const names = Array.from({ length: 9 }, (_, i) => `항목${'가나다라마바사아자'[i]}`).join(' | ')
    const wide = `지역 | ${names} | 비용 | 매출\n서울 | (9 empty) | 130 | 120\n부산 | (9 empty) | 90 | 80`
    const far = [
      row('서울', 120, '서울 | (9 empty) | 130 | 120'),
      row('부산', 80, '부산 | (9 empty) | 90 | 80'),
    ]
    expect(check(wide, far, '지역별 매출').ok).toBe(true)
    expect(check(wide, far, '지역별 비용').ok).toBe(false)
  })

  it('refuses the number of another column, line or nowhere', () => {
    const line = '서울 | 120 | 130'
    const busan = row('부산', 90, '부산 | 80 | 90')
    expect(check(SHEET, [row('서울', 90, line), busan]).ok).toBe(false)
    expect(check(SHEET, [row('서울', 131, line), busan]).ok).toBe(false)
    expect(check(SHEET, [row('대구', 130, line), busan]).ok).toBe(false)
  })

  it('says which column to name when the request does not name it', () => {
    const r = check(
      SHEET,
      [row('서울', 130, '서울 | 120 | 130'), row('부산', 90, '부산 | 80 | 90')],
      '지역별 매출',
    )
    expect(reasons(r)).toContain('the column "비용"')
  })

  it('takes the column from the period or the label, and its unit from the header', () => {
    const years = '지점 | 2022년 | 2023년 (억원)\n강남 | 10 | 12\n서초 | 20 | 21'
    const r = check(
      years,
      [
        row('강남', 12, '강남 | 10 | 12', { period: '2023년', unit: '억원' }),
        row('서초', 21, '서초 | 20 | 21', { period: '2023년', unit: '억원' }),
      ],
      '지점 실적',
    )
    expect(reasons(r)).toBe('')
    const months = '월 | 매출 | 비용\n1월 | 5 | 6\n2월 | 7 | 8'
    const line = check(
      months,
      [
        row('비용', 6, '1월 | 5 | 6', { period: '1월' }),
        row('비용', 8, '2월 | 7 | 8', { period: '2월' }),
      ],
      '월별 추이',
      'line',
    )
    expect(reasons(line)).toBe('')
  })

  it('asks for the unit a cell writes', () => {
    const text = '지역 | 매출 | 비용\n서울 | 120억원 | 130억원\n부산 | 80억원 | 90억원'
    const rows = (unit: string) => [
      row('서울', 130, '서울 | 120억원 | 130억원', { unit }),
      row('부산', 90, '부산 | 80억원 | 90억원', { unit }),
    ]
    expect(check(text, rows('억원')).ok).toBe(true)
    expect(check(text, rows('')).ok).toBe(false)
    expect(check(text, rows('만원')).ok).toBe(false)
  })

  it('refuses a name that two quoted lines give different numbers for', () => {
    const text = '지역 | 매출 | 비용\n서울 | 1 | 2\n서울 | 3 | 4\n부산 | 5 | 6'
    const quote = '서울 | 1 | 2\n서울 | 3 | 4'
    expect(check(text, [row('서울', 2, quote), row('부산', 6, '부산 | 5 | 6')]).ok).toBe(false)
  })

  it('goes by the header of its own table when two stand on top of each other', () => {
    const text =
      '지역 | 매출 | 비용\n서울 | 120 | 130\n지역 | 매장 | 직원\n서울 | 3 | 40\n부산 | 2 | 25'
    const staff = [row('서울', 40, '서울 | 3 | 40'), row('부산', 25, '부산 | 2 | 25')]
    expect(check(text, staff, '지역별 비용').ok).toBe(false)
    expect(check(text, staff, '지역별 직원').ok).toBe(true)
  })
})
