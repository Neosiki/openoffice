import { describe, expect, it } from 'vitest'

import { handleRibbonCommand, type RibbonCommandContext } from '../src/renderer/ribbon-actions'

/** The ribbon on a sheet of 1,000 × 26 with these ranges selected. */
function ribbon(areas: [number, number, number, number][]) {
  const run: unknown[] = []
  const worksheet = {
    getSheetId: () => 's1',
    getMaxRows: () => 1000,
    getMaxColumns: () => 26,
    getSelection: () => ({
      getActiveRangeList: () =>
        areas.map(([startRow, endRow, startColumn, endColumn]) => ({
          getRange: () => ({ startRow, endRow, startColumn, endColumn }),
        })),
    }),
  }
  const workbook = { getActiveSheet: () => worksheet, getActiveRange: () => null }
  const ctx = {
    univerRef: { current: { univerAPI: { getActiveWorkbook: () => workbook } } },
    lazyWorkbookRef: { current: {} },
    setMessage: () => undefined,
    runOps: async (ops: unknown[]) => {
      run.push(...ops)
      return { ok: true }
    },
  } as unknown as RibbonCommandContext
  return (command: string) => {
    run.length = 0
    handleRibbonCommand(ctx, command)
    return [...run]
  }
}

describe('the row and column buttons', () => {
  it('act on as many lines as are selected', () => {
    const press = ribbon([[99, 999, 1, 3]])
    expect(press('delete-row-here')).toEqual([
      { op: 'delete_rows', sheetId: 's1', row: 100, count: 901 },
    ])
    expect(press('insert-row-here')).toEqual([
      { op: 'insert_rows', sheetId: 's1', row: 100, count: 901 },
    ])
    expect(press('delete-col-here')).toEqual([
      { op: 'delete_cols', sheetId: 's1', column: 'B', count: 3 },
    ])
    expect(press('insert-col-here')).toEqual([
      { op: 'insert_cols', sheetId: 's1', column: 'B', count: 3 },
    ])
  })

  it('take every selected area, from the last to the first', () => {
    const press = ribbon([
      [2, 2, 0, 0],
      [8, 9, 0, 0],
    ])
    expect(press('delete-row-here')).toEqual([
      { op: 'delete_rows', sheetId: 's1', row: 9, count: 2 },
      { op: 'delete_rows', sheetId: 's1', row: 3, count: 1 },
    ])
  })

  it('insert one row before a whole column, for which there is no room', () => {
    const press = ribbon([[0, 999, 2, 2]])
    expect(press('insert-row-here')).toEqual([
      { op: 'insert_rows', sheetId: 's1', row: 1, count: 1 },
    ])
    expect(press('delete-row-here')).toEqual([
      { op: 'delete_rows', sheetId: 's1', row: 1, count: 1000 },
    ])
  })

  it('say to select a cell when none is', () => {
    expect(ribbon([])('delete-row-here')).toEqual([])
  })
})
