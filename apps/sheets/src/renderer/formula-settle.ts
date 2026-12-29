import { calculated } from './await-recalc'
import type { LiveFormulas } from './live-formulas'
import type { UniverRuntime } from './univer-state'
import { workbookData } from './workbook-data'

/// A cold load reaches preloadComplete before the formula engine's first pass
/// lands in the model (the full recalculation the stream hold releases comes
/// a second later), so an export right after it writes formula cells empty.
/// Force one calculation pass, wait for its end (bounded) and then let the
/// model absorb the results (also bounded) — calculationEnd alone was not
/// enough on a cold start.
export const FORMULA_SETTLE_TIMEOUT_MS = 30_000

export async function settleFormulas(
  runtime: UniverRuntime | null,
  live?: LiveFormulas | null,
): Promise<void> {
  const workbook = runtime?.univerAPI.getActiveWorkbook()
  if (!runtime || !workbook) return
  await calculated(runtime, live)
  /** formula cells of the whole workbook whose computed value has not landed */
  const pendingFormulas = (): number => {
    let pending = 0
    for (const sheet of Object.values(workbookData(workbook).sheets ?? {})) {
      const rows = sheet?.cellData ?? {}
      for (const row in rows) {
        const cells = rows[Number(row)]
        for (const column in cells) {
          const cell = cells[Number(column)]
          if (cell?.f && (cell.v === undefined || cell.v === null)) pending += 1
        }
      }
    }
    return pending
  }
  if (pendingFormulas() === 0) return
  const formula = runtime.univerAPI.getFormula()
  const ended = new Promise<void>((resolve) => {
    const disposable = formula.calculationEnd(() => {
      disposable?.dispose()
      resolve()
    })
  })
  formula.executeCalculation()
  await Promise.race([
    ended,
    new Promise<void>((resolve) => setTimeout(resolve, FORMULA_SETTLE_TIMEOUT_MS)),
  ])
  const deadline = Date.now() + FORMULA_SETTLE_TIMEOUT_MS
  while (Date.now() < deadline && pendingFormulas() > 0) {
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
}
