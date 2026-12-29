/** Texts as numbers. The expectations are those of Excel on a Korean computer, in 2026. */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import { doubt, soughtNumber, textNumber, UNSURE } from '../src/renderer/text-numbers'
import { fromExcel, isAlike } from './formula-sheet-harness'

const NOT_SURE = 'depends on the computer'
const read = (text: string, how = textNumber): number | null | typeof NOT_SURE => {
  try {
    return how(text)
  } catch (error) {
    if (error !== UNSURE) throw error
    return NOT_SURE
  }
}

beforeAll(() => {
  // A day without a year is one of this year.
  vi.useFakeTimers({ now: new Date(2026, 11, 27) })
})
afterAll(() => {
  vi.useRealTimers()
})

describe('textNumber', () => {
  it('takes a text for the number Excel takes it for, or leaves it open', () => {
    const isRight = ([text, excel]: [string, number | null]): boolean => {
      const here = read(text)
      if (here !== NOT_SURE) return isAlike(here, excel)
      const mayBe = doubt(text)
      // Null: any number at all.
      return excel === null || !mayBe || mayBe.some((number) => isAlike(number, excel))
    }
    const texts = fromExcel<[string, number | null]>('excel-numbers-in-texts')
    expect(texts.length).toBeGreaterThan(500)
    expect(texts.filter((one) => !isRight(one))).toEqual([])
  })

  it.each([
    ['010-1234-5678', null],
    ['123-45-67890', null],
    ['1588-1234', null],
    ['84970E', null],
    ['E101', null],
    ['3월', null],
    ['1.2.3.4', null],
    ['9:30', 0.3958333333333333],
    ['25:30', 1.0625],
    ['9 PM', 0.875],
    ['2021-03-05 24:00', 44261],
    ['1,234.5', 1234.5],
    ['１２３', 123],
    ['5\u00a0', null],
  ])('is sure about %s', (text, number) => {
    expect(read(text)).toBe(number)
  })

  it.each(['3/4', '1-2', '2021.03.05', '₩1,000', 'Mar 5', '1.5,3'])('leaves %s open', (text) => {
    expect(read(text)).toBe(NOT_SURE)
  })

  it('reads 15 digits and takes zeros for the rest, as Excel does', () => {
    expect(read('1234567890123456')).toBe(1234567890123450)
    expect(read('0.12345678901234567')).toBe(0.123456789012345)
    expect(read('0.000000000000000123')).toBe(1.23e-16)
    expect(read('1E400')).toBeNull()
  })
})

describe('soughtNumber', () => {
  it('takes a date or a time after a space for a mere text', () => {
    expect(read(' 9:30', soughtNumber)).toBeNull()
    expect(read(' 2021-03-05', soughtNumber)).toBeNull()
    expect(read('2021-03-05 ', soughtNumber)).toBe(44260)
    expect(read(' 5', soughtNumber)).toBe(5)
  })
})

describe('doubt', () => {
  it('names the numbers a text may stand for', () => {
    expect(doubt('1-2')).toEqual(expect.arrayContaining([46024, 46054]))
    expect(doubt('010-1234-5678')).toBeUndefined()
    expect(doubt('품목 5')).toBeUndefined()
    expect(doubt('1,000E2')).toBeNull()
  })
})
