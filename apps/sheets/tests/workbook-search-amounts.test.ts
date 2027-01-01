import { describe, expect, it, vi } from 'vitest'
import { findWorkbookCells } from '../src/renderer/ai/workbook-search'
import type { FindCellsOptions } from '../src/renderer/ai/tools'
import type { WorkbookReadContext } from '../src/renderer/ai/workbook-readers'

vi.mock('../src/renderer/univer-sync', () => ({
  readSheetRangeMapped: vi.fn(),
  ensureLazyRangeLoaded: vi.fn().mockResolvedValue(true),
}))

const sheets = [
  {
    id: 's1',
    name: 'Sheet1',
    cells: {
      A1: { value: 1234000 },
      A2: { value: '예산 5,000원' },
      A3: { value: 5000 },
      A4: { value: -12500.5 },
    },
  },
]
const ctx = {
  univerRef: { current: null },
  lazyWorkbookRef: { current: null },
  adapterRef: { current: { getSnapshot: () => ({ revision: 0, sheets }) } },
} as unknown as WorkbookReadContext

async function find(query: string, more: Partial<FindCellsOptions> = {}): Promise<string[]> {
  const options = { regex: false, lookIn: 'both', errorsOnly: false, maxResults: 50 } as const
  const { matches } = await findWorkbookCells(ctx, { query, ...options, ...more })
  return matches.map((m) => m.address)
}

describe('an amount as it is written', () => {
  it('finds the number', async () => {
    expect(await find('1,234,000')).toEqual(['A1'])
    expect(await find('₩1,234,000')).toEqual(['A1'])
    expect(await find('1,234,000원')).toEqual(['A1'])
    expect(await find('-12,500.5')).toEqual(['A4'])
  })

  it('goes for the text when a cell has it', async () => {
    expect(await find('5,000')).toEqual(['A2'])
  })

  it('changes no other search', async () => {
    expect(await find('1,2')).toEqual([])
    expect(await find('1,234,000', { regex: true })).toEqual([])
    expect(await find('1,234,000', { lookIn: 'formulas' })).toEqual([])
  })
})
