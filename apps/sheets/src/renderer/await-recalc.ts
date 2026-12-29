/**
 * Waits for the calculation an edit sets off. In a large workbook the window
 * goes on while the app calculates (live-formulas.ts), and whoever reads cells
 * meanwhile gets the results of before.
 */
import { CellValueType, type ICellData, type Nullable } from '@univerjs/core'

import { calculateNow, isManualCalculation } from './calc-options'
import { plainCellValue } from './edit-journal'
import { formulaEngineIdle } from './formula-stream-hold'
import type { LiveFormulas } from './live-formulas'
import type { UniverRuntime } from './univer-state'

/// What a cell holds. The facade's `getValue` gives what it shows: the text
/// "5%" for a rate, or a number cut to the width of its column.
export function heldValue(range: { getCellDatas(): Nullable<ICellData>[][] }): unknown {
  const cell = range.getCellDatas()[0]?.[0]
  const value = plainCellValue(cell?.v, cell?.t) ?? null
  const isNumberAsText = typeof value === 'string' && cell?.t === CellValueType.NUMBER
  return isNumberAsText ? Number(value) : value
}

/// A step of the wait for the formulas the app calculates itself.
const LIVE_POLL_MS = 4

/** Whether formulas of a large workbook still have the results of before the last edit. */
export function isCalculating(
  runtime: UniverRuntime,
  live: LiveFormulas | null | undefined,
): live is LiveFormulas {
  if (!live?.ready || isManualCalculation(runtime)) return false
  // The engine calculates those that read the results of the app.
  return !live.idle || !formulaEngineIdle(runtime)
}

/** Waits until every formula has its result; false: that took longer than `patience`. */
export async function calculated(
  runtime: UniverRuntime,
  live: LiveFormulas | null | undefined,
  patience = Infinity,
  signal?: AbortSignal,
): Promise<boolean> {
  const deadline = Date.now() + patience
  while (isCalculating(runtime, live)) {
    if (Date.now() >= deadline || signal?.aborted) return false
    await new Promise((resolve) => setTimeout(resolve, LIVE_POLL_MS))
  }
  return true
}

/// Runs `mutate` and resolves after the recalc it triggers. The listener is
/// attached before the write so the end event cannot be missed; the timeout
/// only covers edits that trigger no recalculation at all.
export async function mutateAndAwaitRecalc(
  runtime: UniverRuntime,
  live: LiveFormulas | null | undefined,
  mutate: () => void,
): Promise<void> {
  const formula = runtime.univerAPI.getFormula()
  await new Promise<void>((resolve) => {
    let settled = false
    let timer: ReturnType<typeof setTimeout> | null = null
    const finish = (): void => {
      if (settled) return
      settled = true
      disposable.dispose()
      if (timer) clearTimeout(timer)
      resolve()
    }
    const disposable = formula.calculationEnd(finish)
    timer = setTimeout(finish, 2_000)
    mutate()
    if (!isManualCalculation(runtime)) return
    calculateNow(runtime)
    live?.calculateNow()
  })
  if (!live?.ready) return
  while (!live.idle || !formulaEngineIdle(runtime)) {
    await new Promise((resolve) => setTimeout(resolve, LIVE_POLL_MS))
  }
}
