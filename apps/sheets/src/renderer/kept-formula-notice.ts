/**
 * Tells the user about formulas that keep an old result after an edit.
 *
 * Where the engine cannot calculate a formula the way Excel does, the grid
 * shows the file's cached result (see formulaKeepsCache). An edit to what such
 * a formula reads leaves the old result standing next to the new input. The
 * save says so (`appSavedFormulasStale`), but a print or a PDF may be out by
 * then, so the edit says it as well, naming the cells.
 */
import { columnLabel } from '@genoffice/xlsx-gateway/domain/cell-address'

import {
  dependentFormulas,
  referencedAreas,
  type ChangedArea,
  type FormulaCellText,
  type FormulaSources,
} from './formula-dependents'
import { COORDINATE_SHIFTING_OPS } from './formula-cached-fallback'
import { t } from './i18n/locale'
import { sharedFormulaResolverFor } from './shared-formula-journal'
import type { LazyWorkbookState, UniverRuntime } from './univer-state'

const NOTICE_DELAY_MS = 800
/** Cells named in the notice; the rest are an ellipsis. */
const NAMED_CELLS = 3

const cellAt = (cell: Pick<FormulaCellText, 'sheetId' | 'row' | 'column'>): string =>
  `${cell.sheetId}!${cell.row}:${cell.column}`

/**
 * The formulas shown from the file's cached results that a change in `areas`
 * reaches, but for those in `told` (by cellAt).
 */
export function keptFormulasReached(
  runtime: UniverRuntime,
  state: LazyWorkbookState,
  areas: readonly ChangedArea[],
  told: ReadonlySet<string> = new Set(),
): FormulaCellText[] {
  const workbook = runtime.univerAPI.getActiveWorkbook()
  if (!workbook || areas.length === 0) return []
  const sheets = workbook.getSheets().map((sheet) => ({
    id: sheet.getSheetId(),
    name: sheet.getSheetName(),
    cells: sheet.getSheet().getCellMatrix(),
  }))
  const kept = new Set<FormulaCellText>()
  for (const { id: sheetId, cells } of sheets) {
    // The recorded formulas sit at the file's rows and columns.
    const ops = state.editJournal.structuralOps.get(sheetId)
    if (ops?.some((op) => COORDINATE_SHIFTING_OPS.has(op.kind))) continue
    const entries = state.editJournal.cells.get(sheetId)
    for (const [key, formula] of state.formulaText.get(sheetId) ?? []) {
      const entry = entries?.get(key)
      if (entry && (entry.hasValue || entry.formula !== undefined)) continue
      const [row, column] = key.split(':').map(Number) as [number, number]
      const cell = cells.getValue(row, column)
      if (cell?.f || cell?.si || told.has(cellAt({ sheetId, row, column }))) continue
      kept.add({ sheetId, row, column, formula })
    }
  }
  if (kept.size === 0) return []

  const names = new Map<string, string[]>()
  for (const { name, formula } of state.file.definedNames ?? []) {
    const key = name.toLowerCase()
    names.set(key, [...(names.get(key) ?? []), formula])
  }
  const sources: FormulaSources = {
    sheetIds: new Map(sheets.map(({ id, name }) => [name.toLowerCase(), id])),
    names,
  }
  // Only what the kept formulas read, directly or through other formulas, can
  // carry the change to them: a workbook of 100,000 formulas is not looked
  // through after every edit.
  const formulas = [...kept]
  /** Rows already looked through, for each set of columns (running totals overlap). */
  const covered = new Map<string, { from: number; to: number }>()
  const seenCells = new Set<string>()
  const readable = new Map(
    sheets.map(({ id, cells }) => [
      id,
      {
        rows: cells.getMatrix(),
        // Counting the rows walks all of them: once for each sheet.
        lastRow: cells.getLength() - 1,
        resolveShared: sharedFormulaResolverFor(runtime, id),
      },
    ]),
  )
  for (let index = 0; index < formulas.length; index += 1) {
    const { sheetId: from, formula } = formulas[index]!
    for (const area of (formula && referencedAreas(formula, from, sources)) || []) {
      const { sheetId, startRow, endRow, startColumn, endColumn } = area
      const sheet = readable.get(sheetId)
      if (!sheet) continue
      const lastRow = Math.min(endRow, sheet.lastRow)
      const columns = `${sheetId}!${startColumn}:${endColumn}`
      const done = covered.get(columns)
      if (!done || startRow > done.to + 1 || lastRow < done.from - 1) {
        if (!done || lastRow - startRow > done.to - done.from) {
          covered.set(columns, { from: startRow, to: lastRow })
        }
      } else {
        covered.set(columns, {
          from: Math.min(startRow, done.from),
          to: Math.max(lastRow, done.to),
        })
      }
      for (let row = startRow; row <= lastRow; row += 1) {
        if (done && row >= done.from && row <= done.to) {
          row = done.to
          continue
        }
        for (const key of Object.keys(sheet.rows[row] ?? {})) {
          const column = Number(key)
          const cellKey = `${sheetId}!${row}:${column}`
          if (column < startColumn || column > endColumn || seenCells.has(cellKey)) continue
          seenCells.add(cellKey)
          const cell = sheet.rows[row]?.[column]
          const text = cell?.f || (cell?.si && sheet.resolveShared(row, column, cell.si))
          if (text) formulas.push({ sheetId, row, column, formula: text })
        }
      }
    }
  }
  const all = dependentFormulas(formulas, areas, sources)
  let { reached } = all
  // Formulas that may read anything count as changed, and so does all that
  // reads them. That is right for a save, but here it would cry wolf.
  if (all.unknown.size > 0 && formulas.some((cell) => kept.has(cell) && reached.has(cell))) {
    const known = formulas.filter((cell) => !all.unknown.has(cell))
    ;({ reached } = dependentFormulas(known, areas, sources))
  }
  return formulas.filter((cell) => kept.has(cell) && reached.has(cell))
}

