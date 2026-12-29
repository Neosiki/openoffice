/**
 * What the tables of the file give their cells: stripes, header and edges.
 *
 * It belongs to the place and not to the cell, but the loader lays it into the
 * cells' styles (applyTableBanding). So where cells change places, as in a
 * sort, the table's part has to stay and be laid over what came; and what is
 * journaled of a cell is its own part, or the save would write the stripes into
 * the file as formats of the cells.
 */
import type {
  ICellData,
  IRange,
  IStyleData,
  ObjectMatrix,
  Nullable,
  Styles,
  Worksheet,
} from '@univerjs/core'
import { SheetsFilterService } from '@univerjs/sheets-filter'

import type { WorkbookFile } from '../shared/desktop-api'
import type { Rows, StyleRef } from './cell-restyle'
import { lazySheetMeta, type LazyWorkbookState, type UniverRuntime } from './univer-state'
import { applyTableBanding, type StripeParity } from './univer-sync'
import { fileRangeToScreenRange } from './view-transform'

export type FileTable = WorkbookFile['sheets'][number]['tables'][number]
type Matrix = ObjectMatrix<Nullable<ICellData>>

/** Of rows that look alike, one name; the header, the totals, the first and the last row each have their own. */
interface RowKind {
  readonly name: string
  /** A data row, which has one of two stripes. */
  readonly striped: boolean
}

function kindOf(table: FileTable, row: number): RowKind | null {
  const { startRow, endRow } = table.range
  if (row < startRow || row > endRow) return null
  const striped =
    row >= startRow + table.headerRowCount && row <= endRow - (table.totalsRowCount ?? 0)
  return { name: !striped || row === startRow || row === endRow ? `r${row}` : '', striped }
}

/** Stripes count from the first data row. */
const stripeOf = (table: FileTable, row: number): number =>
  (row - table.range.startRow - table.headerRowCount) % 2

/** Names what the tables make of a place; '' where there is none. */
export function bandOf(
  tables: readonly FileTable[],
  row: number,
  column: number,
  parities: StripeParity = [],
): string {
  let band = ''
  tables.forEach((table, at) => {
    const kind = kindOf(table, row)
    if (!kind || column < table.range.startColumn || column > table.range.endColumn) return
    const parity = parities[at]?.get(row) ?? stripeOf(table, row)
    band += `t${at}c${column}${kind.name}${kind.striped ? `p${parity}` : ''}`
  })
  return band
}

/** The tables of a sheet's file where they stand on screen now. */
export function tablesOnScreen(state: LazyWorkbookState, sheetId: string): FileTable[] {
  const ops = state.editJournal.structuralOps.get(sheetId) ?? []
  return (lazySheetMeta(state, sheetId)?.tables ?? []).flatMap((table) => {
    const range = fileRangeToScreenRange(ops, table.range)
    return range ? [{ ...table, range }] : []
  })
}

const EDGES = ['t', 'b', 'l', 'r'] as const
const colorOf = (color: unknown): string | undefined =>
  (color as { rgb?: string } | null | undefined)?.rgb || undefined

/** One table laid over the styles of its cells. */
class TableBand {
  /** By column and kind of row. */
  private readonly looks = new Map<string, readonly IStyleData[]>()
  private readonly own = new Map<string, Map<StyleRef, StyleRef>>()

  constructor(
    private readonly styles: Styles,
    readonly table: FileTable,
  ) {}

  has(row: number, column: number): boolean {
    const { startRow, endRow, startColumn, endColumn } = this.table.range
    return row >= startRow && row <= endRow && column >= startColumn && column <= endColumn
  }

  /** What is left of a style without the table's part. */
  ownStyle(style: StyleRef, row: number, column: number): StyleRef {
    const kind = kindOf(this.table, row)
    if (style === undefined || !kind) return style
    const place = `${column}:${kind.name}`
    let known = this.own.get(place)
    if (!known) this.own.set(place, (known = new Map()))
    if (!known.has(style)) {
      const given = this.styles.get(style)
      known.set(style, given ? this.named(this.without(given, row, column)) : undefined)
    }
    return known.get(style)
  }

