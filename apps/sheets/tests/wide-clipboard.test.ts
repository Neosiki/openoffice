/**
 * Cut, copy and paste of 20,000 cells and more. Univer's clipboard service
 * needs a DOM, so a stand-in keeps the copies as it does; what the app wraps
 * around it, and the changes to the sheet, are the real ones.
 */
import { IClipboardInterfaceService } from '@univerjs/preset-sheets-core'
import {
  COPY_TYPE,
  IMarkSelectionService,
  ISheetClipboardService,
  PREDEFINED_HOOK_NAME_PASTE,
} from '@univerjs/sheets-ui'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { installWideClipboard } from '../src/renderer/wide-clipboard'
import type { CopyContent } from '../src/renderer/wide-copy'
import { openBook, span, UNIT, type Book } from './live-workbook'

vi.hoisted(() => {
  Object.assign(globalThis, { Path2D: class {} })
})

const ROWS = 24_000
const HIDDEN = [5, 6, 100]
let book: Book
let installed: { dispose(): void }
afterEach(() => {
  installed.dispose()
  book.dispose()
})

/** A: 1..n in bold, B: =A*2; a filter hides some rows from a copy. */
async function open() {
  book = await openBook({
    styles: { b: { bl: 1 } },
    sheets: [
      {
        id: 's1',
        name: 'S',
        rows: ROWS + 20,
        cell: (row, column) =>
          column === 0 && row < ROWS ? { v: row + 1, t: 2, s: 'b' } : undefined,
        formulas: [{ column: 1, row: 0, count: ROWS, text: '=A1*2' }],
      },
    ],
  })
  const cache = new Map<string, unknown>()
  const service = {
    generateCopyContent: (..._args: unknown[]): CopyContent | null => null,
    getClipboardHooks: () => [{ id: 'filter', getFilteredOutRows: () => HIDDEN }],
    paste: async (..._args: unknown[]) => false,
    legacyPaste: async (..._args: unknown[]) => false,
    rePasteWithPasteType: (..._args: unknown[]) => false,
    updatePasteOptionsCache: vi.fn(),
    setShowMenu: vi.fn(),
    _pasteInternal: vi.fn(async (..._args: unknown[]) => false),
    _pasteUSM: (..._args: unknown[]) => false,
    _pasteOptionsCache$: { getValue: () => null },
    _copyContentCache: {
      get: (id: string) => cache.get(id),
      set: (id: string, copy: unknown) => void cache.set(id, copy),
    },
    _copyMarkId: null,
  }
  const injector = book.univer.__getInjector()
  injector.add([ISheetClipboardService, { useValue: service as never }])
  injector.add([
    IClipboardInterfaceService,
    { useValue: { write: vi.fn(), writeText: vi.fn() } as never },
  ])
  injector.add([IMarkSelectionService, { useValue: { removeShape: vi.fn() } as never }])
  const fallback = service._pasteInternal
  installed = installWideClipboard({
    runtime: book.runtime,
    lazyWorkbookRef: book.lazyWorkbookRef,
    edits: book.edits,
    onPlainOnly: () => undefined,
  })

  /** As Ctrl+C or Ctrl+X: the content is made and kept under its id. */
  const copy = (range: ReturnType<typeof span>, copyType = COPY_TYPE.COPY): string => {
    const made = service.generateCopyContent(UNIT, 's1', range, { copyType })!
    cache.set(made.copyId, {
      unitId: UNIT,
      subUnitId: 's1',
      range: made.discreteRange,
      matrix: made.matrixFragment,
      copyType,
    })
    return made.copyId
  }
  const select = (row: number, column: number) =>
    book.run('sheet.operation.set-selections', {
      ...book.at(),
      selections: [{ range: span(row, row, column), primary: null, style: null }],
    })
  const paste = async (copyId: string, type: string = PREDEFINED_HOOK_NAME_PASTE.DEFAULT_PASTE) => {
    const done = await service._pasteInternal(copyId, type)
    await book.settled()
    return done
  }
  return { service, fallback, copy, select, paste }
}

