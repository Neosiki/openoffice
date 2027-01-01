/**
 * Workbooks with looks, what they hold cell by cell, and a stand-in for the command: it moves
 * rows, writes cells and works out sums and products, for the files of these tests only.
 */
import { OfficeFile } from '../../src/main/projects/bundle/files/ooxml'
import {
  readGrid,
  type Grid,
  type GridCell,
  type GridSheet,
} from '../../src/main/projects/bundle/files/sheet-grid'
import { cellAddress, parseCell } from '../../src/main/projects/bundle/files/sheet-refs'
import { replaceEntries } from '../../src/main/projects/bundle/files/zip'
import { reviserOver } from '../../src/main/projects/bundle/revise/reviser'
import { moved, type RowMove } from '../../src/main/projects/bundle/revise/sheet-formula'
import type { RunSheet, SheetRun } from '../../src/main/projects/bundle/revise/sheet-ops'
import type { Change, Revised } from '../../src/main/projects/bundle/revise/types'
import { partOf } from './bundle-files'
import { XML } from './bundle-office'
import { SameThread } from './bundle-reader'

const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'

/** Styles of `withLooks`, by what they show; `priceBold` is another look of the same number */
export const LOOK = {
  date: 1,
  time: 2,
  both: 3,
  price: 4,
  percent: 5,
  thousands: 6,
  text: 7,
  priceBold: 8,
}
const CODES = ['#,##0&quot;원&quot;', '#,##0,']
const LOOKS = `${XML}<styleSheet xmlns="${MAIN}"><numFmts count="2">${CODES.map((code, n) => `<numFmt numFmtId="${176 + n}" formatCode="${code}"/>`).join('')}</numFmts><cellXfs count="9">${[0, 14, 20, 22, 176, 9, 177, 49, 176].map((id) => `<xf numFmtId="${id}"/>`).join('')}</cellXfs></styleSheet>`

/** The workbook with more formats for its cells to name */
export const withLooks = (bytes: Uint8Array): Uint8Array =>
  replaceEntries(bytes, new Map([['xl/styles.xml', Buffer.from(LOOKS)]]))

/** Puts something into the part of a sheet, behind its cells */
export const behindCells = (bytes: Uint8Array, xml: string, sheet = 1): Uint8Array => {
  const part = `xl/worksheets/sheet${sheet}.xml`
  const now = partOf(bytes, part).replace('</sheetData>', `</sheetData>${xml}`)
  return replaceEntries(bytes, new Map([[part, Buffer.from(now)]]))
}

export const withoutRules = (bytes: Uint8Array): Uint8Array => {
  const part = 'xl/worksheets/sheet1.xml'
  const now = partOf(bytes, part).replace(/<conditionalFormatting.*<\/conditionalFormatting>/s, '')
  return replaceEntries(bytes, new Map([[part, Buffer.from(now)]]))
}

export const gridOf = (bytes: Uint8Array): Grid => readGrid(new OfficeFile(bytes))

const heldIn = ({ formula, text }: GridCell): string =>
  formula === undefined ? text : `=${formula} → ${text}`

/** Every cell that holds something: its text, or its formula with what that gave */
export function held(bytes: Uint8Array): Record<string, Record<string, string>> {
  return Object.fromEntries(
    gridOf(bytes).sheets.map(({ name, rows }) => [
      name,
      Object.fromEntries(
        [...rows.values()].flatMap((cells) =>
          [...cells.values()]
            .filter(({ kind, formula }) => kind !== 'empty' || formula !== undefined)
            .map((cell) => [cellAddress(cell), heldIn(cell)]),
        ),
      ),
    ]),
  )
}

const ERROR = /^#[A-Z/0]+[!?]?$/

/** `SUM` of a range, and figures and cells with + - * / between them */
function workOut(grid: Grid): void {
  const values = new Map<GridCell, number | string>()
  const cellOf = (sheet: GridSheet, address: string) => {
    const { row, column } = parseCell(address)!
    return sheet.rows.get(row)?.get(column)
  }
  const valueOf = (sheet: GridSheet, cell: GridCell | undefined): number | string => {
    if (!cell) return 0
    if (cell.formula === undefined) return cell.kind === 'text' ? '#VALUE!' : Number(cell.text || 0)
    const known = values.get(cell)
    if (known !== undefined) return known
    values.set(cell, '#REF!')
    let error = ''
    const read = (own: GridSheet, address: string): number => {
      const value = valueOf(own, cellOf(own, address))
      if (typeof value === 'number') return value
      error ||= value
      return 0
    }
    const named = (name: string | undefined) =>
      name === undefined ? sheet : grid.sheets.find((one) => one.name === name.slice(0, -1))!
    const figures = cell.formula
      .replace(
        /SUM\((\p{L}+!)?\$?([A-Z]+)\$?(\d+):\$?[A-Z]+\$?(\d+)\)/gu,
        (_all, name, column, from, to) => {
          let sum = 0
          for (let row = Number(from); row <= Number(to); row++) {
            const one = cellOf(named(name), `${column}${row}`)
            // a sum goes over texts
            if (one && (one.formula !== undefined || one.kind === 'number'))
              sum += read(named(name), `${column}${row}`)
          }
          return String(sum)
        },
      )
      .replace(/(\p{L}+!)?\$?([A-Z]+)\$?(\d+)/gu, (_all, name, column, row) =>
        String(read(named(name), `${column}${row}`)),
      )
    if (!/^[\d.+*/()\s-]+$/.test(figures)) error ||= '#NAME?'
    const result = error ? Number.NaN : (new Function(`return ${figures}`)() as number)
    const value = error || (Number.isFinite(result) ? result : '#DIV/0!')
    values.set(cell, value)
    return value
  }
  for (const sheet of grid.sheets) {
    for (const cells of sheet.rows.values()) {
      for (const cell of cells.values()) {
        if (cell.formula === undefined) continue
        cell.text = String(valueOf(sheet, cell))
        cell.kind = ERROR.test(cell.text) ? 'error' : 'number'
      }
    }
  }
}

