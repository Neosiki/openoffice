/**
 * What an AI asks to change in the cells and rows of a workbook, checked against the cells it
 * read. The addresses are those of the file it read, also beside rows that come or go.
 */
import { cellAt, type GridCell, type GridSheet } from '../files/sheet-grid'
import { cellAddress, parseCell, type CellPosition } from '../files/sheet-refs'
import { formulaProblem, namesCells, namesItsRow, readsCell } from './sheet-formula'
import { expectedIn, readValue, type Stored } from './sheet-value'
import {
  coveredBy,
  linesOfWorkbook,
  ownerOf,
  usedArea,
  type OpenWorkbook,
  type WorkbookLine,
} from './sheet-view'
import { MAX_CHANGES, stepsOf, textProblem, type Step, type Wrong } from './steps'
import type { Change, SheetValue } from './types'

/** What a cell is to hold. `given`: as the AI wrote it */
export type Content = { given: string | number } & (
  { empty: true } | { formula: string } | { text: string } | { number: number; code?: string }
)

export interface CellStep extends CellPosition {
  change: number
  sheet: string
  content: Content
}

export interface AddStep {
  change: number
  sheet: string
  after: number
  count: number
  /** By new row and column; `{row}` stands in their formulas still */
  cells: Map<number, Content>[]
  /** The row of the sheet the new ones look like; none beside an empty row */
  like: number | null
}

export interface RemoveStep {
  change: number
  sheet: string
  first: number
  last: number
}

export interface SheetSteps {
  cells: CellStep[]
  adds: AddStep[]
  removes: RemoveStep[]
  /** Text boxes, headers and other lines that are no cells: for the lines of the document */
  texts: Step[]
}

const MAX_ROWS_AT_ONCE = 1000
const LAST_ROW = 1_048_576
const LAST_COLUMN = 16_384
/** Characters Excel takes in one cell */
const MAX_TEXT = 32_767

const NOT_BY_LINE =
  'In a workbook lines are neither added nor removed. Give a cell its value with `sheet`, `cell` and `value`; put rows in with `sheet`, `rowsAfter`, `count` and `cells`; take them out with `sheet` and `removeRows`.'

const OWNED = {
  array: 'A formula of another cell fills this one, so it takes no value of its own.',
  pivot: 'This cell belongs to a pivot table, which fills it by itself.',
  heading: 'This is the heading of a column of an Excel table, and the app does not change those.',
} as const

const isWhole = (value: unknown, from: number, to: number): value is number =>
  Number.isInteger(value) && (value as number) >= from && (value as number) <= to

/** Whether a cell holds this already */
export function isHeldBy(content: Content, cell: GridCell | undefined): boolean {
  const { formula, kind = 'empty', text = '', number } = cell ?? {}
  if ('formula' in content) return formula === content.formula
  if (formula !== undefined) return false
  if ('empty' in content) return kind === 'empty'
  if ('text' in content) return kind === 'text' && text === content.text
  return kind === 'number' && number === content.number
}

const lookOf = (sheet: GridSheet, row: number): string =>
  [...(sheet.rows.get(row)?.values() ?? [])]
    .filter(({ style }) => style > 0)
    .map(({ column, style }) => `${column} ${style}`)
    .join()

/** The row above, as the program does it; below a heading the first of the rows it is for */
function likeRow(sheet: GridSheet, after: number): number | null {
  const [above, below, next] = [after, after + 1, after + 2].map((row) => lookOf(sheet, row))
  const isHeading = below !== '' && above !== below && (below === next || above === '')
  if (isHeading) return after + 1
  return sheet.rows.has(after) ? after : null
}

const keyOf = ({ name }: GridSheet, position: CellPosition) => `${name}\n${cellAddress(position)}`

class SheetChanges {
  readonly wrong: Wrong[] = []
  private readonly cells = new Map<string, CellStep>()
  private readonly adds: AddStep[] = []
  private readonly removes: RemoveStep[] = []
  private readonly texts = new Map<number, { change: number; text: string }>()
  private lines: WorkbookLine[] | null = null

  constructor(private readonly book: OpenWorkbook) {}

  take(change: number, asked: Change): void {
    const problem =
      change >= MAX_CHANGES
        ? `A document takes ${MAX_CHANGES} changes at most.`
        : 'sheet' in asked
          ? this.onSheet(change, asked)
          : 'at' in asked
            ? this.line(change, asked.at, asked.text)
            : NOT_BY_LINE
    if (problem) this.wrong.push({ change, reason: problem })
  }

