/**
 * One edit can cover every row of a sheet: deleting old records, or a filter
 * that leaves a few of many rows. A save is checked in the preload and again in
 * the main process, and neither may refuse such an edit: the journal keeps it,
 * so every later save would fail as well.
 */
import { describe, expect, it, vi } from 'vitest'

import { packCells } from '../src/shared/cell-list'
import { workbookSaveRequestSchema } from '../src/shared/desktop-api'
import type { DesktopApi, WorkbookSaveRequest } from '../src/shared/desktop-api'

const { exposed, invoke } = vi.hoisted(() => ({
  exposed: {} as Record<string, unknown>,
  invoke: vi.fn(),
}))
vi.mock('electron', () => ({
  contextBridge: {
    exposeInMainWorld: (name: string, api: unknown) => {
      exposed[name] = api
    },
  },
  ipcRenderer: { invoke, on: vi.fn(), off: vi.fn(), send: vi.fn(), removeListener: vi.fn() },
  webFrame: {},
  webUtils: {},
}))

const SHEET_ROWS = 1_048_576
const EMPTY: WorkbookSaveRequest = {
  sessionId: '5d4f6f7a-1c2b-4e3d-9a8f-0b1c2d3e4f5a',
  mode: 'save',
  edits: [],
  structuralOps: [],
  chartEdits: [],
  visualEdits: [],
  visualAdditions: [],
  tableAdditions: [],
  pivotAdditions: [],
  sheetOps: [],
  sheetOrder: [],
  filterStates: [],
  hyperlinkEdits: [],
  cfStates: [],
  dvStates: [],
  pageSetupStates: [],
  noteStates: [],
  formulaValues: [],
  pivotCacheRefreshPaths: [],
  pivotRefreshUpdates: [],
  sheetProtections: [],
  sparklineAdditions: [],
  definedNamesState: null,
  themeState: null,
  workbookProtectionState: null,
  protectedRangeStates: [],
}

/** The request as the main process gets it, or the error that refuses the save. */
async function save(changes: Partial<WorkbookSaveRequest>): Promise<WorkbookSaveRequest> {
  // What Electron adds to a preload's process.
  Object.assign(process, { getSystemMemoryInfo: () => ({ total: 16 * 1024 * 1024 }) })
  await import('../src/preload/index')
  const answer = new Error('the main process has the request')
  invoke.mockReset().mockRejectedValue(answer)
  const desktopApi = exposed['desktopApi'] as DesktopApi
  await expect(desktopApi.saveWorkbookEdits({ ...EMPTY, ...changes })).rejects.toBe(answer)
  return workbookSaveRequestSchema.parse(invoke.mock.calls[0]![1])
}

describe('a save with an edit that covers a whole sheet', () => {
  it.each([
    { sheetId: 's1', kind: 'remove-rows', index: 1, count: SHEET_ROWS - 1 },
    { sheetId: 's1', kind: 'insert-rows', index: 0, count: SHEET_ROWS },
    { sheetId: 's1', kind: 'move-rows', index: 1, count: SHEET_ROWS - 2, before: SHEET_ROWS },
    { sheetId: 's1', kind: 'set-row-size', start: 0, end: SHEET_ROWS - 1, size: 30 },
    { sheetId: 's1', kind: 'set-rows-hidden', start: 1, end: SHEET_ROWS - 1, hidden: true },
    { sheetId: 's1', kind: 'set-rows-outline', start: 1, end: SHEET_ROWS - 1, level: 1 },
  ] as const)('takes $kind', async (op) => {
    expect((await save({ structuralOps: [op] })).structuralOps).toEqual([op])
  })

  it('takes a filter that hides every row below the header', async () => {
    const range = { startRow: 0, startColumn: 0, endRow: SHEET_ROWS - 1, endColumn: 3 }
    const state = {
      sheetId: 's1',
      filter: { range, columns: [{ colId: 0, values: ['nothing has this'] }] },
      hiddenRows: Array.from({ length: SHEET_ROWS - 1 }, (_, index) => index + 1),
      visibilityRange: range,
    }
    expect((await save({ filterStates: [state] })).filterStates[0]?.hiddenRows).toHaveLength(
      SHEET_ROWS - 1,
    )
  })

  it('takes a sort of every row', async () => {
    const area = { startRow: 0, startColumn: 0, endRow: SHEET_ROWS - 1, endColumn: 9 }
    const from = Array.from({ length: SHEET_ROWS }, (_, index) => SHEET_ROWS - 1 - index)
    const op = { sheetId: 's1', kind: 'reorder-rows', area, from } as const
    const [taken] = (await save({ structuralOps: [op] })).structuralOps
    expect(taken).toMatchObject({ kind: 'reorder-rows', area })
    expect((taken as unknown as typeof op).from).toHaveLength(SHEET_ROWS)
  })

  it('takes a format, one value, a formula and values of their own for a whole column', async () => {
    const range = {
      sheetId: 's1',
      startRow: 0,
      endRow: SHEET_ROWS - 1,
      startColumn: 2,
      endColumn: 2,
    }
    const values = packCells(Array.from({ length: SHEET_ROWS }, (_, index) => index))
    const bulkConstantFills = [
      { ...range, value: 'x' },
      { ...range, value: null, formula: '=A1*2' },
      { ...range, value: null, values },
    ]
    const rangeStyles = [
      { ...range, style: { bold: true } },
      { ...range, styleReset: true as const, wholeColumns: true as const },
    ]
    const formulaColumns = [{ sheetId: 's1', column: 2, row: 0, count: SHEET_ROWS, values }]
    const taken = await save({ bulkConstantFills, rangeStyles, formulaColumns })
    expect(taken).toMatchObject({ bulkConstantFills, rangeStyles, formulaColumns })
  })

  it('still refuses more rows than a sheet has', async () => {
    const op = { sheetId: 's1', kind: 'remove-rows', index: 0, count: SHEET_ROWS + 1 } as const
    await expect(save({ structuralOps: [op] })).rejects.toThrow()
    const beyond = { sheetId: 's1', kind: 'set-rows-hidden', start: 1, end: SHEET_ROWS } as const
    await expect(save({ structuralOps: [{ ...beyond, hidden: true }] })).rejects.toThrow()
    const upwards = { ...beyond, start: 5, end: 4, hidden: true }
    await expect(save({ structuralOps: [upwards] })).rejects.toThrow()
  })

  it('refuses a format for a range that has none', async () => {
    const range = { sheetId: 's1', startRow: 0, endRow: 1, startColumn: 2, endColumn: 2 }
    await expect(save({ rangeStyles: [range] })).rejects.toThrow()
  })
})
