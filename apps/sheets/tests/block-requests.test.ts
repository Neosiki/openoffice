/**
 * What the loading by blocks and the wide edits send over to the main process.
 * The preload and the main process check each request on their own, so what one
 * takes the other must take too: a request refused halfway cannot be repeated.
 */
import { describe, expect, it, vi } from 'vitest'

import {
  workbookBlockRequestSchema,
  workbookExportPdfRequestSchema,
  workbookSaveRequestSchema,
} from '../src/shared/desktop-api'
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

async function desktopApi(): Promise<DesktopApi> {
  // What Electron adds to a preload's process.
  Object.assign(process, { getSystemMemoryInfo: () => ({ total: 16 * 1024 * 1024 }) })
  await import('../src/preload/index')
  return exposed['desktopApi'] as DesktopApi
}

const SESSION = '5d4f6f7a-1c2b-4e3d-9a8f-0b1c2d3e4f5a'
const block = { sessionId: SESSION, sheetId: 's1', startRow: 0, endRow: 999 }

describe('a block request', () => {
  it('reaches the main process as it is and gives back the text of the block', async () => {
    const api = await desktopApi()
    for (const request of [block, { ...block, endRow: 1_048_575, marksOnly: true }]) {
      invoke.mockReset().mockResolvedValue('{"columns":[]}')
      await expect(api.readWorkbookBlock!(request)).resolves.toBe('{"columns":[]}')
      expect(workbookBlockRequestSchema.parse(invoke.mock.calls[0]![1])).toEqual(request)
    }
  })

  it('is refused when it makes no sense', async () => {
    const api = await desktopApi()
    invoke.mockReset()
    for (const wrong of [
      { startRow: 5, endRow: 4 },
      { startRow: -1 },
      { endRow: 1.5 },
      { sessionId: 'nope' },
    ]) {
      const request = { ...block, ...wrong }
      await expect(api.readWorkbookBlock!(request)).rejects.toThrow('Invalid workbook block')
      expect(workbookBlockRequestSchema.safeParse(request).success).toBe(false)
    }
    expect(invoke).not.toHaveBeenCalled()
  })

  it('does not pass on an answer that is not text', async () => {
    const api = await desktopApi()
    invoke.mockReset().mockResolvedValue({ columns: [] })
    await expect(api.readWorkbookBlock!(block)).rejects.toThrow('Invalid workbook block response')
  })

  it('tells the page how much memory the computer has, in bytes', async () => {
    expect((await desktopApi()).systemMemoryBytes).toBe(16 * 1024 ** 3)
  })
})

const EMPTY: WorkbookSaveRequest = {
  sessionId: SESSION,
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

/** The request as the main process gets it. */
async function save(changes: Partial<WorkbookSaveRequest>): Promise<WorkbookSaveRequest> {
  const api = await desktopApi()
  const answer = new Error('the main process has the request')
  invoke.mockReset().mockRejectedValue(answer)
  await expect(api.saveWorkbookEdits({ ...EMPTY, ...changes })).rejects.toBe(answer)
  return workbookSaveRequestSchema.parse(invoke.mock.calls[0]![1])
}

const area = { sheetId: 's1', startRow: 0, endRow: 1_048_575, startColumn: 0, endColumn: 2 }

describe('a save with edits of whole areas', () => {
  it('takes a format for whole columns as the only change', async () => {
    const rangeStyles = [
      { ...area, style: { bold: true }, wholeColumns: true as const },
      { ...area, styleReset: true as const },
    ]
    expect((await save({ rangeStyles })).rangeStyles).toEqual(rangeStyles)
  })

  it('refuses a format that says nothing, and a range the wrong way round', async () => {
    for (const range of [area, { ...area, style: { bold: true }, endRow: 0, startRow: 1 }]) {
      await expect(save({ rangeStyles: [range] })).rejects.toThrow()
    }
  })

  it('takes a formula filled down a column', async () => {
    const bulkConstantFills = [{ ...area, value: null, formula: '=A1*2' }]
    expect((await save({ bulkConstantFills })).bulkConstantFills).toEqual(bulkConstantFills)
  })

  it('takes a new order of rows and a row height for every row', async () => {
    const structuralOps = [
      {
        sheetId: 's1',
        kind: 'reorder-rows' as const,
        area: { startRow: 1, endRow: 3, startColumn: 0, endColumn: 2 },
        from: [3, 1, 2],
      },
      { sheetId: 's1', kind: 'set-row-size' as const, start: 0, end: 1_048_575, size: 20 },
    ]
    expect((await save({ structuralOps })).structuralOps).toEqual(structuralOps)
  })
})

describe('a PDF export sent in parts', () => {
  const request = {
    fileName: 'book.pdf',
    html: '<p>1</p>',
    landscape: false,
    pageSize: 'A4',
    margins: { top: 0, bottom: 0, left: 0, right: 0 },
    scale: 1,
  }
  const part = (changes: object) => ({ ...request, part: { id: 'job', ...changes } })

  it('need not say how many parts there will be, only which is the last', async () => {
    const api = await desktopApi()
    for (const changes of [
      { index: 0, last: false },
      { index: 5_000, last: true },
    ]) {
      invoke.mockReset().mockResolvedValue({ canceled: true })
      await api.exportPdf(part(changes) as never)
      expect(workbookExportPdfRequestSchema.safeParse(invoke.mock.calls[0]![1]).success).toBe(true)
    }
  })

  it('refuses a part without its place', async () => {
    const api = await desktopApi()
    for (const changes of [{ index: 0 }, { index: -1, last: true }, { count: 2, index: 0 }]) {
      await expect(api.exportPdf(part(changes) as never)).rejects.toThrow()
      expect(workbookExportPdfRequestSchema.safeParse(part(changes)).success).toBe(false)
    }
  })
})