  private line(change: number, at: number, text: string): string | null {
    this.lines ??= linesOfWorkbook(this.book)
    const line = this.lines[at - 1]
    if (!line) {
      return `There is no line ${at}. The lines are numbered from 1 to ${this.lines.length}.`
    }
    if (line.line !== undefined) {
      this.texts.set(line.line, { change, text })
      return null
    }
    const { sheet, at: cell } = line.cell!
    // what it shows can be rounded: given back as it was, it is no new value
    if (text === line.view.text) {
      this.cells.delete(keyOf(sheet, cell))
      return null
    }
    if (cell.formula !== undefined && !text.startsWith('=')) {
      return `Line ${at} holds the formula =${cell.formula}. Change what it works with, or give a new formula. To put a value in its place, name the cell with \`sheet\`, \`cell\` and \`value\`.`
    }
    return this.cell(change, sheet, cell, text)
  }

  private onSheet(change: number, asked: Extract<Change, { sheet: string }>): string | null {
    const { sheets } = this.book.grid
    const name = String(asked.sheet).trim().toLowerCase()
    const sheet =
      sheets.find((one) => one.name === asked.sheet) ??
      sheets.find((one) => one.name.trim().toLowerCase() === name)
    if (!sheet) {
      const names = sheets.map((one) => `"${one.name}"`).join(', ')
      return `There is no sheet "${asked.sheet}". The sheets are ${names}.`
    }
    if ('rowsAfter' in asked) return this.add(change, sheet, asked)
    if ('removeRows' in asked) return this.remove(change, sheet, asked.removeRows)
    const position = parseCell(String(asked.cell).trim().toUpperCase())
    if (!position || position.row > LAST_ROW || position.column > LAST_COLUMN || !position.row) {
      return `"${asked.cell}" names no cell. Give one cell, such as B2.`
    }
    return this.cell(change, sheet, position, asked.value)
  }

  private cell(
    change: number,
    sheet: GridSheet,
    { row, column }: CellPosition,
    value: SheetValue,
  ): string | null {
    const position = { row, column }
    const merged = coveredBy(sheet, position)
    if (merged) {
      return `This cell is merged with ${cellAddress(merged.from)}, which shows for all of them. Give the value to that one.`
    }
    const owner = ownerOf(this.book, sheet, position)
    if (owner) return OWNED[owner]
    const content = this.content(sheet, position, value)
    if ('problem' in content) return content.problem
    if ('formula' in content && readsCell(content.formula, sheet.name, sheet.name, position)) {
      return `The formula of ${cellAddress(position)} would read that cell itself. Rows are numbered as you read them; a range that ends in the row new ones are put after takes them in by itself.`
    }
    const key = keyOf(sheet, position)
    this.cells.delete(key)
    this.cells.set(key, { change, sheet: sheet.name, ...position, content })
    return null
  }

  private content(
    sheet: GridSheet,
    position: CellPosition,
    value: SheetValue,
    like?: GridCell,
  ): Content | { problem: string } {
    if (value === null || value === undefined || value === '') return { given: '', empty: true }
    if (typeof value !== 'string' && typeof value !== 'number') {
      return { problem: 'A cell takes a text, a number or null.' }
    }
    const given = String(value)
    if (given.startsWith('=')) {
      const formula = given.slice(1).trim()
      const problem = formulaProblem(formula)
      return problem ? { problem } : { given, formula }
    }
    const { grid } = this.book
    if (typeof value === 'string') {
      const was = cellAt(sheet, position)?.text ?? ''
      const problem = textProblem('xlsx', like ? '' : was, value.replace(/\r\n?/g, '\n'))
      if (problem) return { problem }
      if (value.length > MAX_TEXT) return { problem: 'The text is too long for a cell.' }
      if (!/\S/.test(value)) return { given: '', empty: true }
    }
    const stored: Stored = readValue(
      typeof value === 'string' ? value.replace(/\r\n?/g, '\n') : value,
      expectedIn(grid, sheet, position, like),
      grid.from1904,
    )
    return 'problem' in stored ? stored : { given: value, ...stored }
  }

