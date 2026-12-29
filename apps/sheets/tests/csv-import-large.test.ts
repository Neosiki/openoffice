/** CSV texts put into a workbook that is all in the grid. */
import { afterEach, describe, expect, it, vi } from 'vitest'

import { importCsvText, type DataToolsContext } from '../src/renderer/data-tools-actions'
import { t } from '../src/renderer/i18n/locale'
import { openBook, usualSheet, type Book } from './live-workbook'

const LINES = 12_000
const csvOf = (lines: number): string =>
  Array.from(
    { length: lines },
    (_unused, at) => `${at},"품목, ${at % 7}",="00${at}",${at === 5 ? '=1+1' : ''}`,
  ).join('\n')

let book: Book
afterEach(() => book.dispose())

async function put(row: number, column: number, lines = LINES): Promise<string[]> {
  const { runtime, lazyWorkbookRef, edits, settled } = book
  const sheet = runtime.univerAPI.getActiveWorkbook()!.getActiveSheet()
  sheet.setActiveSelection(sheet.getRange(row, column, 1, 1))
  const said: string[] = []
  importCsvText(
    {
      ...{ univerRef: { current: runtime }, lazyWorkbookRef, wideEdits: edits },
      setMessage: (message: string) => said.push(message),
    } as unknown as DataToolsContext,
    csvOf(lines),
  )
  await settled()
  return said
}

describe('importCsvText', { timeout: 60_000 }, () => {
  it('goes past the end of the grid with a few lines too, and leaves empty cells empty', async () => {
    book = await openBook({ sheets: [usualSheet(100)] })
    const said = await put(50, 6, 200)
    expect(said).toEqual([t('appCsvImported', { rows: 200, columns: 4, cell: 'G51' })])
    expect([book.value(249, 6), book.value(249, 8)]).toEqual([199, '00199'])
    expect(book.value(249, 9) ?? null).toBeNull()
  })

  it('writes a great many cells as one step', async () => {
    book = await openBook({ sheets: [usualSheet(5_000)] })
    const { value, raw, undo, picture, saved } = book
    const before = picture()
    const said = await put(3, 4)
    expect(said).toEqual([t('appCsvImported', { rows: LINES, columns: 4, cell: 'E4' })])
    expect([value(3, 4), value(LINES + 2, 4)]).toEqual([0, LINES - 1])
    expect([value(4, 5), value(4, 6)]).toEqual(['품목, 1', '001'])
    expect(raw(4, 6)?.t).toBe(1)
    // The cells beside it have what they had.
    expect(value(3, 0)).toBe(4)
    expect(saved().cells.length + saved().fills.length).toBeLessThan(10)
    await undo()
    expect(picture()).toEqual(before)
  })

  it('does not write them into a protected sheet', async () => {
    book = await openBook({ sheets: [usualSheet(5_000)] })
    ;(book.state.sheetProtections as Map<string, unknown>).set('s1', { protected: true })
    const write = vi.spyOn(book.edits, 'write')
    const said = await put(0, 4, 13_000)
    expect(write).not.toHaveBeenCalled()
    expect(said).toEqual([t('appProtectedCellBlocked')])
    expect(book.value(0, 4)).toBeUndefined()
  })
})