  /** A cell's own style with the table's part over it. */
  styleAt(own: StyleRef, row: number, column: number, stripe: number): StyleRef {
    const given = own === undefined ? undefined : this.styles.get(own)
    return this.named(this.banded(given ?? undefined, row, column, stripe))
  }

  private named(style: IStyleData | undefined): StyleRef {
    if (!style || Object.keys(style).length === 0) return undefined
    return this.styles.setValue(style) ?? undefined
  }

  private banded(own: IStyleData | undefined, row: number, column: number, stripe: number) {
    const cell: ICellData = own ? { s: own } : {}
    const range = { startRow: row, endRow: row, startColumn: column, endColumn: column }
    applyTableBanding([[cell]], range, [this.table], undefined, [new Map([[row, stripe]])])
    return cell.s as IStyleData | undefined
  }

  /// What the table may have given a cell here. Of a data row either stripe
  /// and the outer edges: which it was depends on the rows a filter hid then,
  /// and on where the table ended.
  private looksAt(row: number, column: number): readonly IStyleData[] {
    const kind = kindOf(this.table, row)
    const place = `${column}:${kind?.striped ? '' : kind?.name}`
    let looks = this.looks.get(place)
    if (!looks) {
      const { startRow, endRow } = this.table.range
      const first = startRow + this.table.headerRowCount
      const last = endRow - (this.table.totalsRowCount ?? 0)
      const rows = kind?.striped ? [row, first, last] : [row]
      looks = rows
        .flatMap((at) => [0, 1].map((stripe) => this.banded(undefined, at, column, stripe)))
        .filter((look) => look !== undefined)
      this.looks.set(place, looks)
    }
    return looks
  }

  private without(style: IStyleData, row: number, column: number): IStyleData {
    const own: IStyleData = { ...style }
    // A format from the file names every part; Univer's word for no fill and
    // the default text color stand in it.
    const isWhole = 'ff' in style || 'fs' in style
    for (const look of this.looksAt(row, column)) {
      if (look.bl && own.bl) delete own.bl
      const fill = colorOf(look.bg)
      if (fill && colorOf(own.bg) === fill) {
        if (isWhole) own.bg = { rgb: '' }
        else delete own.bg
        const text = colorOf(look.cl)
        if (text && colorOf(own.cl) === text) {
          if (isWhole) own.cl = { rgb: '#000000' }
          else delete own.cl
        }
      }
      if (!look.bd || !own.bd) continue
      const edges = { ...own.bd }
      for (const edge of EDGES) {
        if (look.bd[edge] && JSON.stringify(edges[edge]) === JSON.stringify(look.bd[edge])) {
          delete edges[edge]
        }
      }
      if (Object.keys(edges).length > 0) own.bd = edges
      else delete own.bd
    }
    return own
  }
}

const isRange = ({ startRow, endRow, startColumn, endColumn }: IRange): boolean =>
  startRow <= endRow && startColumn <= endColumn

const shared = (one: IRange, other: IRange): IRange => ({
  startRow: Math.max(one.startRow, other.startRow),
  endRow: Math.min(one.endRow, other.endRow),
  startColumn: Math.max(one.startColumn, other.startColumn),
  endColumn: Math.min(one.endColumn, other.endColumn),
})

/** What is left of a range without the cells of another one. */
function beside(range: IRange, taken: IRange): IRange[] {
  const both = shared(range, taken)
  if (!isRange(both)) return [range]
  const { startRow, endRow } = both
  return [
    { ...range, endRow: startRow - 1 },
    { ...range, startRow: endRow + 1 },
    { ...range, startRow, endRow, endColumn: both.startColumn - 1 },
    { ...range, startRow, endRow, startColumn: both.endColumn + 1 },
  ].filter(isRange)
}

function setStyle(
  matrix: Matrix,
  cell: ICellData | undefined,
  row: number,
  column: number,
  style: StyleRef,
): void {
  if ((cell?.s ?? undefined) === style) return
  if (!cell) matrix.setValue(row, column, { s: style! })
  else if (style !== undefined) cell.s = style
  else {
    delete cell.s
    if (Object.keys(cell).length === 0) matrix.realDeleteValue(row, column)
  }
}

