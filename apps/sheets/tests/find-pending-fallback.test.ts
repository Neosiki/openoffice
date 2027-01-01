import { afterEach, describe, expect, it, vi } from 'vitest'
import { findSheetCellsInFile } from '../src/renderer/sidecar-find'
import type { LazyWorkbookState } from '../src/renderer/univer-state'
const query = {
  query: 'x',
  matchCase: false,
  matchEntireCell: false,
  lookIn: 'values',
  wildcards: false,
} as const
const state = {
  file: { sessionId: 'test', sheets: [{ id: 's', rowCount: 10, columnCount: 2 }] },
  editJournal: { structuralOps: new Map() },
} as unknown as LazyWorkbookState
const pending = {
  matches: [],
  complete: false,
  indexingComplete: false,
  nextCursor: { sheetId: 's', row: 0, column: 0 },
}
afterEach(() => vi.unstubAllGlobals())
describe('native find fallback before any hit is emitted', () => {
  it('throws after an empty indexing poll so the caller can fall back', async () => {
    vi.stubGlobal('window', {
      desktopApi: {
        findWorkbookCells: vi
          .fn()
          .mockResolvedValueOnce(pending)
          .mockRejectedValueOnce(new Error('scan failed')),
      },
    })
    const onPage = vi.fn(() => 0)
    await expect(findSheetCellsInFile(state, 's', query, { onPage })).rejects.toThrow('scan failed')
    expect(onPage).not.toHaveBeenCalled()
  })
  it('keeps partial results after the first emitted page', async () => {
    const first = {
      ...pending,
      indexingComplete: true,
      matches: [{ row: 0, column: 0, value: 'x', valueText: 'x' }],
    }
    vi.stubGlobal('window', {
      desktopApi: {
        findWorkbookCells: vi
          .fn()
          .mockResolvedValueOnce(first)
          .mockRejectedValueOnce(new Error('scan failed')),
      },
    })
    expect(
      await findSheetCellsInFile(state, 's', query, { onPage: (hits) => hits.length }),
    ).toEqual({ complete: false, capped: false, matches: 1 })
  })
})
