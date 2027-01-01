/** What formulas say after rows moved, and which ranges take new rows in */
import { describe, expect, it } from 'vitest'
import {
  formulaProblem,
  grown,
  inRow,
  moved,
  readsCell,
} from '../src/main/projects/bundle/revise/sheet-formula'

describe('a formula after rows moved', () => {
  const insert = { sheet: '내 표', kind: 'insert', after: 3, count: 2 } as const
  it.each([
    ['SUM(A1:A5)+A3+A4', '내 표', 'SUM(A1:A7)+A3+A6'],
    ['\'내 표\'!$B$4&"A4"', '요약', '\'내 표\'!$B$6&"A4"'],
    ['A4', '요약', 'A4'],
    ['SUM(표1[A4])', '내 표', 'SUM(표1[A4])'],
  ])('%s on %s', (formula, own, now) => {
    expect(moved(formula, own, insert)).toBe(now)
  })
})

describe('a range at the edge of new rows', () => {
  const news = { sheet: '표', after: 5, count: 2, columns: new Set([4]) }
  const grow = (formula: string, row = 6, sheet = '표') =>
    grown(formula, { sheet, row }, news, 'end')

  it.each([
    ['SUM(D2:D5)', 'SUM(D2:D7)'],
    ['SUM($D$2:$D$5)/COUNT(D2:D5)', 'SUM($D$2:$D$7)/COUNT(D2:D7)'],
    ['VLOOKUP("a",A2:E5,4,0)', 'VLOOKUP("a",A2:E7,4,0)'],
    ['"D2:D5"&D5', '"D2:D5"&D5'],
    // another column, another end, cells side by side, another sheet
    ['SUM(C2:C5)', 'SUM(C2:C5)'],
    ['SUM(D2:D4)', 'SUM(D2:D4)'],
    ['MATCH(1,A5:E5,0)', 'MATCH(1,A5:E5,0)'],
    ['SUM(다른!D2:D5)', 'SUM(다른!D2:D5)'],
  ])('%s', (formula, now) => {
    expect(grow(formula)).toBe(now)
  })

  it('grows on other sheets by the name of the sheet', () => {
    expect(grow('SUM(표!D2:D5,D2:D5)', 1, '요약')).toBe('SUM(표!D2:D7,D2:D5)')
  })

  it('stays when it is a running total that ends in its own row', () => {
    expect(grow('SUM(D$2:D5)', 5)).toBe('SUM(D$2:D5)')
    expect(grow('D5/SUM(D$2:D$5)', 5)).toBe('D5/SUM(D$2:D$7)')
  })

  it('begins with new rows above it', () => {
    // the rows are in already, so the range stands two rows lower
    expect(grown('SUM(D8:D12)', { sheet: '표', row: 13 }, news, 'start')).toBe('SUM(D6:D12)')
    expect(grown('SUM(D9:D12)', { sheet: '표', row: 13 }, news, 'start')).toBe('SUM(D9:D12)')
  })
})

it('a formula of a new row names its own number', () => {
  expect(inRow('SUM(D$2:D{row})&"{row}"', 6)).toBe('SUM(D$2:D6)&"{row}"')
})

it('a cell is read by itself, in a range, and by the name of its sheet', () => {
  const cell = { row: 3, column: 2 }
  expect(readsCell('A1+$B$3', '표', '표', cell)).toBe(true)
  expect(readsCell('SUM(A1:C9)', '표', '표', cell)).toBe(true)
  expect(readsCell('SUM(A1:C9)', '요약', '표', cell)).toBe(false)
  expect(readsCell("'표'!B3", '요약', '표', cell)).toBe(true)
  expect(readsCell('"B3"&B30', '표', '표', cell)).toBe(false)
})

it('a formula that opens something is no formula for an AI', () => {
  expect(formulaProblem('SUM(A1:A3)*1.1')).toBeNull()
  for (const formula of [
    'HYPERLINK("https://a.example","x")',
    "cmd|'/c calc'!A0",
    '[1]표!A1',
    'A1&\u0000',
  ]) {
    expect(formulaProblem(formula)).not.toBeNull()
  }
})
