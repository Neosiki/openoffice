/**
 * From the steps of a workbook to what has to be done to the file: characters and numbers that
 * are changed where they stand, and for the rest one work order for the command. Also what every
 * cell has to hold afterwards.
 */
import type { TypedEdit } from '../files/types'
import { formatOf, type GridCell } from '../files/sheet-grid'
import { dayOf } from '../files/sheet-dates'
import { cellAddress, type CellPosition } from '../files/sheet-refs'
import { inRow } from './sheet-formula'
import { Formulas, layoutOf, type SheetLayout } from './sheet-layout'
import type { CellStep, Content, SheetSteps } from './sheet-steps'
import { holdsSomething, type OpenWorkbook } from './sheet-view'
import type { OpenDocument } from './view'

/** What the command is to do, in this order */
export interface SheetRun {
  /**
   * Formulas that read rows to be taken out and get another content below: the rows do not go
   * while something reads them
   */
  first: SheetWrite[]
  rows: { op: 'insert_rows' | 'delete_rows'; sheet: string; row: number; count: number }[]
  cells: SheetWrite[]
}

export interface SheetWrite {
  sheet: string
  cell: string
  /** One of the two; null empties the cell and keeps its look */
  value?: string | number | null
  formula?: string
  style?: { numberFormat: string }
}

/** The draft after the command */
export interface SheetDone {
  bytes: Uint8Array
  /**
   * Formulas that give an error although the file still has a value for them, as `Sheet!A1`: in
   * the new file, and in the draft
   */
  broken: string[]
  brokenBefore: string[]
  /** False when the engine cannot read this workbook, so that no formula of it is worked out */
  worksOut: boolean
}

/** `problem`: what the command does not take, for the AI. Rejects once it was stopped */
export type RunSheet = (
  draft: Uint8Array,
  run: SheetRun,
  signal?: AbortSignal,
) => Promise<SheetDone | { problem: string }>

/** A cell as it has to be in the new file */
export interface Wanted {
  /** The cell of before it is, if it was there */
  was?: GridCell
  /** What it was given; nothing for a cell that only moved */
  content?: Content
  formula?: string
  style?: number
}

const LOST = /#REF!/gi
const losesCells = (was: string, now: string): boolean =>
  (now.match(LOST)?.length ?? 0) > (was.match(LOST)?.length ?? 0)

/** A new row has no number among those of before */
const inNewRow = (sheet: string) => ({ sheet, row: 0 })

export interface SheetPlan {
  edits: TextCell[]
  typed: TypedEdit[]
  run: SheetRun | null
  layouts: SheetLayout[]
  /** By sheet, then by address: only the cells that hold something or were changed */
  wanted: Map<string, Map<string, Wanted>>
  /** Formulas that took new rows in, by the place of before */
  grew: { sheet: string; at: GridCell; row: number }[]
  /** Formulas that would read cells of rows that are taken out */
  lost: { sheet: string; cell: string; formula: string; change?: number }[]
}

/** A text that changes where it stands */
export interface TextCell {
  unitId: string
  was: string
  now: string
}

const isPlainText = ({ kind, formula }: GridCell) => kind === 'text' && formula === undefined

/** The change of a number that only needs other figures; null when the cell needs more */
function typedEdit(
  unitId: string,
  cell: GridCell,
  number: number,
  from1904: boolean,
): TypedEdit | null {
  if (!cell.date) return Number.isFinite(cell.number) ? { unitId, number } : null
  // a date with a time, or one written out, keeps the part that is not given: left to the command
  if (cell.date.kind !== 'date' || !Number.isInteger(number)) return null
  const day = new Date(
    Date.UTC(from1904 ? 1904 : 1899, from1904 ? 0 : 11, from1904 ? 1 : 30) + number * 86_400_000,
  )
  const date = day.toISOString().slice(0, 10)
  try {
    return dayOf(date, from1904) === number ? { unitId, date } : null
  } catch {
    return null
  }
}

function writeOf(
  sheet: string,
  position: CellPosition,
  content: Content,
  formula?: string,
): SheetWrite {
  const at = { sheet, cell: cellAddress(position) }
  if (formula !== undefined) return { ...at, formula: `=${formula}` }
  if ('text' in content) return { ...at, value: content.text }
  if (!('number' in content)) return { ...at, value: null }
  const { number, code } = content
  return { ...at, value: number, ...(code !== undefined && { style: { numberFormat: code } }) }
}

/**
 * `document`: the workbook with its other texts changed already, for the names its cells have
 * there. `byCommand`: the cells do not take new characters where they stand.
 */
