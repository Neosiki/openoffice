/**
 * The values a chart shows in the PDF. The file keeps a copy of a chart's
 * values next to it, and the phone changes neither when a cell is edited: a
 * chart beside the new numbers would still show the old ones. The desktop
 * refreshes that copy (visual-edit-sync.ts) and records it as an edit of the
 * chart; here only the drawn chart gets the cells' values, and the document,
 * its journal and what a save writes stay as they are.
 */
import { parseRange, type RangeBounds } from '@genoffice/xlsx-gateway/domain/cell-address'
import { splitSheetRef } from '@genoffice/xlsx-gateway/domain/chart-visual'
import {
  chartCategoryVector,
  seriesOrientation,
} from '../../../../../../sheets/src/renderer/chart-category-vector'
import { journalEntriesInRange } from '../../../../../../sheets/src/renderer/edit-journal'
import type { WorkbookFile } from '../../../../../../sheets/src/shared/desktop-api'
import type {
  LazyWorkbookState,
  UniverRuntime,
} from '../../../../../../sheets/src/renderer/univer-state'
import { pcUniverSync } from '../grid/pcGridModules'

type Visual = WorkbookFile['visuals'][number]
type Chart = NonNullable<Visual['chart']>
type Series = Chart['series'][number]
type CellValue = string | number | boolean | null | undefined

interface CellRead {
  readonly grid: readonly (readonly CellValue[])[]
  readonly bounds: RangeBounds
  /** Whether an edit can have changed the range since the file was opened. */
  readonly touched: boolean
}

const isBlank = (value: CellValue) => value === null || value === undefined || value === ''

/** As the desktop reads a series value. */
function numberOf(value: CellValue): number {
  const number = typeof value === 'number' ? value : Number(String(value ?? '').trim())
  return Number.isFinite(number) ? number : 0
}

const textOf = (value: CellValue) => String(value ?? '').slice(0, 255)

/** `visual` with its chart showing the cells as they are now. */
export async function withCellValues(
  runtime: UniverRuntime,
  state: LazyWorkbookState,
  visual: Visual,
): Promise<Visual> {
  if (visual.kind !== 'chart' || !visual.chart) return visual
  const { chart } = visual
  const read = (ref: string | undefined) =>
    ref === undefined ? null : readCells(runtime, state, ref)
  const series: Series[] = []
  for (const one of chart.series) series.push(await current(one, read))
  return { ...visual, chart: { ...chart, series } }
}

async function current(
  series: Series,
  read: (ref: string | undefined) => Promise<CellRead | null> | null,
): Promise<Series> {
  let next = series
  const values = await read(series.valuesRef)
  if (values && (values.touched || series.values.length === 0)) {
    const cells = values.grid.flat()
    next = {
      ...next,
      values: cells.map(numberOf),
      blanks: cells.flatMap((value, index) => (isBlank(value) ? [index] : [])),
    }
  }
  const categories = await read(series.categoriesRef)
  if (categories && (categories.touched || series.categories.length === 0)) {
    const vector = chartCategoryVector(
      categories.grid,
      series.categories.length || next.values.length,
      values ? seriesOrientation(values.bounds) : undefined,
    )
    next = { ...next, categories: vector.map(textOf) }
  }
  const name = await read(series.nameRef)
  const nameText = textOf(name?.grid[0]?.[0])
  if (nameText !== '') next = { ...next, name: nameText }
  return next
}

/** The cells of a chart's reference; null when they cannot be told, and the file's copy stays. */
async function readCells(
  runtime: UniverRuntime,
  state: LazyWorkbookState,
  ref: string,
): Promise<CellRead | null> {
  const split = splitSheetRef(ref)
  const sheet =
    split &&
    runtime.univerAPI
      .getActiveWorkbook()
      ?.getSheets()
      .find((one) => one.getSheetName() === split.sheetName)
  if (!split || !sheet) return null
  const sheetId = sheet.getSheetId()
  try {
    const bounds = parseRange(split.range)
    const { values, pendingFormula } = await pcUniverSync.readChartGrid(
      state,
      runtime,
      sheetId,
      split.range,
    )
    // A formula without a result would be drawn as 0.
    if (pendingFormula) return null
    const { editJournal: journal } = state
    const edited =
      journalEntriesInRange(journal, sheetId, bounds).length > 0 ||
      (journal.bulkConstantFills.get(sheetId)?.length ?? 0) > 0 ||
      (journal.structuralOps.get(sheetId)?.length ?? 0) > 0
    // A formula can hang on an edited cell anywhere in the workbook.
    const recalculated =
      journal.cells.size > 0 &&
      sheet
        .getRange(split.range)
        .getCellDatas()
        .flat()
        .some((cell) => cell?.f != null || cell?.si != null)
    return { grid: values, bounds, touched: edited || recalculated }
  } catch {
    // A whole column, or too many cells.
    return null
  }
}
