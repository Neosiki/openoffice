/**
 * The two tables of fixtures/table-structure.hwp, and a table as fixtures/hangul-table-structure.json
 * writes it: its cells by their addresses, the sizes of the columns and rows, the lines of the cells.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect } from 'vitest'
import { HwpDocument } from '@rhwp/core'
import { type Cell, type TableEditor, tableEditor } from './table-editor'

export type Place = [row: number, col: number]
export type Table = [grid: string, columns: number[] | null, rows: number[] | null, lines: string]

/** "B3" as [row, column]. */
export const place = (address: string): Place => [
  Number(address.slice(1)) - 1,
  address.charCodeAt(0) - 65,
]
const placeName = (row: number, col: number) => `${String.fromCharCode(65 + col)}${row + 1}`

/** A cell as "B3", a merged one as "B3:C4". */
export function address({
  row,
  col,
  rowSpan,
  colSpan,
}: Omit<Cell, 'cellIdx' | 'width' | 'height'>) {
  const last = placeName(row + rowSpan - 1, col + colSpan - 1)
  return placeName(row, col) + (rowSpan * colSpan > 1 ? `:${last}` : '')
}

/** Where the tables are: the first is in the flow, the second a character. */
export const FIXTURE_TABLES = [
  { ppi: 0, ci: 2 },
  { ppi: 1, ci: 0 },
]
const file = readFileSync(join(import.meta.dirname, 'fixtures', 'table-structure.hwp'))

/** An editor on one of them, in a document of its own. */
export const fixtureTable = (table: number) =>
  tableEditor(new HwpDocument(file), FIXTURE_TABLES[table])

/** The lines the tables have, by kind, width and colour. */
const LINES: Record<string, string> = {
  '1 1 #000000': 't',
  '1 9 #c00000': 'T',
  '2 3 #0000ff': 'd',
}

/** The lines of a cell on its left, right, top and bottom, n for none, and its fill when it has one. */
export function linesOf(editor: TableEditor, cellIdx: number) {
  const { parentParaIndex: ppi, controlIndex: ci } = editor.pos as Record<string, number>
  const look = editor.wasm.getCellOwnProperties(0, ppi, ci, cellIdx)
  const lines = ['Left', 'Right', 'Top', 'Bottom'].map((side) => {
    const { type, width, color } = look[`border${side}`]
    return type === 0 ? 'n' : (LINES[`${type} ${width} ${color}`] ?? '?')
  })
  return lines.join('') + (look.fillType === 'solid' ? look.fillColor : '')
}

/** The cells in file order and their lines. */
export function shown(editor: TableEditor) {
  const cells = editor.cells()
  return {
    grid: cells.map(address).join(' '),
    lines: cells.map(({ cellIdx }) => linesOf(editor, cellIdx)).join(' '),
  }
}

export const sum = (numbers: number[]) => numbers.reduce((all, one) => all + one, 0)

/** The table is as the fixture has it. */
export function expectTable(editor: TableEditor, [grid, columns, rows, lines]: Table) {
  const now = shown(editor)
  expect(now.grid).toBe(grid)
  expect(now.lines).toBe(lines)
  for (const { row, col, colSpan, width } of columns ? editor.cells() : []) {
    const wanted = sum(columns!.slice(col, col + colSpan))
    // Hangul shares a width out to the unit, and rounds the other way here and there
    expect(Math.abs(width - wanted), `${placeName(row, col)}: ${width}, ${wanted}`).toBeLessThan(4)
  }
  editor.rows().forEach((height, row) => {
    // the rows are drawn to the pixel
    if (rows) expect(Math.abs(height - rows[row]), `row ${row + 1}: ${height}`).toBeLessThan(60)
  })
}
