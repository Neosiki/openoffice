import { describe, expect, it, vi } from 'vitest'
import { InMemoryWorkbookAdapter } from '@genoffice/xlsx-gateway/domain/in-memory-workbook'
import type { WorkbookOperation } from '@genoffice/xlsx-gateway/domain/workbook-dsl'
import type { CellState } from '@genoffice/xlsx-gateway/domain/workbook.types'
import { settleBatchReads } from '../src/renderer/batch-reads'
import { proposeOperations, type PlanContext } from '../src/renderer/plan-operations'

const CELLS: Record<string, CellState> = {
  A1: { value: 'Kim' },
  B1: { value: 65 },
  A2: { value: 'Lee' },
  B2: { value: 83 },
  A3: { value: 'Park' },
  B3: { value: 70 },
}
const read = (address: string): CellState => CELLS[address] ?? { value: null }
const sort: WorkbookOperation = {
  op: 'sort_range',
  sheetId: 's',
  range: 'A1:B3',
  byColumn: 'B',
  order: 'desc',
}
const set = (address: string, value: string | number): WorkbookOperation => ({
  op: 'set_cell',
  sheetId: 's',
  address,
  value,
})

/** what the cells hold once the batch is done, the last write winning */
function after(operations: readonly WorkbookOperation[]): Record<string, unknown> {
  const out = Object.fromEntries(Object.entries(CELLS).map(([at, cell]) => [at, cell.value]))
  for (const op of operations) if (op.op === 'set_cell') out[op.address] = op.value
  return out
}

describe('settleBatchReads', () => {
  it('sorts with the score the same batch wrote first', () => {
    expect(after(settleBatchReads([set('B1', 100), sort], read))).toEqual({
      A1: 'Kim',
      B1: 100,
      A2: 'Lee',
      B2: 83,
      A3: 'Park',
      B3: 70,
    })
    expect(after(settleBatchReads([set('A3', 'Choi'), set('B3', 90), sort], read))).toEqual({
      A1: 'Choi',
      B1: 90,
      A2: 'Lee',
      B2: 83,
      A3: 'Kim',
      B3: 65,
    })
  })

  it('works out a second replace from what the first one wrote', () => {
    const replace = (find: string, next: string): WorkbookOperation => ({
      op: 'find_replace',
      sheetId: 's',
      range: 'A1:A3',
      find,
      replace: next,
    })
    const settled = settleBatchReads([set('A1', 'old name'), replace('old', 'new')], read)
    expect(after(settled).A1).toBe('new name')
    const twice = settleBatchReads([replace('Ki', 'Ka'), replace('am', 'ang')], read)
    expect(after(twice).A1).toBe('Kang')
  })

  it('leaves a batch alone when nothing it reads was written before', () => {
    for (const batch of [
      [sort],
      [sort, set('B1', 1)],
      [set('D9', 1), sort],
      [{ ...set('B1', 1), sheetId: 'other' }, sort],
      [{ op: 'format_range', sheetId: 's', range: 'A1:B1', format: { bold: true } }, sort],
    ] as WorkbookOperation[][]) {
      expect(settleBatchReads(batch, read)).toEqual(batch)
    }
  })

  it('refuses what only the apply step could know', () => {
    const fill: WorkbookOperation = {
      op: 'fill_range',
      sheetId: 's',
      source: 'B1',
      target: 'B1:B3',
    }
    expect(() => settleBatchReads([fill, sort], read)).toThrow('separate batch')
    const wide = { ...sort, range: 'A1:B3000' } as WorkbookOperation
    expect(() => settleBatchReads([set('B1', 1), wide], read)).toThrow('separate batch')
    expect(settleBatchReads([fill, wide], read)).toEqual([fill, wide])
  })
})

describe('proposeOperations with a write and a sort in one batch', () => {
  const context = () => {
    const adapter = new InMemoryWorkbookAdapter({
      revision: 0,
      sheets: [{ id: 's', name: 'Sheet1', cells: CELLS }],
    })
    return {
      adapterRef: { current: adapter },
      univerRef: { current: null },
      lazyWorkbookRef: { current: null },
      lazyPreviewRef: { current: null },
      setPreview: vi.fn(),
      autoApplySafePlan: vi.fn().mockResolvedValue({ ok: true }),
    } as unknown as PlanContext
  }

  it('plans the new score into its sorted row', () => {
    const outcome = proposeOperations(context(), [set('B3', 90), sort], 'fix and sort')
    if (!outcome.ok) throw new Error(outcome.error)
    const last = new Map(outcome.plan.cellChanges.map((c) => [c.address, c.after.value]))
    expect([last.get('A1'), last.get('B1')]).toEqual(['Park', 90])
    expect([last.get('A3'), last.get('B3')]).toEqual(['Kim', 65])
  })
})