  private add(
    change: number,
    sheet: GridSheet,
    { rowsAfter: after, count, cells = [] }: Extract<Change, { rowsAfter: number }>,
  ): string | null {
    if (!isWhole(after, 0, LAST_ROW - MAX_ROWS_AT_ONCE))
      return '`rowsAfter` is the number of a row.'
    if (!isWhole(count, 1, MAX_ROWS_AT_ONCE)) {
      return `\`count\` is a number of rows from 1 to ${MAX_ROWS_AT_ONCE}.`
    }
    if (!Array.isArray(cells) || cells.length > count) {
      return `\`cells\` has the values of ${cells.length} rows, and \`count\` is ${count}.`
    }
    const within = [...sheet.arrays, ...sheet.pivots]
    if (within.some(({ from, to }) => from.row <= after && after < to.row)) {
      return `Rows ${after} and ${after + 1} belong to a pivot table or to a formula that fills several cells, and nothing goes between them.`
    }
    const table = sheet.tables.find(({ to, hasTotals }) => to.row === after && !hasTotals)
    if (table) {
      return `Row ${after} is the last one of the Excel table "${table.name}", and rows after it would not belong to the table. Put them after row ${after - 1}, and give the cells so that the order is right: row ${after} then follows the new rows and can get other values too.`
    }
    const like = likeRow(sheet, after)
    const news: Map<number, Content>[] = []
    for (const row of cells) {
      const own = new Map<number, Content>()
      for (const [letters, value] of Object.entries(row ?? {})) {
        const at = parseCell(`${letters.trim().toUpperCase()}1`)
        if (!at)
          return `"${letters}" is no column. Name the columns by their letters: {"A": "...", "B": 1200}.`
        const { column } = at
        const look = (like !== null && cellAt(sheet, { row: like, column })) || {
          row: like ?? after,
          column,
          kind: 'empty' as const,
          text: '',
          style: 0,
        }
        const content = this.content(sheet, { row: like ?? after, column }, value, look)
        if ('problem' in content) return `Column ${letters}: ${content.problem}`
        if ('formula' in content && namesCells(content.formula) && !namesItsRow(content.formula)) {
          return `Column ${letters}: in a formula of a new row write {row} for its own number, such as =B{row}*C{row}. Other rows keep the numbers you read.`
        }
        if (!('empty' in content)) own.set(column, content)
      }
      news.push(own)
    }
    this.adds.push({ change, sheet: sheet.name, after, count, cells: news, like })
    return null
  }

  private remove(
    change: number,
    sheet: GridSheet,
    rows: readonly [first: number, last: number],
  ): string | null {
    const [first, last] = [Math.min(...rows), Math.max(...rows)]
    if (!isWhole(first, 1, LAST_ROW) || !isWhole(last, 1, LAST_ROW)) {
      return '`removeRows` is the first and the last row to take out, such as [5, 7].'
    }
    if (first > (usedArea(sheet)?.to.row ?? 0)) return `There is nothing in row ${first}.`
    const touches = (from: number, to: number) => from <= last && to >= first
    if ([...sheet.arrays, ...sheet.pivots].some(({ from, to }) => touches(from.row, to.row))) {
      return 'A pivot table or a formula that fills several cells reaches into these rows, so they have to stay.'
    }
    for (const { name, from, to } of sheet.tables) {
      const isAll = first <= from.row + 1 && last >= to.row
      if (touches(from.row, from.row) || isAll) {
        return `The Excel table "${name}" needs its row of headings and one row below it, so not all of these rows can go. Give the cells other values instead.`
      }
    }
    const object = sheet.objects.find((one) => one.first >= first && one.last <= last)
    if (object) {
      const what = object.what === 'note' ? 'a note' : 'a picture, a chart or a shape'
      return `There is ${what} on row ${object.first}, which would go with the rows. Give the cells other values instead.`
    }
    this.removes.push({ change, sheet: sheet.name, first, last })
    return null
  }

  done(): SheetSteps {
    const { document, grid } = this.book
    const texts = [...this.texts]
    const { steps, wrong } = stepsOf(
      document,
      texts.map(([line, { text }]) => ({ at: line + 1, text })),
    )
    const changeOf = (n: number) => texts[n]![1].change
    for (const { change, reason } of wrong) this.wrong.push({ change: changeOf(change), reason })
    const cells = [...this.cells.values()].filter((step) => {
      const { change, sheet: name, row, column, content } = step
      const removed = this.removes.some(
        ({ sheet, first, last }) => sheet === name && first <= row && row <= last,
      )
      if (removed) this.wrong.push({ change, reason: `Row ${row} is to be removed.` })
      const sheet = grid.sheets.find((one) => one.name === name)!
      return !isHeldBy(content, cellAt(sheet, { row, column }))
    })
    return {
      cells,
      adds: this.adds,
      removes: this.removes,
      texts: steps.map((step) => ({ ...step, change: changeOf(step.change) })),
    }
  }
}

/** `wrong` is in the order of the changes; with one in it nothing is to be done */
export function sheetStepsOf(
  book: OpenWorkbook,
  changes: readonly Change[],
): { steps: SheetSteps; wrong: Wrong[] } {
  const all = new SheetChanges(book)
  changes.forEach((change, n) => all.take(n, change))
  const steps = all.done()
  return { steps, wrong: all.wrong.sort((a, b) => a.change - b.change) }
}
