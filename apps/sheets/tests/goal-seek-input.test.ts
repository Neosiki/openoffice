import { CellValueType } from '@univerjs/core'
import { describe, expect, it, vi } from 'vitest'

import { solveGoalSeek } from '../src/renderer/goal-seek'
import type { UniverRuntime } from '../src/renderer/univer-state'

vi.mock('../src/renderer/calc-options', () => ({
  isManualCalculation: () => false,
  calculateNow: vi.fn(),
}))
vi.mock('../src/renderer/i18n/locale', () => ({ t: (key: string) => key }))

function fixture(initial: number | string | null, type?: CellValueType, formula = '') {
  let value = initial
  let cellType = type
  let onEnd: (() => void) | undefined
  const changing = {
    getValue: () => value,
    getCellData: () => ({ v: value, t: cellType }),
    getFormula: () => formula,
    setValue: vi.fn((next: number | { v: null }) => {
      value = typeof next === 'number' ? next : next.v
      cellType = CellValueType.NUMBER
      queueMicrotask(() => onEnd?.())
    }),
  }
  const target = { getFormula: () => '=A1*2', getValue: () => Number(value) * 2 }
  const runtime = {
    univerAPI: {
      getActiveWorkbook: () => ({
        getActiveSheet: () => ({
          getRange: (_row: number, column: number) => (column === 0 ? changing : target),
        }),
      }),
      getFormula: () => ({
        calculationEnd: (callback: () => void) => {
          onEnd = callback
          return {
            dispose: () => {
              onEnd = undefined
            },
          }
        },
      }),
    },
  } as unknown as UniverRuntime
  return { runtime, changing }
}

const request = { setCell: 'B1', toValue: 10, byCell: 'A1' }

describe('Goal Seek changing-cell validation', () => {
  it.each([0, 1])('rejects a boolean stored as %s without rewriting it', async (value) => {
    const { runtime, changing } = fixture(value, CellValueType.BOOLEAN)
    await expect(solveGoalSeek(runtime, request)).rejects.toThrow('appGoalSeekByCellNotNumber')
    expect(changing.setValue).not.toHaveBeenCalled()
    expect(changing.getCellData()).toEqual({ v: value, t: CellValueType.BOOLEAN })
  })

  it.each([CellValueType.NUMBER, undefined])(
    'still solves a plain numeric cell with type %s',
    async (type) => {
      const { runtime, changing } = fixture(1, type)
      expect(await solveGoalSeek(runtime, request)).toMatchObject({
        found: true,
        solution: 5,
        reached: 10,
      })
      expect(changing.getValue()).toBe(5)
    },
  )

  it('still accepts an empty changing cell', async () => {
    const { runtime } = fixture(null)
    expect(await solveGoalSeek(runtime, request)).toMatchObject({ found: true, solution: 5 })
  })

  it.each([
    ['text', ''],
    [1, '=1'],
  ])('still rejects nonnumeric contents or formulas', async (value, formula) => {
    const { runtime, changing } = fixture(value, undefined, String(formula))
    await expect(solveGoalSeek(runtime, request)).rejects.toThrow('appGoalSeekByCellNotNumber')
    expect(changing.setValue).not.toHaveBeenCalled()
  })
})
