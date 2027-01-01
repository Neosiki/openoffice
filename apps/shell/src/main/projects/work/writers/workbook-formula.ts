import { columnLabel } from '@genoffice/xlsx-gateway/domain/cell-address'
import { closingQuote, NAMES_A_FILE, outsideOf } from '../../bundle/revise/formula-outside'
import type { WorkbookSheet } from './workbook-sheet'

/**
 * Formulas of a new workbook. The model names columns instead of counting addresses:
 * `[Title]` is the cell of that column in the same row, `[Sheet!Title]` every cell of that
 * column under the header of that sheet, without its total row. Nothing a formula does may
 * reach outside the workbook.
 */

/** Stands for the cell of a column in the same row while the functions are looked at */
const ONE_CELL = '\u0001'
/** Over one cell these change nothing, so the whole column was meant */
const OVER_ONE_CELL = new RegExp(
  `\\b(SUM|AVERAGE|MAX|MIN|COUNT|COUNTA)\\s*\\(\\s*${ONE_CELL}\\s*\\)`,
  'i',
)

/** First row of a sheet under its header */
const FIRST = 2

/** Column titles and sheets a formula of `sheet` can name, the longest first */
function namesFor(sheets: readonly WorkbookSheet[], sheet: WorkbookSheet) {
  const names: {
    text: string
    ref: (row: number) => string
    reads: (row: number) => string
    column?: number
  }[] = []
  for (const [c, column] of sheet.columns.entries())
    names.push({
      text: `[${column.title}]`,
      ref: (row) => `${columnLabel(c)}${row}`,
      reads: (row) => `${sheet.name}!${columnLabel(c)}${row}`,
      column: c,
    })
  for (const other of sheets) {
    const name = `'${other.name.replaceAll("'", "''")}'!`
    const last = FIRST + Math.max(other.rows.length, 1) - 1
    for (const [c, column] of other.columns.entries()) {
      const label = columnLabel(c)
      names.push({
        text: `[${other.name}!${column.title}]`,
        ref: () => `${other === sheet ? '' : name}$${label}$${FIRST}:$${label}$${last}`,
        reads: () => `${other.name}!${label}`,
      })
    }
  }
  return names.sort((a, b) => b.text.length - a.text.length)
}

export interface ResolvedFormula {
  /** In A1 addresses */
  formula: string
  /** Columns of the same row it takes its values from, 0-based */
  sameRow: number[]
  /** What it names: `Sheet!C4` for a cell, `Sheet!C` for a column */
  reads: string[]
}

/** `row` is the row on the sheet, 1-based */
export type ResolveFormula = (formula: string, row: number) => ResolvedFormula | { problem: string }

export function formulaResolver(
  sheets: readonly WorkbookSheet[],
  sheet: WorkbookSheet,
): ResolveFormula {
  const names = namesFor(sheets, sheet)
  return (source, row) => {
    const sameRow: number[] = []
    const reads: string[] = []
    let formula = ''
    /** The formula without its texts and references, to look for function names */
    let bare = ''
    for (let i = 0; i < source.length;) {
      const char = source[i]!
      if (char === '"' || char === "'") {
        const end = closingQuote(source, i)
        if (end < 0) return { problem: `a ${char} is never closed` }
        const quoted = source.slice(i, end + 1)
        if (char === "'" && (NAMES_A_FILE.test(quoted) || quoted.includes('|')))
          return { problem: `${quoted} is outside this workbook; formulas use its own sheets only` }
        formula += quoted
        bare += ' '
        i = end + 1
      } else if (char === '[') {
        const hit = names.find((name) => source.startsWith(name.text, i))
        if (!hit) {
          const shown = /^\[[^\]]*\]?/.exec(source.slice(i))![0]
          return {
            problem: `${shown} names no column. Use [Title] for this row or [Sheet!Title] for a whole column, spelled as in "columns"`,
          }
        }
        if (hit.column !== undefined) sameRow.push(hit.column)
        formula += hit.ref(row)
        reads.push(hit.reads(row))
        bare += hit.column === undefined ? ' ' : ONE_CELL
        i += hit.text.length
      } else {
        formula += char
        bare += char
        i++
      }
    }
    const problem = outsideOf(bare)
    if (problem) return { problem }
    const overOne = OVER_ONE_CELL.exec(bare)?.[1]
    if (overOne)
      return {
        problem: `${overOne}([Title]) is over one cell only, that of the same row. For the whole column write [${sheet.name}!Title]`,
      }
    return { formula, sameRow, reads }
  }
}
