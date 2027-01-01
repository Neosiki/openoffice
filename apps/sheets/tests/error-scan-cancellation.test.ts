import { expect, it } from 'vitest'
import { vi } from 'vitest'
import { scanStreamedWorkbookErrors } from '../src/renderer/error-checking'
import type { LazyWorkbookState } from '../src/renderer/univer-state'
vi.mock('../src/renderer/univer-sync', () => ({}))
vi.mock('../src/renderer/i18n/locale', () => ({ t: (k: string) => k }))
it('stops reading clean cells as soon as the workbook changes', async () => {
  let reads = 0
  const at = (row: number, column: number) => ({ row, column, value: 1, formula: undefined })
  const result = await scanStreamedWorkbookErrors({} as LazyWorkbookState, {
    liveSheetIds: ['one'],
    isStale: () => reads > 0,
    loaded: () => ({
      at,
      isHidden: () => false,
      async *cells() {
        for (let row = 0; row < 4; row++) {
          reads++
          yield at(row, 0)
        }
      },
    }),
  })
  expect(reads).toBe(1)
  expect(result).toEqual({ errors: [], truncated: true })
})
