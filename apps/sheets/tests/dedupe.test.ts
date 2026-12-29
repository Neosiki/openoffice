import { describe, expect, it } from 'vitest'

import { dedupeRows, splitDuplicates } from '../src/renderer/dedupe'

describe('splitDuplicates', () => {
  it('tells rows by their place, and keeps a header that comes again below', () => {
    const rows = [['Name'], ['a'], ['name'], ['A'], ['b']]
    const rowAt = (at: number) => rows[at]!
    expect(splitDuplicates(5, rowAt, true)).toEqual({ kept: [0, 1, 2, 4], repeated: [3] })
    expect(splitDuplicates(5, rowAt, false)).toEqual({ kept: [0, 1, 4], repeated: [2, 3] })
  })

  it('does not take a number for the text of it, nor cells for others side by side', () => {
    const rows = [
      [1, null],
      ['1', null],
      ['1null', ''],
      [true, 'x'],
      ['true', 'x'],
    ]
    expect(splitDuplicates(5, (at) => rows[at]!, false).repeated).toEqual([])
  })
})

describe('dedupeRows', () => {
  it('keeps the first occurrence and reports the removed count', () => {
    const { rows, removed } = dedupeRows(
      [
        ['a', 1],
        ['b', 2],
        ['a', 1],
        ['a', 2],
        ['b', 2],
      ],
      false,
    )
    expect(rows).toEqual([
      ['a', 1],
      ['b', 2],
      ['a', 2],
    ])
    expect(removed).toBe(2)
  })

  it('compares text case-insensitively', () => {
    const { rows, removed } = dedupeRows([['Apple'], ['APPLE'], ['apple ']], false)
    expect(rows).toEqual([['Apple'], ['apple ']])
    expect(removed).toBe(1)
  })

  it('never removes the header row and never matches against it', () => {
    const { rows, removed } = dedupeRows([['Name'], ['Name'], ['name']], true)
    expect(rows).toEqual([['Name'], ['Name']])
    expect(removed).toBe(1)
  })

  it('does not confuse types or nulls with equal string forms', () => {
    const { rows, removed } = dedupeRows(
      [[1, null], ['1', null], [null, null], [null, null], [true], ['true']],
      false,
    )
    expect(removed).toBe(1)
    expect(rows).toHaveLength(5)
  })
})
