import { CellValueType, type ICellData } from '@univerjs/core'
import { describe, expect, it } from 'vitest'

import { sortedRows } from '../src/renderer/sort-order'

const cellOf = (value: unknown): ICellData | undefined => {
  if (value === null) return undefined
  if (typeof value === 'number') return { v: value, t: CellValueType.NUMBER }
  if (typeof value === 'boolean') return { v: value ? 1 : 0, t: CellValueType.BOOLEAN }
  return { v: value as string, t: CellValueType.STRING }
}

function sorted(values: readonly unknown[], descending = false): unknown[] {
  const cells = values.map(cellOf)
  const rows = values.map((_value, row) => row)
  return sortedRows(rows, [{ column: 0, descending }], (row) => cells[row]).map(
    (row) => values[row],
  )
}

describe('sortedRows', () => {
  it('puts kinds of values in the order Excel does, blank cells last either way', () => {
    const values = [true, 'a', null, 5, '#N/A', false, -1, '', 'B', '#DIV/0!', null, 0.5, '가']
    expect(sorted(values)).toEqual([
      ...[-1, 0.5, 5, '', 'a', 'B', '가', false, true, '#N/A', '#DIV/0!', null, null],
    ])
    expect(sorted(values, true)).toEqual([
      ...['#N/A', '#DIV/0!', true, false, '가', 'B', 'a', '', 5, 0.5, -1, null, null],
    ])
  })

  it('compares texts as Excel does', () => {
    // As Excel 16 left them, from a list in another order.
    const symbols = [...' !#$%&(*./:;?@[^_{|}~£¥₩€+<=>', '0', '1', 'a', 'z', '가', '나']
    expect(sorted([...symbols].reverse())).toEqual(symbols)
    const marks = [
      ...['coop', "coo'p", 'coo-p-', 'coo--p-', "coo--'p", "co'o-'p", "co'o--p", "co'-op"],
      ...["c'oop", "c'oo-p'", 'c-oop', 'c-oo-p', "-c'oop", "-'co-op", '---coop', 'its', "it's"],
    ]
    expect(sorted([...marks].reverse())).toEqual(marks)
    expect(sorted(['a10', 'a2', 'a1', 'résumé', 'resume', '10', '2'])).toEqual([
      ...['10', '2', 'a1', 'a10', 'a2', 'resume', 'résumé'],
    ])
  })

  it('keeps rows that are the same in their order and goes on to the next rule', () => {
    const cells: Record<string, unknown>[] = [
      { a: 'x', b: 2 },
      { a: 'X', b: 1 },
      { a: 'b', b: 9 },
      { a: 'x', b: 1 },
    ]
    const at = (row: number, column: number) => cellOf(cells[row]![column === 0 ? 'a' : 'b'])
    const one = { column: 0, descending: false }
    expect(sortedRows([0, 1, 2, 3], [one], at)).toEqual([2, 0, 1, 3])
    expect(sortedRows([0, 1, 2, 3], [one, { column: 1, descending: false }], at)).toEqual([
      ...[2, 1, 3, 0],
    ])
    expect(sortedRows([1, 3, 0], [{ column: 1, descending: true }], at)).toEqual([0, 1, 3])
  })

  it('reads the text of a cell with formats of its own', () => {
    const rich = { p: { body: { dataStream: 'aa\r\n' } } } as unknown as ICellData
    const cells = [{ v: 'b' }, rich, { v: '7', t: CellValueType.FORCE_STRING }, { v: 9 }]
    const order = sortedRows([0, 1, 2, 3], [{ column: 0, descending: false }], (row) => cells[row])
    expect(order).toEqual([3, 2, 1, 0])
  })
})
