// The CSV of the current sheet, made by the desktop's own functions behind documentSlot.ts. They are
// taken by name through import.meta.glob, which the type checker does not follow: these run them.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { WorkbookRangeResult } from '../../sheets/src/shared/desktop-api'
import { pcSaveModules } from '../src/renderer/editors/sheets/save/documentSlot'
import type { MobileGrid } from '../src/renderer/editors/sheets/grid/mobileGrid'
import { boot } from './helpers/sheetsToolbarBoot'

type WorkbookCell = WorkbookRangeResult['cells'][number]

const ROWS = 20

/** The rows of the file: 1,234,567,891 and a text of its own in each. */
function rowsOf(range: { startRow: number; endRow: number }): WorkbookCell[] {
  const cells: WorkbookCell[] = []
  for (let row = range.startRow; row <= Math.min(range.endRow, ROWS - 1); row += 1) {
    cells.push(
      { row, column: 0, value: 1_234_567_891 + row, styleId: 0 } as WorkbookCell,
      { row, column: 1, value: `name ${row}, a`, styleId: 0 } as WorkbookCell,
    )
  }
  return cells
}

const lineOf = (row: number) => `${1_234_567_891 + row},"name ${row}, a"`

describe('the CSV of a workbook on the phone', () => {
  const said: string[] = []
  const say = (message: string) => said.push(message)
  const exportCsv = vi.fn(async (request: { content: string }) => ({
    canceled: false,
    path: `book.csv (${request.content.length})`,
  }))
  const readWorkbookRange = vi.fn(
    async (request: { range: { startRow: number; endRow: number } }) => ({
      cells: rowsOf(request.range),
      merges: [],
      rows: [],
      hyperlinks: [],
      conditionalRules: [],
      dataValidations: [],
      autoFilter: null,
      autoFilterColumns: [],
      rowBreaks: [],
      colBreaks: [],
      protection: null,
      protectedRanges: [],
      indexingComplete: true,
      indexedThroughRow: ROWS - 1,
    }),
  )
  let original: unknown

  beforeEach(() => {
    said.length = 0
    exportCsv.mockClear()
    readWorkbookRange.mockClear()
    original = (window as unknown as { desktopApi?: unknown }).desktopApi
    ;(window as unknown as { desktopApi: unknown }).desktopApi = { exportCsv, readWorkbookRange }
  })
  afterEach(() => {
    ;(window as unknown as { desktopApi: unknown }).desktopApi = original
  })

  const gridOf = (booted: ReturnType<typeof boot>): MobileGrid =>
    ({ runtime: booted.runtime, lazyWorkbookRef: booted.lazyWorkbookRef }) as unknown as MobileGrid

  it('has the values of the cells, not the texts the columns have room for', async () => {
    const booted = boot()
    try {
      booted.sheet.getRange('A1').setValue(1_234_567_891)
      booted.sheet.getRange('B1').setValue('a "b"')
      booted.sheet.getRange('A2').setValue('second')
      const text = await pcSaveModules.activeSheetCsv(gridOf(booted), say)
      expect(text).toBe('1234567891,"a ""b"""\r\nsecond,\r\n')
      expect(said).toEqual([])
    } finally {
      booted.uninstall()
      booted.univer.dispose()
    }
  }, 180_000)

  it('of a large workbook, of which the grid has a part, reads the rest first', async () => {
    const booted = boot({ preloadComplete: false })
    try {
      ;(booted.state as { formulaMode: boolean }).formulaMode = false
      const text = await pcSaveModules.activeSheetCsv(gridOf(booted), say)
      expect(readWorkbookRange).toHaveBeenCalled()
      expect(booted.state.flags.preloadComplete).toBe(true)
      expect(said).toHaveLength(1)
      const lines = String(text).split('\r\n')
      expect(lines).toHaveLength(ROWS + 1)
      expect(lines[0]).toBe(lineOf(0))
      expect(lines[ROWS - 1]).toBe(lineOf(ROWS - 1))
    } finally {
      booted.uninstall()
      booted.univer.dispose()
    }
  }, 180_000)

  it('says so when the workbook is too large to be read whole, and reads nothing', async () => {
    const booted = boot({ preloadComplete: false })
    try {
      ;(booted.state as { formulaMode: boolean }).formulaMode = false
      Object.assign(booted.state.file.sheets[0]!, {
        valueCellCount: 3_000_000,
        storedCellCount: 3_000_000,
      })
      expect(await pcSaveModules.activeSheetCsv(gridOf(booted), say)).toBe('too-large')

      const messages: string[] = []
      await pcSaveModules.handleExportCsv(
        {
          univerRef: { current: booted.runtime },
          lazyWorkbookRef: booted.lazyWorkbookRef,
          setMessage: (message) => messages.push(message),
          requestSaveAs: () => undefined,
        },
        say,
      )
      expect(messages).toEqual([await pcSaveModules.pcText('appCsvExportTooLarge')])
      expect(readWorkbookRange).not.toHaveBeenCalled()
      expect(exportCsv).not.toHaveBeenCalled()
      expect(said).toEqual([])
    } finally {
      booted.uninstall()
      booted.univer.dispose()
    }
  }, 180_000)

  it('as a copy holds every row of a large workbook too', async () => {
    const booted = boot({ preloadComplete: false })
    try {
      ;(booted.state as { formulaMode: boolean }).formulaMode = false
      const messages: string[] = []
      await pcSaveModules.handleExportCsv(
        {
          univerRef: { current: booted.runtime },
          lazyWorkbookRef: booted.lazyWorkbookRef,
          setMessage: (message) => messages.push(message),
          requestSaveAs: () => undefined,
        },
        say,
      )
      expect(exportCsv).toHaveBeenCalledTimes(1)
      const { content } = exportCsv.mock.calls[0]![0]
      expect(content.split('\r\n')).toHaveLength(ROWS + 1)
      expect(content).toContain(lineOf(ROWS - 1))
      expect(messages.at(-1)).toContain('book.csv')
    } finally {
      booted.uninstall()
      booted.univer.dispose()
    }
  }, 180_000)
})
