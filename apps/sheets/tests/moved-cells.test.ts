/** References after cells were moved. The expectations are what Excel made of them. */
import { describe, expect, it } from 'vitest'

import {
  movedFormula,
  movedRange,
  referencedCells,
  sheetQualifier,
  type CellMove,
} from '../src/renderer/moved-cells'
import { fromExcel } from './formula-sheet-harness'

interface Moved {
  readonly op: string
  /** The first row and column, and how many. */
  readonly src: readonly [row: number, column: number, height: number, width: number]
  readonly to: readonly [row: number, column: number] | null
  readonly refs: readonly (readonly [before: string, after: string])[]
}

function moveOf({ op, src, to }: Moved): CellMove {
  const [row, column, height, width] = src
  const range = {
    ...{ startRow: row, endRow: row + height - 1 },
    ...{ startColumn: column, endColumn: column + width - 1 },
  }
  const here = { range, fromSheet: 'S', toSheet: 'S' }
  switch (op) {
    case 'down':
      return { ...here, kind: 'insert', down: height, right: 0 }
    case 'right':
      return { ...here, kind: 'insert', down: 0, right: width }
    case 'up':
      return { ...here, kind: 'delete', down: -height, right: 0 }
    case 'left':
      return { ...here, kind: 'delete', down: 0, right: -width }
  }
  const cut = { ...here, kind: 'cut' as const, down: to![0] - row, right: to![1] - column }
  // To another sheet, or from one onto this.
  return op === 'cutsheet'
    ? { ...cut, toSheet: 'T' }
    : op === 'over'
      ? { ...cut, fromSheet: 'T' }
      : cut
}

describe('movedFormula', () => {
  const cases = fromExcel<Moved>('excel-moved-references')

  it.each([...new Set(cases.map(({ op }) => op))])('follows cells as Excel does: %s', (op) => {
    const wrong = cases
      .filter((moved) => moved.op === op)
      .flatMap((moved) =>
        moved.refs.flatMap(([reference, excel]) => {
          const { text } = movedFormula(`=COUNTA(S!${reference})`, moveOf(moved), 'F', false)
          return text === excel ? [] : [{ ...moved, refs: reference, excel, text }]
        }),
      )
    expect(wrong).toEqual([])
  })

  const range = { startRow: 1, endRow: 3, startColumn: 1, endColumn: 1 }
  const cut: CellMove = { kind: 'cut', range, down: 5, right: 2, fromSheet: 'S', toSheet: 'S' }

  it('goes along with what it reads, wherever it is', () => {
    expect(movedFormula('=B2+$B$4', cut, 'S', false)).toEqual({ text: '=D7+$D$9', changed: false })
    expect(movedFormula('=SUM(B2:B4)&"B2"', cut, 'S', true).text).toBe('=SUM(D7:D9)&"B2"')
    expect(movedFormula('=B2', cut, 'Other', false).text).toBe('=B2')
    expect(movedFormula('=s!B2', cut, 'Other', false).text).toBe('=s!D7')
  })

  it('has lost what was written over', () => {
    expect(movedFormula('=D8', cut, 'S', false)).toEqual({ text: '=#REF!', changed: true })
  })

  it('names the sheet its cells stayed on when it goes to another', () => {
    const away: CellMove = { ...cut, toSheet: '3월 자료' }
    expect(movedFormula('=A1+B2', away, 'S', true).text).toBe('=S!A1+D7')
    expect(movedFormula('=B2', away, 'S', false).text).toBe("='3월 자료'!D7")
    expect(movedFormula("='3월 자료'!A1+S!B2", away, 'Other', false).text).toBe(
      "='3월 자료'!A1+'3월 자료'!D7",
    )
  })
})

describe('movedRange', () => {
  it('gives null for cells that are gone', () => {
    const range = { startRow: 4, endRow: 6, startColumn: 0, endColumn: 2 }
    const move: CellMove = {
      ...{ kind: 'delete', range, down: -3, right: 0 },
      ...{ fromSheet: 'S', toSheet: 'S' },
    }
    expect(movedRange({ ...range, startRow: 5 }, move)).toBeNull()
    expect(movedRange({ ...range, endRow: 9 }, move)).toEqual({ ...range, endRow: 6 })
  })
})

describe('referencedCells', () => {
  it('reads cells, columns and rows', () => {
    expect(referencedCells('$C$5:B2')).toMatchObject({
      ...{ startRow: 1, endRow: 4, startColumn: 1, endColumn: 2 },
      whole: null,
    })
    expect(referencedCells('C:$B')).toMatchObject({
      ...{ startRow: 0, startColumn: 1, endColumn: 2 },
      whole: 'columns',
    })
    expect(referencedCells('7:$3')).toMatchObject({ startRow: 2, endRow: 6, whole: 'rows' })
  })
})

describe('sheetQualifier', () => {
  it.each([
    ['Data', 'Data'],
    ['자료', '자료'],
    ['3월', "'3월'"],
    ["it's", "'it''s'"],
    ['A1', "'A1'"],
    ['R1C1', "'R1C1'"],
    ['true', "'true'"],
    ['a b', "'a b'"],
  ])('writes %s as %s', (name, text) => {
    expect(sheetQualifier(name)).toBe(text)
  })
})
