/**
 * Where the changes made for one version of a document go in the file as it is by now. A
 * change goes only to a line that reads as it did; whatever the person changed stays theirs,
 * and the change is told as left.
 */
import { matchLines, type LineMatch } from './match'
import type { Step } from './steps'
import type { Change, LeftChange } from './types'
import { comparable, rowKey, type OpenDocument } from './view'

export interface Placed {
  /** Their lines are those of the file as it is by now */
  steps: Step[]
  left: LeftChange[]
}

/** The cells of a table row in one line */
export const rowText = (cells: readonly string[]): string =>
  cells.filter((cell) => /\S/.test(cell)).join(' | ')

function wantedBy(step: Step): string {
  switch (step.kind) {
    case 'text':
    case 'fill':
      return step.text
    case 'add':
      return step.texts.join('\n')
    case 'add-row':
      return rowText(step.cells)
    case 'remove':
    case 'remove-row':
      return ''
  }
}

const textOfRow = ({ lines, rows }: OpenDocument, key: string): string =>
  rowText((rows.get(key) ?? []).map((n) => lines[n]!.view.text))

/** A step nobody makes, with what stands in its place: line `line` of the document */
export function leftOf(document: OpenDocument, step: Step, line: number): LeftChange {
  const { view, table, where } = document.lines[line]!
  const isNew = step.kind === 'add' || step.kind === 'add-row'
  const found = step.kind === 'remove-row' && table ? textOfRow(document, rowKey(table)) : view.text
  return { where, now: isNew ? '' : found, wanted: wantedBy(step) }
}

/** The same step for the line it was left at, whatever that reads now */
function takeOf(step: Step, { view }: OpenDocument['lines'][number]): Change | undefined {
  const { at } = view
  if (view.fixed) return undefined
  switch (step.kind) {
    case 'text':
    case 'fill':
      return { at, text: step.text }
    case 'remove':
      return { remove: at }
    case 'remove-row':
      return { removeRow: at }
    default:
      return undefined
  }
}

class Placing {
  constructor(
    private readonly was: OpenDocument,
    private readonly now: OpenDocument,
    private readonly match: LineMatch,
  ) {}

  /** The row of `now` that all partners of a row's cells are in, if there is one */
  private rowNow(line: number): { cell: number; key: string } | null {
    const own = this.was.rows.get(rowKey(this.was.lines[line]!.table!))!
    const cells = own.map((at) => this.match.partner(at)).filter((partner) => partner >= 0)
    const [cell = -1] = cells
    const table = this.now.lines[cell]?.table
    if (!table) return null
    const key = rowKey(table)
    const agree = cells.every((other) => {
      const { table: of } = this.now.lines[other]!
      return of && rowKey(of) === key
    })
    return agree ? { cell, key } : null
  }

  /** Whether a row holds what it held and nothing else, its empty cells and their names too */
  private isUntouched(line: number, key: string): boolean {
    const was = rowKey(this.was.lines[line]!.table!)
    const isSame = (own: readonly number[] = [], there: readonly number[] = []) =>
      own.length === there.length && own.every((at) => there.includes(this.match.partner(at)))
    return (
      isSame(this.was.rows.get(was), this.now.rows.get(key)) &&
      isSame(this.was.names.get(was), this.now.names.get(key))
    )
  }

  /** The line of `now` a step is for, and whether it can be made there */
  private target(step: Step): { line: number; fits: boolean } {
    const { line } = step
    const partner = this.match.partner(line)
    switch (step.kind) {
      case 'text':
      case 'fill':
      case 'remove':
        return { line: partner >= 0 ? partner : this.match.successor(line), fits: partner >= 0 }
      case 'add': {
        if (partner >= 0) return { line: partner, fits: true }
        // a paragraph the person rewrote is still the one to come after
        const after = this.match.successor(line)
        const other = this.now.lines[after]
        const fits = other?.unit !== undefined && !other.view.fixed && this.isRewritten(line, after)
        return { line: after, fits }
      }
      case 'add-row': {
        const row = this.rowNow(line)
        return { line: row?.cell ?? -1, fits: row !== null }
      }
      case 'remove-row': {
        const row = this.rowNow(line)
        return { line: row?.cell ?? -1, fits: row !== null && this.isUntouched(line, row.key) }
      }
    }
  }

  /** Whether a line is this one with another text: it stands beside a neighbour of it */
  private isRewritten(line: number, other: number): boolean {
    const isNeighbour = (step: 1 | -1) => this.match.partner(line + step) === other + step
    const isEqual = this.was.lines[line]!.view.text === this.now.lines[other]!.view.text
    return !isEqual && (isNeighbour(1) || isNeighbour(-1))
  }

  /** Whether the person did the same meanwhile */
  private isDone(step: Step, line: number): boolean {
    switch (step.kind) {
      case 'text':
      case 'fill':
        return line >= 0 && this.now.lines[line]!.view.text === step.text
      case 'remove':
        return line < 0 && this.match.isGone(step.line)
      case 'remove-row': {
        const own = this.was.rows.get(rowKey(this.was.lines[step.line]!.table!))!
        return line < 0 && own.every((at) => this.match.isGone(at))
      }
      default:
        return false
    }
  }

  /** With no line that took its place the text of before is told, if it still stands somewhere */
  private left(step: Step, line: number): LeftChange {
    if (line >= 0) {
      const found = leftOf(this.now, step, line)
      const take = found.now === '' ? undefined : takeOf(step, this.now.lines[line]!)
      return { ...found, ...(take && { take }) }
    }
    const left = leftOf(this.was, step, step.line)
    return this.match.isGone(step.line) ? { ...left, now: '' } : left
  }

  place(steps: readonly Step[]): Placed {
    const out: Placed = { steps: [], left: [] }
    for (const step of steps) {
      const { line, fits } = this.target(step)
      if (fits) out.steps.push({ ...step, line })
      else if (!this.isDone(step, line)) out.left.push(this.left(step, line))
    }
    return out
  }
}

export function placeSteps(was: OpenDocument, now: OpenDocument, steps: readonly Step[]): Placed {
  return new Placing(was, now, matchLines(...comparable(was, now))).place(steps)
}
