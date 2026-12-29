import { describe, expect, it } from 'vitest'

import { joinedLines, stretches } from '../src/renderer/edit-journal'
import { workbookSaveRequestSchema } from '../src/shared/desktop-api'

const rows = (startRow: number, endRow: number) => ({
  ...{ startRow, endRow, startColumn: 0, endColumn: 5 },
})

describe('joinedLines', () => {
  it('joins the range per row Univer names for a change of many rows', () => {
    const ranges = Array.from({ length: 1000 }, (_unused, at) => rows(at + 1, at + 1))
    expect(joinedLines(ranges, 'row')).toEqual([[1, 1000]])
  })

  it('keeps ranges apart that do not follow one another', () => {
    expect(joinedLines([rows(1, 3), rows(5, 6), rows(7, 7), rows(2, 2)], 'row')).toEqual([
      [1, 3],
      [5, 7],
      [2, 2],
    ])
    expect(joinedLines([rows(0, 9)], 'column')).toEqual([[0, 5]])
  })

  it('leaves out what is no range', () => {
    expect(joinedLines([rows(NaN, NaN), rows(4, 2)], 'row')).toEqual([])
  })
})

describe('stretches', () => {
  it('gives lines of one value together and leaves out those without', () => {
    const sizes = [20, 20, 30, undefined, 30, null, null]
    expect([...stretches(10, 16, (line) => sizes[line - 10])]).toEqual([
      [10, 11, 20],
      [12, 12, 30],
      [14, 14, 30],
      [15, 16, null],
    ])
    expect([...stretches(3, 3, () => 5)]).toEqual([[3, 3, 5]])
    expect([...stretches(3, 5, () => undefined)]).toEqual([])
  })
})

describe('the save request', () => {
  const ops = workbookSaveRequestSchema.shape.structuralOps
  it.each([
    { kind: 'set-row-size', size: 30 },
    { kind: 'set-rows-hidden', hidden: true },
    { kind: 'set-rows-outline', level: 1 },
  ])('takes $kind for every row of a sheet', (op) => {
    const whole = [{ sheetId: 's', start: 0, end: 1_048_575, ...op }]
    expect(ops.safeParse(whole).success).toBe(true)
    expect(ops.safeParse([{ ...whole[0], end: 1_048_576 }]).success).toBe(false)
    expect(ops.safeParse([{ ...whole[0], start: 5, end: 4 }]).success).toBe(false)
  })
})
