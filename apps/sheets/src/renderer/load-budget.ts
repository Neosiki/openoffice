import { MAX_RANGE_OP_CELLS } from '@genoffice/xlsx-gateway/domain/workbook-dsl'

import {
  FORMULA_MODE_MAX_CELLS,
  FORMULA_MODE_MAX_STORED_CELLS,
  FULL_LOAD_MAX_CELLS,
  FULL_LOAD_MAX_GRID_CELLS,
  FULL_LOAD_MAX_STORED_CELLS,
} from './app-constants'
import type { LazyWorkbookState } from './univer-state'

export interface CellCountedSheet {
  readonly rowCount: number
  readonly columnCount: number
  readonly storedCellCount?: number | undefined
  readonly valueCellCount?: number | undefined
  readonly valueRowCount?: number | undefined
  readonly valueColumnCount?: number | undefined
}

export interface WorkbookCellCounts {
  /// Sum of the boxes the value cells span; a sheet without a reported
  /// extent (older binary, count budget spent) contributes its bounding box.
  readonly gridCells: number
  /// Sum of stored cells (value, formula or style); falls back to the
  /// bounding box per sheet when the sidecar did not report a count.
  readonly storedCells: number
  /// Sum of value/formula cells; falls back to storedCells per sheet.
  readonly valueCells: number
}

export function workbookCellCounts(sheets: readonly CellCountedSheet[]): WorkbookCellCounts {
  let gridCells = 0
  let storedCells = 0
  let valueCells = 0
  for (const sheet of sheets) {
    const box = sheet.rowCount * sheet.columnCount
    const stored = sheet.storedCellCount ?? box
    const hasValueBox = sheet.valueRowCount !== undefined && sheet.valueColumnCount !== undefined
    gridCells += hasValueBox ? sheet.valueRowCount * sheet.valueColumnCount : box
    storedCells += stored
    valueCells += sheet.valueCellCount ?? stored
  }
  return { gridCells, storedCells, valueCells }
}

/// Formula mode preloads the whole workbook at open, so it is bounded like
/// Full Load and additionally by the formulas the engine must hold (value
/// cells) and by the preload's own cost (stored cells, style-only blanks too).
export function opensInFormulaMode(counts: WorkbookCellCounts): boolean {
  return (
    counts.valueCells <= FORMULA_MODE_MAX_CELLS &&
    counts.storedCells <= FORMULA_MODE_MAX_STORED_CELLS &&
    fitsFullLoad(counts)
  )
}

/// Heap one cell takes once it is loaded, its share of the texts included:
/// 35 to 60 bytes measured, the most with a different text in every cell.
const BYTES_PER_LOADED_CELL = 60
/// The part of the computer's memory a loaded workbook may take.
const LOAD_MEMORY_SHARE = 1 / 12
/// Assumed where the host does not tell.
const DEFAULT_MEMORY_BYTES = 4 * 1024 ** 3

/// Cells of one workbook to keep in memory on a computer with this much of it:
/// about 12 million with 8 GB, 24 million with 16 GB.
export function loadedCellLimit(memoryBytes: number | undefined): number {
  return Math.floor(
    ((memoryBytes ?? DEFAULT_MEMORY_BYTES) * LOAD_MEMORY_SHARE) / BYTES_PER_LOADED_CELL,
  )
}

/// Once the grid has the whole workbook a range op is one change whatever its
/// size (wide-edits.ts); how many cells this computer keeps is the end of it.
export function rangeOpLimit(state: Pick<LazyWorkbookState, 'live'>): number {
  if (!state.live?.ready) return MAX_RANGE_OP_CELLS
  return Math.max(MAX_RANGE_OP_CELLS, loadedCellLimit(window.desktopApi.systemMemoryBytes))
}

/// Whether a streamed workbook is loaded whole in the background after it opens.
export function loadsWhole(counts: WorkbookCellCounts, memoryBytes: number | undefined): boolean {
  return counts.storedCells <= loadedCellLimit(memoryBytes)
}

/// Full Load makes every stored cell resident and the block install writes
/// a dense matrix over the value box, so all three counts bound it.
export function fitsFullLoad(counts: WorkbookCellCounts): boolean {
  return (
    counts.valueCells <= FULL_LOAD_MAX_CELLS &&
    counts.storedCells <= FULL_LOAD_MAX_STORED_CELLS &&
    counts.gridCells <= FULL_LOAD_MAX_GRID_CELLS
  )
}
