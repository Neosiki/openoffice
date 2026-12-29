import type {
  BulkConstantFill,
  SheetFormulaValues,
} from '@genoffice/xlsx-gateway/gateway/xlsx-gateway'

import type { WorkbookSaveRequest } from './desktop-api'

/**
 * The content of many cells as one string. Crossing the context bridge costs
 * microseconds for every element of an array and next to nothing for a string,
 * and a list may hold a whole column or a whole sheet.
 */
type CellContent = string | number | boolean | null | { readonly error: string }

/** undefined: the cell keeps what it has. */
export type CellList = readonly (CellContent | undefined)[]

const KEPT: [] = []

export function packCells(cells: CellList): string {
  // Not `map`, which leaves out the places of an array that nothing was put in:
  // they would be written as null, which empties a cell.
  return JSON.stringify(Array.from(cells, (cell) => (cell === undefined ? KEPT : cell)))
}

function isContent(cell: unknown): cell is CellContent {
  if (cell === null || typeof cell !== 'object') return cell !== undefined
  const { error, ...others } = cell as { error?: unknown }
  return typeof error === 'string' && Object.keys(others).length === 0
}

/** Reads a list of `count` cells back; throws when the text is not one. */
export function unpackCells(text: string, count: number): (CellContent | undefined)[] {
  const cells: unknown = JSON.parse(text)
  if (!Array.isArray(cells) || cells.length !== count) {
    throw new Error('A list of cells has not the size of its range.')
  }
  return cells.map((cell: unknown) => {
    if (Array.isArray(cell) && cell.length === 0) return undefined
    if (!isContent(cell)) throw new Error('A list of cells holds something other than content.')
    return cell
  })
}

type NameOf = (sheetId: string) => string

/** The fills of a save as the gateway takes them. */
export function fillsToWrite(request: WorkbookSaveRequest, nameOf: NameOf): BulkConstantFill[] {
  return (request.bulkConstantFills ?? []).map(({ sheetId, values, ...fill }) => {
    const { startRow, endRow, startColumn, endColumn } = fill
    const count = (endRow - startRow + 1) * (endColumn - startColumn + 1)
    const cells = values === undefined ? undefined : unpackCells(values, count)
    if (cells?.some((cell) => typeof cell === 'object' && cell !== null)) {
      throw new Error('A fill holds an error value.')
    }
    return {
      sheetName: nameOf(sheetId),
      ...fill,
      ...(cells ? { values: cells as BulkConstantFill['values'] } : {}),
    }
  })
}

/** The recalculated formula results of a save as the gateway takes them. */
export function formulaResultsToWrite(
  request: WorkbookSaveRequest,
  nameOf: NameOf,
): SheetFormulaValues[] {
  const sheets = new Map<string, { cells: Results<'cells'>; columns: Results<'columns'> }>()
  const resultsOf = (sheetId: string) => {
    const name = nameOf(sheetId)
    let results = sheets.get(name)
    if (!results) sheets.set(name, (results = { cells: [], columns: [] }))
    return results
  }
  for (const { sheetId, ...cell } of request.formulaValues) resultsOf(sheetId).cells.push(cell)
  for (const { sheetId, column, row, count, values } of request.formulaColumns ?? []) {
    resultsOf(sheetId).columns.push({ column, row, values: unpackCells(values, count) })
  }
  return [...sheets].map(([sheetName, results]) => ({ sheetName, ...results }))
}
type Results<K extends 'cells' | 'columns'> = NonNullable<SheetFormulaValues[K]>[number][]