export interface Relaying {
  /** The row a row's cells stood in before; left out: where they are. */
  readonly sourceOf?: (row: number) => number
  /** The cells have their own styles only. */
  readonly isBare?: boolean
  /** Rows without a stripe: the next one that shows gets it. */
  readonly isHidden?: (row: number) => boolean
}

export class TableBands {
  private readonly bands: readonly TableBand[]

  constructor(styles: Styles, tables: readonly FileTable[]) {
    this.bands = tables.map((table) => new TableBand(styles, table))
  }

  touches({ startRow, endRow, startColumn, endColumn }: IRange): boolean {
    return this.bands.some(
      ({ table: { range } }) =>
        range.startRow <= endRow &&
        range.endRow >= startRow &&
        range.startColumn <= endColumn &&
        range.endColumn >= startColumn,
    )
  }

  /** The parts of a range that lie in a table, and those that do not. */
  partsOf(span: IRange): { inside: IRange[]; outside: IRange[] } {
    const inside = this.bands.map(({ table }) => shared(span, table.range)).filter(isRange)
    const outside = inside.reduce<IRange[]>(
      (rest, taken) => rest.flatMap((one) => beside(one, taken)),
      [span],
    )
    return { inside, outside }
  }

  /** What is left of the style of a cell in this place without the table's part. */
  ownStyle(style: StyleRef, row: number, column: number): StyleRef {
    const band = this.bands.find((one) => one.has(row, column))
    return band ? band.ownStyle(style, row, column) : style
  }

  /** Leaves the cells of the tables their own styles only. */
  strip(matrix: Matrix): void {
    const rows = matrix.getMatrix() as Rows
    for (const band of this.bands) {
      const { startRow, endRow, startColumn, endColumn } = band.table.range
      for (let row = startRow; row <= endRow; row += 1) {
        for (let column = startColumn; column <= endColumn; column += 1) {
          const cell = rows[row]?.[column]
          if (cell?.s) setStyle(matrix, cell, row, column, band.ownStyle(cell.s, row, column))
        }
      }
    }
  }

  /** Lays the tables' part anew over the cells of a range. */
  relay(matrix: Matrix, range: IRange, { sourceOf, isBare, isHidden }: Relaying = {}): void {
    const rows = matrix.getMatrix() as Rows
    for (const band of this.bands) {
      const { table } = band
      const firstRow = Math.max(range.startRow, table.range.startRow)
      const lastRow = Math.min(range.endRow, table.range.endRow)
      const firstColumn = Math.max(range.startColumn, table.range.startColumn)
      const lastColumn = Math.min(range.endColumn, table.range.endColumn)
      const changes = new Map<string, Map<StyleRef, StyleRef>[]>()
      let shown = 0
      if (isHidden) {
        for (let row = table.range.startRow + table.headerRowCount; row < firstRow; row += 1) {
          if (!isHidden(row)) shown += 1
        }
      }
      for (let row = firstRow; row <= lastRow; row += 1) {
        const kind = kindOf(table, row)!
        if (isHidden?.(row)) continue
        const stripe = isHidden && kind.striped ? shown++ % 2 : stripeOf(table, row)
        const source = sourceOf?.(row) ?? row
        const from = kindOf(table, source)
        const stays = from?.name === kind.name && stripeOf(table, source) === stripe
        if (sourceOf && !isHidden && stays) continue
        const change = `${from?.name ?? 'x'}>${kind.name}${kind.striped ? stripe : ''}`
        let columns = changes.get(change)
        if (!columns) {
          columns = Array.from({ length: lastColumn - firstColumn + 1 }, () => new Map())
          changes.set(change, columns)
        }
        for (let column = firstColumn; column <= lastColumn; column += 1) {
          const cell = rows[row]?.[column]
          const style = cell?.s ?? undefined
          const known = columns[column - firstColumn]!
          if (!known.has(style)) {
            const own = isBare ? style : this.ownStyle(style, source, column)
            known.set(style, band.styleAt(own, row, column, stripe))
          }
          setStyle(matrix, cell, row, column, known.get(style))
        }
      }
    }
  }
}