const SOURCE = span(0, ROWS - 1, 0, 1)

describe('wide clipboard', { timeout: 90_000 }, () => {
  it('moves every row of a cut range, the filtered ones too, to where it is pasted', async () => {
    const { copy, select, paste, fallback } = await open()
    const before = book.picture()
    const id = copy(SOURCE, COPY_TYPE.CUT)
    await select(10, 3)
    expect(await paste(id)).toBe(true)
    for (const row of [0, ...HIDDEN, ROWS - 1]) {
      expect(book.value(row + 10, 3)).toBe(row + 1)
      expect(book.value(row + 10, 4)).toBe((row + 1) * 2)
      expect(book.formula(row + 10, 4)).toBe(`=D${row + 11}*2`)
      expect(book.raw(row, 0)?.v).toBeUndefined()
    }
    expect(fallback).not.toHaveBeenCalled()
    await book.undo()
    expect(book.picture()).toEqual(before)
    expect(book.journalSize()).toBe(0)
  })

  it('pastes the values of a filtered copy without the hidden rows or formulas', async () => {
    const { copy, select, paste } = await open()
    const id = copy(SOURCE)
    await select(0, 3)
    expect(await paste(id)).toBe(true)
    // row 6 of the paste is the first row after the hidden ones
    expect(book.value(5, 3)).toBe(8)
    expect(book.value(5, 4)).toBe(16)
    expect(book.formula(5, 4)).toBeUndefined()
    expect(book.styleOf(5, 3)).toEqual({ bl: 1 })
    expect(book.value(ROWS - HIDDEN.length - 1, 3)).toBe(ROWS)
    expect(book.raw(ROWS - HIDDEN.length, 3)?.v).toBeUndefined()
  })

  it('takes what was copied, though the cells changed before the paste', async () => {
    const { copy, select, paste } = await open()
    const id = copy(SOURCE)
    await book.type(0, 0, { v: 999, t: 2 })
    await select(0, 3)
    await paste(id)
    expect(book.value(0, 3)).toBe(1)
    expect(book.value(0, 4)).toBe(2)
  })

  it('paste special: only the values, only the formulas, only the formats', async () => {
    const { service, copy, select, paste } = await open()
    // no gaps: the last row of the range is above the first hidden one
    service.getClipboardHooks = () => []
    const id = copy(SOURCE)
    const before = book.picture()

    await select(0, 3)
    await paste(id, PREDEFINED_HOOK_NAME_PASTE.SPECIAL_PASTE_VALUE)
    expect(book.value(7, 4)).toBe(16)
    expect(book.formula(7, 4)).toBeUndefined()
    expect(book.styleOf(7, 3)).toBeUndefined()
    await book.undo()
    expect(book.picture()).toEqual(before)

    await select(0, 3)
    await paste(id, PREDEFINED_HOOK_NAME_PASTE.SPECIAL_PASTE_FORMULA)
    expect(book.formula(7, 4)).toBe('=D8*2')
    expect(book.value(7, 4)).toBe(16)
    expect(book.styleOf(7, 3)).toBeUndefined()
    await book.undo()
    expect(book.picture()).toEqual(before)

    await select(0, 3)
    await paste(id, PREDEFINED_HOOK_NAME_PASTE.SPECIAL_PASTE_FORMAT)
    expect(book.raw(7, 3)?.v).toBeUndefined()
    expect(book.formula(7, 4)).toBeUndefined()
    expect(book.styleOf(7, 3)).toEqual({ bl: 1 })
    await book.undo()
    expect(book.picture()).toEqual(before)
    expect(book.journalSize()).toBe(0)
  })

  it('leaves a paste of what it has no copy of to Univer', async () => {
    const { select, paste, fallback } = await open()
    await select(0, 3)
    await paste('from-elsewhere')
    expect(fallback).toHaveBeenCalledWith(
      'from-elsewhere',
      PREDEFINED_HOOK_NAME_PASTE.DEFAULT_PASTE,
    )
  })
})
