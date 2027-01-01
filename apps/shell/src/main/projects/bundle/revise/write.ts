/**
 * Makes the new bytes of a document and reads them again: exactly the lines that were to
 * change may read differently, whichever format wrote them.
 */
import { editDocument, readDocument } from '../files'
import { LINE_FORMATS } from '../files/lines'
import type { LineEdit, TableSpot } from '../files/lines/types'
import type { PlaceWhere, TextEdit } from '../files/types'
import { pointsFurther } from './outside'
import type { Step } from './steps'
import { LINK_ADDED } from './types'
import { asInFile, isMarkdown, linesOf, rowKey, rowsOf, type Line, type OpenDocument } from './view'
import { changedWords, type ChangedWords } from './words'

/** The new bytes are not what was asked for. Never written, whatever the reason */
export class NotProven extends Error {}

/** The new text of a line that stays, and which of its words a person is shown */
export interface NewText {
  text: string
  words: ChangedWords[]
}

export interface Written {
  bytes: Uint8Array
  /** The document as it reads now */
  lines: Line[]
  /** The lines a step wrote, as indexes of `lines`; none for what was removed or emptied */
  of: Map<Step, number[]>
  texts: Map<Step, NewText>
}

export type Steps = readonly Step[]

function lineEdit(line: Line, step: Step): LineEdit | null {
  const id = line.unit?.id ?? line.blank!.id
  switch (step.kind) {
    case 'text':
      return null
    case 'fill':
      return { kind: 'fill', blank: id, text: step.text }
    case 'remove':
      return { kind: 'remove', unit: id }
    case 'add':
      return { kind: 'add', after: id, texts: step.texts }
    case 'add-row':
      return { kind: 'add-row', like: id, cells: step.cells }
    case 'remove-row':
      return { kind: 'remove-row', of: id }
  }
}

/** A step a format refuses comes back with its reason as `LineRefused`; `edit` counts these */
export const lineSteps = (steps: Steps): Step[] => steps.filter(({ kind }) => kind !== 'text')

/** `whole`: the steps whose words are written with the ones beside them */
export function writeSteps(
  document: OpenDocument,
  steps: Steps,
  whole: ReadonlySet<Step>,
): Written {
  const { ext, bytes, lines } = document
  const texts = new Map<Step, NewText>()
  const edits: TextEdit[] = []
  for (const step of steps) {
    if (step.kind !== 'text') continue
    const { text: was, unit } = lines[step.line]!
    const text = asInFile(step.text, was)
    texts.set(step, { text, words: changedWords(was, text, true) })
    for (const { start, end, from, to } of changedWords(was, text, whole.has(step))) {
      edits.push({ unitId: unit!.id, start, end, text: text.slice(from, to) })
    }
  }
  const lineEdits = lineSteps(steps).map((step) => lineEdit(lines[step.line]!, step)!)
  const written =
    lineEdits.length > 0
      ? LINE_FORMATS.get(ext)!.edit(bytes, edits, lineEdits)
      : editDocument(ext, bytes, edits, [])
  const read = readDocument(ext, written)
  if ('refused' in read) throw new NotProven('the new file cannot be read')
  if (read.tracked) throw new NotProven('the new file has tracked changes')
  if (pointsFurther(ext, bytes, written)) throw new NotProven(LINK_ADDED)
  const now = linesOf(ext, written, read)
  return { bytes: written, lines: now, texts, of: new Proof(document, now, texts).of(steps) }
}

const solid = (text: string): string => text.replace(/\s+/g, '')

