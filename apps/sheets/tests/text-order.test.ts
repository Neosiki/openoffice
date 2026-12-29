import { describe, expect, it } from 'vitest'

import { sortedRows } from '../src/renderer/sort-order'
import { comparable, comparableInAnyWidth, compareTexts } from '../src/renderer/text-order'
import { fromExcel } from './formula-sheet-harness'

/** Where these go depends on the language of the computer, or they are other spaces and dashes. */
const BY_LANGUAGE = /[\\\p{Cc}\u3000-\u30ff\u3400-\u9fff\u00a0‑–’°]/u
const inExcelsOrder = fromExcel<string>('excel-text-order').filter(
  (text) => !BY_LANGUAGE.test(text),
)

describe('the order of texts', () => {
  it('is that of a sort in Excel', () => {
    expect(inExcelsOrder.length).toBeGreaterThan(600)
    const behind = inExcelsOrder.filter(
      (text, at) => at > 0 && (compareTexts(inExcelsOrder[at - 1]!, text) ?? 0) > 0,
    )
    expect(behind).toEqual([])
  })

  it('is the one the grid is sorted in', () => {
    const mixed = inExcelsOrder.map((_text, at) => (at * 257) % inExcelsOrder.length)
    const rows = sortedRows(
      mixed.map((_text, row) => row),
      [{ column: 0, descending: false }],
      (row) => ({ v: inExcelsOrder[mixed[row]!]! }),
    )
    const sorted = rows.map((row) => inExcelsOrder[mixed[row]!]!)
    const behind = sorted.filter((text, at) => at > 0 && compareTexts(sorted[at - 1]!, text) === 1)
    expect(new Set(mixed).size).toBe(inExcelsOrder.length)
    expect(behind).toEqual([])
  })

  it('passes over hyphens and apostrophes until nothing else tells two texts apart', () => {
    expect(compareTexts('010-1234', '01012')).toBe(1)
    expect(compareTexts('coop', 'co-op')).toBe(-1)
    expect(compareTexts('co-op', 'coop1')).toBe(-1)
    expect(compareTexts('A-1', 'a-1')).toBe(0)
  })

  it.each([
    ['Straße', 'STRASSE'],
    ['æ', 'AE'],
    ['œuvre', 'oeuvre'],
    ['ﬁ', 'fi'],
    ['e\u0301', 'é'],
    ['a\u200d', 'A'],
    ['a\ufeff', 'a'],
    ['Σ', 'ς'],
  ])('takes %j and %j for the same', (left, right) => {
    expect(comparable(left)).toBe(comparable(right))
    expect(compareTexts(left, right)).toBe(0)
  })

  it.each([
    ['é', 'e'],
    ['a\u200b', 'a'],
    ['ａ', 'a'],
    ['가', '\u1100\u1161'],
    ['ø', 'o'],
    ['①', '1'],
  ])('tells %j from %j', (left, right) => {
    expect(comparable(left)).not.toBe(comparable(right))
  })

  it('takes letters of full and half width for the same where XLOOKUP does', () => {
    expect(comparableInAnyWidth('ＡＢ　１')).toBe('ab 1')
    expect(comparableInAnyWidth('ｱ')).toBe(comparableInAnyWidth('ア'))
    expect(comparableInAnyWidth('㎡')).toBe('m2')
    expect(comparableInAnyWidth('①')).toBe('①')
  })

  it('does not guess where the language of the computer decides', () => {
    expect(compareTexts('漢', '한글')).toBeNull()
    expect(compareTexts('a\\b', 'ab')).toBeNull()
  })
})
