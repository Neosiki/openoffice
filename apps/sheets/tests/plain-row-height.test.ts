/** Rows are fitted by the font of their cells; only the cells whose text has to be laid out are measured. */
import { WrapStrategy, type ICellData, type IStyleData } from '@univerjs/core'
import { FontCache } from '@univerjs/engine-render'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { installPlainRowHeights, type RowFitSkeletonLike } from '../src/renderer/plain-row-height'

const styles: Record<string, IStyleData> = {
  small: { fs: 10 },
  big: { fs: 30 },
  wrapped: { fs: 10, tb: WrapStrategy.WRAP },
}

function fit(
  rows: Record<number, Record<number, ICellData>>,
  given: {
    readonly merges?: { row: number; column: number; rows: number }[]
    readonly rowStyles?: number[]
    readonly measured?: number[]
  } = {},
) {
  const { merges = [], rowStyles = [], measured = [] } = given
  const inMerge = (row: number, column: number) =>
    merges.find((one) => row >= one.row && row < one.row + one.rows && column === one.column)
  const measure = vi.fn((_row: number, _column: number) => 77)
  const inFull = vi.fn((_row: number) => 99)
  const matrix = { getRow: (row: number) => rows[row] }
  const skeleton = {
    worksheet: {
      getCellMatrix: () => matrix,
      getRowStyle: (row: number) => (rowStyles.includes(row) ? styles.big : undefined),
      getColumnStyle: () => undefined,
      getComposedCellStyleByCellData: (_row: number, _column: number, cell: ICellData) =>
        styles[cell.s as string] ?? {},
      getMergeData: () => merges,
      getMergedCell: (row: number, column: number) => inMerge(row, column) ?? null,
    },
    _worksheetData: { defaultRowHeight: 20 } as { defaultRowHeight: number } | null,
    calculateAutoHeightForCell: measure,
    _calculateRowAutoHeight: inFull as (row: number) => number,
    calculateAutoHeightInRange: () => ['asked'],
  }
  installPlainRowHeights(
    () => (column) => measured.includes(column),
    skeleton as unknown as RowFitSkeletonLike,
  )
  return {
    skeleton,
    measure,
    inFull,
    height: (row: number) => skeleton._calculateRowAutoHeight(row),
  }
}

describe('installPlainRowHeights', () => {
  beforeEach(() => {
    vi.spyOn(FontCache, 'getMeasureText').mockImplementation((_text, font) => {
      const size = Number(/(\d+)pt/.exec(font)?.[1] ?? 10)
      return { fontBoundingBoxAscent: size, fontBoundingBoxDescent: 0 } as never
    })
  })
  afterEach(() => vi.restoreAllMocks())

  it('goes by the highest font of the cells that hold something, without measuring any', () => {
    const { height, measure } = fit({
      1: { 0: { v: 'a', s: 'small' }, 3: { v: 1, s: 'big' } },
      2: { 0: { v: 'a', s: 'small' }, 3: { s: 'big' } },
    })
    expect(height(1)).toBeGreaterThan(30)
    expect(height(2)).toBe(20)
    expect(height(5)).toBe(20)
    expect(measure).not.toHaveBeenCalled()
  })

  it('measures wrapped texts, cells with parts of their own and cells under validation', () => {
    const { height, measure } = fit(
      { 1: { 0: { v: 'a', s: 'wrapped' }, 1: { p: {} as never }, 2: { v: 'a' }, 3: { v: 'a' } } },
      { measured: [2] },
    )
    expect(height(1)).toBe(77)
    expect(measure.mock.calls).toEqual([
      [1, 0],
      [1, 1],
      [1, 2],
    ])
  })

  it('leaves to Univer only the rows with merged cells or a format of their own', () => {
    // One merged cell in a column of half a million rows used to have all of them measured.
    const rows = { 1: { 0: { v: 'a' } }, 2: { 0: { v: 'b' } }, 3: { 0: { v: 'c' } } }
    const merges = [{ row: 2, column: 0, rows: 1 }]
    const { height, inFull } = fit(rows, { merges, rowStyles: [3] })
    expect([1, 2, 3].map(height)).toEqual([20, 99, 99])
    expect(inFull.mock.calls).toEqual([[2], [3]])
  })

  it('answers with nothing once the workbook is closed', () => {
    const { skeleton } = fit({})
    expect(skeleton.calculateAutoHeightInRange()).toEqual(['asked'])
    skeleton._worksheetData = null
    expect(skeleton.calculateAutoHeightInRange()).toEqual([])
  })
})