/** What makes a line of Markdown a heading, a quote or an item of a list */
export const LINE_MARKS = /^(?:\s|>|#{1,6}(?=\s)|[-*+](?=\s)|\d{1,9}[.)](?=\s)|\[[ xX]\](?=\s))+/

const isSamePlace = (a: PlaceWhere, b: PlaceWhere): boolean =>
  a.area === b.area && a.slide === b.slide && a.sheet === b.sheet && a.cell === b.cell

/** New lines that have to come right after a line */
interface Added {
  step: Extract<Step, { kind: 'add' | 'add-row' }>
  after: Line
  /** What is still to come, without blanks: whole paragraphs, or the cells of a row in one */
  left: string[]
  found: number[]
}

type AddedRow = Extract<Step, { kind: 'add-row' }>

const sum = (moves: readonly { by: number }[]): number =>
  moves.reduce((total, { by }) => total + by, 0)

class Proof {
  private readonly added: Added[] = []
  /** By table: after which rows there are more or fewer */
  private readonly moved = new Map<number, { row: number; by: 1 | -1 }[]>()
  private readonly out = new Map<Step, number[]>()
  /** The lines with text; empty cells are the business of the format */
  private readonly now: number[]
  private next = 0

  constructor(
    private readonly before: OpenDocument,
    private readonly after: readonly Line[],
    private readonly texts: ReadonlyMap<Step, NewText>,
  ) {
    this.now = after.flatMap(({ text }, n) => (text === '' ? [] : [n]))
  }

  of(steps: Steps): Map<Step, number[]> {
    const own = new Map<number, Step>()
    const gone = new Set<number>()
    const following = new Map<number, Added[]>()
    const blankRows: AddedRow[] = []
    for (const step of steps) {
      const { table } = this.before.lines[step.line]!
      const row = table ? rowKey(table) : ''
      if (step.kind === 'text' || step.kind === 'fill') own.set(step.line, step)
      if (step.kind === 'remove') gone.add(step.line)
      if (step.kind === 'remove-row') {
        this.move(table!, -1)
        for (const line of this.before.rows.get(row)!) gone.add(line)
        for (const line of this.before.names.get(row) ?? []) gone.add(line)
      }
      if (step.kind !== 'add' && step.kind !== 'add-row') {
        this.out.set(step, [])
        continue
      }
      const isRow = step.kind === 'add-row'
      if (isRow) this.move(table!, 1)
      if (isRow && !isMarkdown(this.before.ext) && !step.cells.some((cell) => /\S/.test(cell))) {
        blankRows.push(step)
        continue
      }
      const at = isRow ? this.before.rows.get(row)!.at(-1)! : step.line
      const left = isRow ? [cellsOf(step.cells.join(''))] : step.texts.map(solid)
      const added = { step, after: this.before.lines[at]!, left, found: [] }
      const others = following.get(at) ?? []
      // a paragraph in the last cell of a row comes before the row that follows it
      if (isRow) following.set(at, [...others, added])
      else {
        const rows = others.filter(({ step: other }) => other.kind === 'add-row')
        following.set(at, [...others.slice(0, others.length - rows.length), added, ...rows])
      }
    }
    this.before.lines.forEach((line, n) => {
      if (!gone.has(n)) this.keep(line, own.get(n))
      this.added.push(...(following.get(n) ?? []))
    })
    this.takeAdded()
    if (this.added.length > 0) throw new NotProven('an added line is not there')
    if (this.next < this.now.length) throw new NotProven('there is a line nobody asked for')
    if (blankRows.length > 0) this.findBlankRows(blankRows, steps)
    return this.out
  }

  /** Rows without a text are known by their place, and by how many rows the table has */
  private findBlankRows(blankRows: readonly AddedRow[], steps: Steps): void {
    const now = rowsOf(this.after)
    const tableOf = ({ line }: Step) => this.before.lines[line]!.table!
    for (const step of blankRows) {
      const { n, row } = tableOf(step)
      const beside = steps.filter(
        (one): one is AddedRow =>
          one.kind === 'add-row' && rowKey(tableOf(one)) === rowKey({ n, row, column: 1 }),
      )
      const moved = this.moved.get(n)!
      const above = moved.filter((one) => one.row < row || (one.row === row && one.by < 0))
      const at = row + sum(above) + beside.indexOf(step) + 1
      const cells = now.get(rowKey({ n, row: at, column: 1 })) ?? []
      const count = (rows: ReadonlyMap<string, unknown>) =>
        [...rows.keys()].filter((key) => key.startsWith(`${n} `)).length
      const isThere = cells.length > 0 && cells.every((cell) => this.after[cell]!.text === '')
      if (!isThere || count(now) !== count(this.before.rows) + sum(moved)) {
        throw new NotProven('an added row is not there')
      }
      this.out.set(step, cells)
    }
  }

  private move({ n, row }: TableSpot, by: 1 | -1): void {
    const own = this.moved.get(n)
    if (own) own.push({ row, by })
    else this.moved.set(n, [{ row, by }])
  }

  /** The next line has to be this one, with its new text if it gets one */
  private keep(line: Line, step: Step | undefined): void {
    const wanted = step?.kind === 'fill' ? step.text : step && this.texts.get(step)?.text
    const text = wanted ?? line.text
    if (!/\S/.test(text)) return
    this.takeAdded()
    const [added] = this.added
    // the texts of a note or a box in the paragraph may stand between it and the new one
    if (added && (added.found.length > 0 || !standsApart(line, added.after))) {
      throw new NotProven('an added line is not where it belongs')
    }
    const at = this.now[this.next++]
    const now = at === undefined ? undefined : this.after[at]
    if (!now) throw new NotProven('a line is gone')
    const reads = step ? solid(now.text) === solid(text) : now.text === text
    const isSame =
      isSamePlace(line.where, now.where) &&
      line.view.fixed === now.view.fixed &&
      this.isInRow(line, now)
    if (!reads || !isSame) throw new NotProven(`line ${line.view.at} does not read as wanted`)
    if (step) this.out.set(step, [at!])
  }

  private isInRow({ names, table = names }: Line, other: Line): boolean {
    const now = other.table ?? other.names
    if (!table || !now) return !table && !now
    let row = table.row
    for (const { row: above, by } of this.moved.get(table.n) ?? []) if (above < table.row) row += by
    return now.n === table.n && now.column === table.column && now.row === row
  }

  /** Goes on over the lines that are the added ones to come next */
  private takeAdded(): void {
    for (;;) {
      const [added] = this.added
      const at = this.now[this.next]
      const line = at === undefined ? undefined : this.after[at]
      if (!added || !line || !this.isNext(added, line)) return
      added.found.push(at!)
      this.next++
      if (added.left.length > 0) continue
      this.out.set(added.step, added.found)
      this.added.shift()
    }
  }

  private isNext({ step, after, left }: Added, { text, where, view }: Line): boolean {
    if (!isSamePlace(after.where, where) || view.fixed) return false
    if (step.kind === 'add') {
      const wanted = left[0]!
      const reads =
        solid(text) === wanted ||
        (isMarkdown(this.before.ext) &&
          withoutMarks(text) === withoutMarks(step.texts.at(-left.length)!))
      if (reads) left.shift()
      return reads
    }
    const cell = cellsOf(text)
    if (!left[0]!.startsWith(cell)) return false
    left[0] = left[0]!.slice(cell.length)
    if (left[0] === '') left.shift()
    return true
  }
}

const withoutMarks = (text: string): string => solid(text.replace(LINE_MARKS, ''))
/** A row of a Markdown table is one line, with bars between its cells */
const cellsOf = (text: string): string => solid(text).replace(/\\?\|/g, '')

const standsApart = (line: Line, from: Line): boolean =>
  line.view.fixed !== undefined ||
  line.where.area !== from.where.area ||
  line.table?.n !== from.table?.n