function moveRows(grid: Grid, { op, sheet: name, row: at, count }: SheetRun['rows'][number]): void {
  const move: RowMove = {
    sheet: name,
    kind: op === 'insert_rows' ? 'insert' : 'delete',
    after: at - 1,
    count,
  }
  for (const sheet of grid.sheets) {
    const rows: GridSheet['rows'] = new Map()
    for (const [row, cells] of sheet.rows) {
      const isGone = sheet.name === name && move.kind === 'delete' && row >= at && row < at + count
      if (isGone) continue
      const isMoved = sheet.name === name && row >= at
      const now = isMoved ? row + (move.kind === 'insert' ? count : -count) : row
      for (const cell of cells.values()) {
        cell.row = now
        if (cell.formula === undefined) continue
        const formula = moved(cell.formula, sheet.name, move)
        if (formula.includes('#REF!')) throw new Error('A formula references the deleted range')
        cell.formula = formula
      }
      rows.set(now, cells)
    }
    sheet.rows = rows
  }
}

function writeCells(grid: Grid, writes: SheetRun['cells']): void {
  for (const { sheet: name, cell: address, value, formula, style } of writes) {
    const { rows } = grid.sheets.find((one) => one.name === name)!
    const { row, column } = parseCell(address)!
    const cells = rows.get(row) ?? new Map<number, GridCell>()
    rows.set(row, cells)
    const code = style?.numberFormat
    const own = code === undefined ? -1 : grid.formats.findIndex((format) => format.code === code)
    const cell: GridCell = {
      row,
      column,
      kind:
        value === null || formula !== undefined
          ? 'empty'
          : typeof value === 'number'
            ? 'number'
            : 'text',
      text: String(value ?? ''),
      style: own >= 0 ? own : (cells.get(column)?.style ?? 0),
      ...(formula !== undefined && { formula: formula.slice(1) }),
    }
    cells.set(column, cell)
  }
}

const escaped = (text: string) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;')

function cellXml(cell: GridCell): string {
  const { kind, text, formula, style } = cell
  const start = `<c r="${cellAddress(cell)}"${style ? ` s="${style}"` : ''}`
  if (formula !== undefined) {
    const type = kind === 'error' ? ' t="e"' : ''
    return `${start}${type}><f>${escaped(formula)}</f><v>${text}</v></c>`
  }
  if (kind === 'empty') return `${start}/>`
  return kind === 'text'
    ? `${start} t="inlineStr"><is><t xml:space="preserve">${escaped(text)}</t></is></c>`
    : `${start}><v>${text}</v></c>`
}

const inOrder = <T>(map: ReadonlyMap<number, T>) => [...map].sort(([a], [b]) => a - b)

export interface StandIn {
  run: RunSheet
  runs: SheetRun[]
}

/** `spoil` changes what the command would have written, to see whether anybody notices */
export function standIn(spoil?: (grid: Grid) => void): StandIn {
  const runs: SheetRun[] = []
  return {
    runs,
    async run(draft, work) {
      runs.push(structuredClone(work))
      const grid = gridOf(draft)
      try {
        writeCells(grid, work.first)
        for (const move of work.rows) moveRows(grid, move)
      } catch (error) {
        return { problem: (error as Error).message }
      }
      writeCells(grid, work.cells)
      workOut(grid)
      spoil?.(grid)
      const contents = grid.sheets.map(({ part, rows }): [string, Uint8Array] => {
        const all = inOrder(rows).map(
          ([row, cells]) =>
            `<row r="${row}">${inOrder(cells)
              .map(([, cell]) => cellXml(cell))
              .join('')}</row>`,
        )
        const xml = partOf(draft, part).replace(
          /<sheetData>.*<\/sheetData>|<sheetData\/>/s,
          () => `<sheetData>${all.join('')}</sheetData>`,
        )
        return [part, Buffer.from(xml)]
      })
      return {
        bytes: replaceEntries(draft, new Map(contents)),
        broken: [],
        brokenBefore: [],
        worksOut: true,
      }
    },
  }
}

/** Changes a workbook as the app does it; `now` is the file as the person left it */
export async function changeSheets(
  base: Uint8Array,
  changes: readonly Change[],
  { now = base, command = standIn() }: { now?: Uint8Array; command?: Pick<StandIn, 'run'> } = {},
): Promise<Revised> {
  const reviser = reviserOver(new SameThread(), { runSheet: command.run })
  return reviser.revise({ ext: 'xlsx', base, now, changes })
}

type Done = Extract<Revised, { status: 'ok' }>

export async function changed(...given: Parameters<typeof changeSheets>): Promise<Done> {
  const result = await changeSheets(...given)
  if (result.status !== 'ok') throw new Error(JSON.stringify(result))
  return result
}

export async function reasonFor(base: Uint8Array, ...changes: Change[]): Promise<string> {
  const result = await changeSheets(base, changes)
  if (result.status !== 'invalid') throw new Error(result.status)
  return result.why.map(({ change, reason }) => `${change}: ${reason}`).join('\n')
}

/** What a person is shown, in short */
export const shown = ({ made }: Pick<Done, 'made'>): string[] =>
  made.map(({ where, was, now }) => `${where.sheet} ${where.cell}: ${was} → ${now}`)