export function planSheets(
  { grid }: OpenWorkbook,
  document: OpenDocument,
  { cells, adds, removes }: SheetSteps,
  byCommand = false,
): SheetPlan {
  const layouts = grid.sheets.map((sheet) => {
    const own = <T extends { sheet: string }>(steps: readonly T[]) =>
      steps.filter((step) => step.sheet === sheet.name)
    return layoutOf(sheet, own(adds), own(removes))
  })
  const formulas = new Formulas(grid, layouts)
  const steps = new Map(cells.map((step) => [`${step.sheet}\n${cellAddress(step)}`, step]))
  const units = new Map<string, string>()
  for (const { unit, where } of document.lines) {
    if (unit?.editable && where.area === 'cell') units.set(`${where.sheet}\n${where.cell}`, unit.id)
  }
  const plan: SheetPlan = {
    edits: [],
    typed: [],
    run: null,
    layouts,
    wanted: new Map(),
    grew: [],
    lost: [],
  }
  const run: SheetRun = {
    first: [],
    rows: layouts.flatMap(({ moves }) =>
      moves.map(({ sheet, kind, after, count }) => ({
        op: `${kind}_rows` as const,
        sheet,
        row: after + 1,
        count,
      })),
    ),
    cells: [],
  }

  /** In place when the cell keeps its kind; true when it was done */
  const inPlace = ({ content }: CellStep, key: string, cell: GridCell | undefined): boolean => {
    const unitId = units.get(key)
    if (!cell || unitId === undefined) return false
    if ('text' in content && isPlainText(cell) && !byCommand) {
      plan.edits.push({ unitId, was: cell.text, now: content.text })
      return true
    }
    if (!('number' in content) || content.code !== undefined || cell.kind !== 'number') return false
    const edit = typedEdit(unitId, cell, content.number, grid.from1904)
    if (edit) plan.typed.push(edit)
    return edit !== null
  }

  for (const { sheet, rowNow, newRows } of layouts) {
    const { name } = sheet
    const wanted = new Map<string, Wanted>()
    plan.wanted.set(name, wanted)
    const give = (
      row: number,
      column: number,
      was: GridCell | undefined,
      step: CellStep | undefined,
    ) => {
      const now = rowNow(row)
      if (now === null) return
      const own = { sheet: name, row }
      const position = { row: now, column }
      const content = step?.content
      const given = content && 'formula' in content ? content.formula : undefined
      const known = given ?? (content ? undefined : was?.formula)
      const next = known === undefined ? undefined : formulas.after(known, own)
      const address = cellAddress({ row, column })
      if (next && losesCells(known!, next.formula)) {
        const change = step && { change: step.change }
        plan.lost.push({ sheet: name, cell: address, formula: known!, ...change })
      }
      if (step && was?.formula !== undefined) {
        const old = formulas.after(was.formula, own).formula
        if (losesCells(was.formula, old))
          run.first.push({ sheet: name, cell: address, value: null })
      }
      wanted.set(cellAddress(position), {
        ...(was && { was, ...(!(content && 'code' in content) && { style: was.style }) }),
        ...(content && { content }),
        ...(next && { formula: next.formula }),
      })
      if (step && !inPlace(step, `${name}\n${address}`, was)) {
        run.cells.push(writeOf(name, position, step.content, next?.formula))
      } else if (!step && next?.grew) {
        run.cells.push({ sheet: name, cell: cellAddress(position), formula: `=${next.formula}` })
        plan.grew.push({ sheet: name, at: was!, row: now })
      }
    }
    for (const [row, own] of sheet.rows) {
      for (const cell of own.values()) {
        if (!holdsSomething(cell) && cell.style === 0) continue
        const key = `${name}\n${cellAddress(cell)}`
        give(row, cell.column, cell, steps.get(key))
        steps.delete(key)
      }
    }
    for (const step of cells) {
      const key = `${name}\n${cellAddress(step)}`
      if (step.sheet === name && steps.delete(key)) give(step.row, step.column, undefined, step)
    }
    for (const { step, row, cells: own } of newRows) {
      const like = step.like === null ? undefined : sheet.rows.get(step.like)
      for (const { column, style } of like?.values() ?? []) {
        if (style > 0 && !own.has(column)) wanted.set(cellAddress({ row, column }), { style })
      }
      for (const [column, content] of own) {
        const style = like?.get(column)?.style ?? 0
        // the formulas of new rows name the others as they were read; a running total has no edge here
        const formula =
          'formula' in content
            ? inRow(formulas.after(content.formula, inNewRow(name)).formula, row)
            : undefined
        const hasCode = 'code' in content && formatOf(grid, style).kind === 'any'
        const plain: Content =
          'number' in content && !hasCode
            ? { given: content.given, number: content.number }
            : content
        wanted.set(cellAddress({ row, column }), {
          content: plain,
          ...(!hasCode && { style }),
          ...(formula !== undefined && { formula }),
        })
        run.cells.push(writeOf(name, { row, column }, plain, formula))
      }
    }
  }
  if (run.rows.length > 0 || run.cells.length > 0) plan.run = run
  return plan
}