/** One line naming the cells; the sheet only where there is more than one. */
export function keptFormulaMessage(
  cells: readonly FormulaCellText[],
  sheets: readonly { readonly id: string; readonly name: string }[],
): string {
  const named = cells.slice(0, NAMED_CELLS).map(({ sheetId, row, column }) => {
    const address = `${columnLabel(column)}${row + 1}`
    const sheet = sheets.find(({ id }) => id === sheetId)?.name
    return sheets.length > 1 && sheet ? `${sheet}!${address}` : address
  })
  if (cells.length > NAMED_CELLS) named.push('…')
  return t('appFormulaKeptOldResult', { cells: named.join(', ') })
}

interface Pending {
  timer: ReturnType<typeof setTimeout> | null
  areas: ChangedArea[]
  /** Cells already told about: once is enough. */
  readonly told: Set<string>
}
const pendingByState = new WeakMap<LazyWorkbookState, Pending>()

/** After an edit settles, names the cells it leaves with an old result. */
export function queueKeptFormulaNotice(
  runtime: UniverRuntime,
  lazyWorkbookRef: { readonly current: LazyWorkbookState | null },
  sheetId: string,
  edited: readonly { readonly row: number; readonly column: number }[],
  notify: (message: string) => void,
): void {
  const state = lazyWorkbookRef.current
  if (!state) return
  const pending = pendingByState.get(state) ?? { timer: null, areas: [], told: new Set<string>() }
  pendingByState.set(state, pending)
  for (const { row, column } of edited) {
    pending.areas.push({
      sheetId,
      startRow: row,
      endRow: row,
      startColumn: column,
      endColumn: column,
    })
  }
  if (pending.timer) clearTimeout(pending.timer)
  pending.timer = setTimeout(() => {
    pending.timer = null
    const areas = pending.areas.splice(0)
    if (lazyWorkbookRef.current !== state) return
    const cells = keptFormulasReached(runtime, state, areas, pending.told)
    if (cells.length === 0) return
    for (const cell of cells) pending.told.add(cellAt(cell))
    const sheets = runtime.univerAPI.getActiveWorkbook()?.getSheets() ?? []
    notify(
      keptFormulaMessage(
        cells,
        sheets.map((sheet) => ({ id: sheet.getSheetId(), name: sheet.getSheetName() })),
      ),
    )
  }, NOTICE_DELAY_MS)
}
