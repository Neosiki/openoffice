/** Cells that shared values are linked to: their stored values, and finding them again */
import { describe, expect, it } from 'vitest'
import { amountCellsIn, readLinkedCells } from '../src/main/projects/bundle/linked-cells'
import { STYLE, workbook, type Cell } from './helpers/bundle-reader'

const budget = (total: Cell, more: Record<string, Cell> = {}) =>
  workbook({
    안내: { A1: '예산안' },
    집계: { A1: '항목', B1: '금액', A2: '식비', B2: 250_000, A3: '합계', B3: total, ...more },
  })
const total = { formula: 'SUM(B2:B2)', result: 1_250_000 }
const link = (cell: string, label = '합계', sheet = '집계') => ({ sheet, cell, label })
const read = (bytes: Uint8Array, ...links: ReturnType<typeof link>[]) =>
  readLinkedCells(bytes, links)!

describe('the cells that hold an amount', () => {
  it('are numbers of any origin, with the name of their row', () => {
    const bytes = budget(total, {
      C3: 1_250_000.4,
      A4: '날짜',
      B4: { value: 1_250_000, style: STYLE.date },
      B5: { formula: 'B3*1', result: 1_249_999.9999999998 },
    })
    expect(amountCellsIn(bytes, [1_250_000, 250_000, 7])).toEqual([
      { value: 250_000, sheet: '집계', cell: 'B2', label: '식비' },
      { value: 1_250_000, sheet: '집계', cell: 'B3', label: '합계' },
      { value: 1_250_000, sheet: '집계', cell: 'B5', label: '' },
    ])
    expect(amountCellsIn(new Uint8Array(9), [1])).toEqual([])
  })

  it('are not told a thousand times', () => {
    const rows = Object.fromEntries(Array.from({ length: 300 }, (_, n) => [`B${n + 1}`, 5000]))
    expect(amountCellsIn(workbook({ 표: rows }), [5000])).toHaveLength(100)
  })
})

describe('a linked cell', () => {
  it('has the value its formula had when the file was saved', () => {
    expect(read(budget(total), link('B3'))).toEqual([
      { status: 'ok', cell: 'B3', label: '합계', kind: 'amount', value: 1_250_000 },
    ])
  })

  it('has the kind its format shows', () => {
    const bytes = budget(1, {
      A4: '일시',
      B4: { value: 46_459, style: STYLE.date },
      C4: { value: 14 / 24, style: STYLE.time },
      D4: { value: 46_459 + 14 / 24, style: STYLE.both },
    })
    expect(read(bytes, link('B4', '일시'), link('C4', '일시'), link('D4', '일시'))).toMatchObject([
      { kind: 'date', value: '2027-03-13' },
      { kind: 'time', value: '14:00' },
      { kind: 'date', value: '2027-03-13', time: '14:00' },
    ])
  })

  it('is found again by the name of its row', () => {
    const moved = workbook({
      집계: { A2: '식비', B2: 1, A3: '인쇄비', B3: 2, A4: '강사비', B4: 3, A5: '합계', B5: 6 },
    })
    expect(read(moved, link('B3'))).toEqual([
      { status: 'ok', cell: 'B5', label: '합계', kind: 'amount', value: 6 },
    ])
    expect(read(moved, link('B3', '교통비'))).toEqual([{ status: 'lost' }])
    // the text left of the cell names it, not one right of it
    expect(read(workbook({ 집계: { B1: 3, C1: '합계' } }), link('B1'))).toEqual([
      { status: 'lost' },
    ])
    expect(read(workbook({ 집계: { B1: 3 } }), link('B1', ''))).toMatchObject([{ status: 'ok' }])
  })

  it('is lost when two rows have the name, unless one is where it was', () => {
    const twice = { A2: '합계', B2: 1, A5: '합계', B5: 6 }
    expect(read(workbook({ 집계: twice }), link('B3'))).toEqual([{ status: 'lost' }])
    expect(read(workbook({ 집계: twice }), link('B5'))).toMatchObject([{ value: 6 }])
  })

  it('says why it has no value', () => {
    const bytes = budget('미정', {
      A4: '빈 칸',
      A5: '없는 결과',
      B5: { formula: 'B9' },
      A6: '소수',
      B6: 1.5,
      A7: '음수',
      B7: -3,
      A8: '글 결과',
      B8: { formula: 'X()', result: '3만 원' },
    })
    expect(
      read(
        bytes,
        link('B3'),
        link('B4', '빈 칸'),
        link('B5', '없는 결과'),
        link('B6', '소수'),
        link('B7', '음수'),
        link('B8', '글 결과'),
        link('B3', '합계', '다른 시트'),
      ).map(({ status }) => status),
    ).toEqual([
      'not-a-number',
      'empty',
      'empty',
      'not-a-number',
      'not-a-number',
      'not-a-number',
      'lost',
    ])
    expect(readLinkedCells(new Uint8Array(9), [link('B3')])).toBeNull()
  })
})
