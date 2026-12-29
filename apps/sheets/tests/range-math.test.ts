import { Rectangle, type IRange } from '@univerjs/core'
import { expect, test } from 'vitest'

import { installRangeMath } from '../src/renderer/range-math'

const univer = { merged: Rectangle.mergeRanges, cut: Rectangle.subtractMulti }
installRangeMath()

let seed = 7
const upTo = (count: number): number => {
  seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648
  return Math.floor((seed / 2_147_483_648) * count)
}
const someRanges = (count: number): IRange[] =>
  Array.from({ length: count }, () => {
    const [startRow, startColumn] = [upTo(12), upTo(9)]
    return {
      startRow,
      endRow: startRow + upTo(5),
      startColumn,
      endColumn: startColumn + upTo(4),
    }
  })
const copyOf = (ranges: readonly IRange[]): IRange[] => ranges.map((range) => ({ ...range }))

test('ranges are joined as Univer joins them', () => {
  for (let round = 0; round < 1_500; round += 1) {
    const ranges = someRanges(upTo(9))
    const theirs = copyOf(ranges)
    const expected = univer.merged(theirs)
    expect(Rectangle.mergeRanges(ranges)).toEqual(expected)
    // Univer sorts the list it is given on the way.
    expect(ranges).toEqual(theirs)
  }
})

test('ranges are cut as Univer cuts them', () => {
  for (let round = 0; round < 1_500; round += 1) {
    const [ranges, taken] = [someRanges(upTo(7)), someRanges(upTo(7))]
    const expected = univer.cut(copyOf(ranges), copyOf(taken))
    expect(Rectangle.subtractMulti(ranges, taken)).toEqual(expected)
  }
  const ranges = someRanges(4)
  expect(Rectangle.subtractMulti(ranges, [])).toBe(ranges)
})

test('whole columns, which Univer gives no rows, are left to it', () => {
  const column = { startRow: NaN, endRow: NaN, startColumn: 2, endColumn: 3 }
  expect(Rectangle.mergeRanges([{ ...column }])).toEqual(univer.merged([{ ...column }]))
  const cut = [{ startRow: 3, endRow: 4, startColumn: 2, endColumn: 2 }]
  expect(Rectangle.subtractMulti([{ ...column }], cut)).toEqual(univer.cut([{ ...column }], cut))
})

test('a hundred thousand rows of two kinds are told apart at once', () => {
  const rowsOf = (first: number): IRange[] =>
    Array.from({ length: 50_000 }, (_row, at) => ({
      startRow: first + at * 2,
      endRow: first + at * 2,
      startColumn: 1,
      endColumn: 3,
    }))
  const all = { startRow: 0, endRow: 99_999, startColumn: 0, endColumn: 4 }
  const [even, odd] = [rowsOf(0), rowsOf(1)]
  expect(Rectangle.mergeRanges([...even, ...odd])).toEqual([
    { startRow: 0, endRow: 99_999, startColumn: 1, endColumn: 3 },
  ])
  expect(Rectangle.subtractMulti(even, odd)).toEqual(even)
  // Both sides of each row that is cut, and each row between two of them.
  expect(Rectangle.subtractMulti([all], even)).toHaveLength(150_000)
}, 10_000)