export const WHOLE_SHEET: IRange = {
  startRow: 0,
  endRow: Infinity,
  startColumn: 0,
  endColumn: Infinity,
}

/** With a filter on, stripes count the rows that show. */
export function hiddenByFilter(
  runtime: UniverRuntime,
  sheet: Worksheet,
): ((row: number) => boolean) | undefined {
  const filter = runtime.univer
    .__getInjector()
    .get(SheetsFilterService)
    .getFilterModel(sheet.getUnitId(), sheet.getSheetId())
  return filter && filter.filteredOutRows.size > 0 ? (row) => sheet.getRowFiltered(row) : undefined
}

/** Lays the file tables' part anew over the cells of a range; null: no table is there. */
export function relayTables(
  runtime: UniverRuntime,
  state: LazyWorkbookState,
  sheetId: string,
  range: IRange = WHOLE_SHEET,
  how: Relaying = {},
): TableBands | null {
  const workbook = runtime.univerAPI.getActiveWorkbook()?.getWorkbook()
  const sheet = workbook?.getSheetBySheetId(sheetId)
  const bands = workbook && tableBandsIn(state, sheetId, workbook.getStyles(), range)
  if (!sheet || !bands) return null
  const isHidden = hiddenByFilter(runtime, sheet)
  bands.relay(sheet.getCellMatrix(), range, isHidden ? { ...how, isHidden } : how)
  return bands
}

/**
 * Cells as a write gives them, without what a table gave the cells they were
 * copied from: in the table it would be saved as formats of their own.
 */
export function withoutTableLook<T>(
  runtime: UniverRuntime,
  state: LazyWorkbookState,
  sheetId: string,
  cellValue: T,
): T {
  const styles = runtime.univerAPI.getActiveWorkbook()?.getWorkbook().getStyles()
  const bands = styles && tableBandsIn(state, sheetId, styles, WHOLE_SHEET)
  if (!bands || !cellValue) return cellValue
  let changed = false
  const rows = Object.entries(cellValue as Rows).map(([rowKey, cells]) => {
    const bare = Object.entries(cells ?? {}).map(([columnKey, cell]) => {
      const own = cell?.s ? bands.ownStyle(cell.s, Number(rowKey), Number(columnKey)) : cell?.s
      if (own === cell?.s) return [columnKey, cell] as const
      changed = true
      // the style itself: the journal knows none by name
      return [columnKey, { ...cell, s: styles.get(own) ?? null }] as const
    })
    return [rowKey, Object.fromEntries(bare)] as const
  })
  return changed ? (Object.fromEntries(rows) as T) : cellValue
}

/** The range of the cells that a write gives a style; null: none. */
export function styledCells(cellValue: unknown): IRange | null {
  const span = { startRow: Infinity, endRow: -1, startColumn: Infinity, endColumn: -1 }
  for (const [rowKey, cells] of Object.entries((cellValue ?? {}) as Rows)) {
    for (const [columnKey, cell] of Object.entries(cells ?? {})) {
      if (cell?.s === undefined) continue
      const [row, column] = [Number(rowKey), Number(columnKey)]
      span.startRow = Math.min(span.startRow, row)
      span.endRow = Math.max(span.endRow, row)
      span.startColumn = Math.min(span.startColumn, column)
      span.endColumn = Math.max(span.endColumn, column)
    }
  }
  return span.endRow < 0 ? null : span
}

/** The bands of the tables that the file has in the range, or null. */
export function tableBandsIn(
  state: LazyWorkbookState,
  sheetId: string,
  styles: Styles,
  range: IRange,
): TableBands | null {
  const tables = tablesOnScreen(state, sheetId)
  if (tables.length === 0) return null
  const bands = new TableBands(styles, tables)
  return bands.touches(range) ? bands : null
}
