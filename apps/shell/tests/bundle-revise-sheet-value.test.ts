/** What a text or a number an AI gives becomes in a cell, by what the cell and its column hold */
import { describe, expect, it } from 'vitest'
import { expectedIn, readValue, type Stored } from '../src/main/projects/bundle/revise/sheet-value'
import { parseCell } from '../src/main/projects/bundle/files/sheet-refs'
import { workbook, type Cell } from './helpers/bundle-reader'
import { gridOf, LOOK, withLooks } from './helpers/bundle-sheet-command'

const styled = (value: number, look: keyof typeof LOOK): Cell => ({ value, style: LOOK[look] })
const grid = gridOf(
  withLooks(
    workbook({
      표: {
        A1: '날짜',
        B1: '금액',
        C1: '비율',
        D1: '시각',
        E1: '전화',
        F1: '2026',
        G1: '둘 다',
        H1: '천 원',
        I1: '제목',
        A2: styled(46459, 'date'),
        B2: styled(8000, 'price'),
        C2: styled(0.25, 'percent'),
        D2: styled(0.5, 'time'),
        E2: '010-1234-5678',
        F2: styled(100, 'price'),
        G2: styled(46459.5, 'both'),
        H2: styled(1_200_000, 'thousands'),
        B3: '○○○',
        E3: '010-2222-3333',
      },
    }),
  ),
)
const give = (cell: string, value: string | number): Stored =>
  readValue(value, expectedIn(grid, grid.sheets[0]!, parseCell(cell)!), grid.from1904)
const problem = expect.objectContaining({ problem: expect.any(String) })

describe('a cell that holds a value', () => {
  it.each<[string, string | number, Stored]>([
    ['A2', '2027-03-21', { number: 46467 }],
    ['A2', '2027. 3. 21.', { number: 46467 }],
    // without a year it is that of the date before
    ['A2', '3월 21일', { number: 46467 }],
    ['A2', '3월 21일~22일', { text: '3월 21일~22일' }],
    ['A2', '미정', { text: '미정' }],
    ['B2', '9,000원', { number: 9000 }],
    ['B2', '₩9,000', { number: 9000 }],
    ['B2', '120만 원', { number: 1_200_000 }],
    ['B2', '9000', { number: 9000 }],
    ['B2', -5.5, { number: -5.5 }],
    ['B2', '9,000원쯤', { text: '9,000원쯤' }],
    ['C2', '30%', { number: 0.3 }],
    ['C2', '7.5 %', { number: 0.075 }],
    ['C2', 0, { number: 0 }],
    ['D2', '오후 2시', { number: 14 / 24 }],
    ['G2', '2027-03-21 18:00', { number: 46467.75 }],
    ['G2', '2027-03-21', { number: 46467 }],
    ['H2', '1300000', { number: 1_300_000 }],
    ['H2', 1_300_000, { number: 1_300_000 }],
  ])('%s takes %j', (cell, value, stored) => {
    expect(give(cell, value)).toEqual(stored)
  })

  it.each<[string, string | number]>([
    ['A2', 46467],
    ['A2', '2027-13-45'],
    ['B2', '30%'],
    ['B2', '1.200.000'],
    ['C2', 30],
    ['C2', 0.3],
    ['C2', '30'],
    ['D2', '25:00'],
    // 1,300 is shown where 1,300,000 is stored
    ['H2', '1,300'],
  ])('%s does not take %j, which can be read in two ways or none', (cell, value) => {
    expect(give(cell, value)).toEqual(problem)
  })
})

describe('a cell with a text', () => {
  it.each<[string, string | number, Stored]>([
    // a number and a heading that are texts stay texts
    ['E2', '010-9999-0000', { text: '010-9999-0000' }],
    ['F1', '2027', { text: '2027' }],
    ['F1', 2027, { text: '2027' }],
    // a blank to fill in takes what the column has
    ['B3', '9,000원', { number: 9000, code: '#,##0"원"' }],
  ])('%s takes %j', (cell, value, stored) => {
    expect(give(cell, value)).toEqual(stored)
  })
})

describe('an empty cell', () => {
  it.each<[string, string | number, Stored]>([
    ['A3', '2027-03-21', { number: 46467, code: 'yyyy-mm-dd' }],
    ['A3', 3, { number: 3 }],
    ['B4', 9000, { number: 9000, code: '#,##0"원"' }],
    ['C3', '30%', { number: 0.3, code: '0%' }],
    ['E4', '01012345678', { text: '01012345678' }],
    ['E4', 119, { text: '119' }],
    // one heading alone says nothing about the column
    ['I2', '1,200', { number: 1200 }],
    ['I2', '0042', { text: '0042' }],
    ['I2', '20260001-12', { text: '20260001-12' }],
    ['I2', '2027-03-21', { text: '2027-03-21' }],
    ['Z9', '글', { text: '글' }],
  ])('%s takes %j as its column does', (cell, value, stored) => {
    expect(give(cell, value)).toEqual(stored)
  })
})
