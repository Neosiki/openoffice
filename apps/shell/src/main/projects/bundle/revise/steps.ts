/**
 * What an AI asks to change in a document, checked against the lines it read: which line gets
 * which text, what is added, what goes. Whatever cannot be is told by the number of the change.
 */
import { LINE_FORMATS } from '../files/lines'
import type { LineRefusal } from '../files/lines/types'
import type { ManualReason } from '../files/types'
import type { Change } from './types'
import { isMarkdown, placeholdersIn, rowKey, type Line, type OpenDocument } from './view'

/** One thing to do. `line`: an index into the lines of a document; `change`: who asked for it */
export type Step = { change: number; line: number } & (
  | { kind: 'text'; text: string }
  /** An empty table cell gets a text */
  | { kind: 'fill'; text: string }
  | { kind: 'remove' }
  | { kind: 'add'; texts: readonly string[] }
  | { kind: 'add-row'; cells: readonly string[] }
  | { kind: 'remove-row' }
)

export interface Wrong {
  change: number
  reason: string
}

export const MAX_CHANGES = 2000

/** Said to the AI, which then asks for something else */
export const REFUSALS: Readonly<Record<LineRefusal, string>> = {
  'last-paragraph':
    'It is the only paragraph of its cell, box or note, which cannot be without one. Give it an empty text with `at` instead.',
  'last-row': 'It is the last row of its table, and a table cannot be without rows.',
  'merged-cells':
    'A merged cell that begins in this row reaches over the rows below it, so this row has to stay. Remove another one of them, or change its texts with `at`.',
  'holds-objects':
    'It holds a picture, a table, a note, a field or the settings of a section, which would go with it. Change only its text.',
  'not-a-table': 'This line is not in a table.',
  'too-many-cells':
    'There are more cells than the new row has. A merged cell that reaches further down grows over the new row and takes no text for it.',
  fixed: 'The app shows this line but does not change it.',
  unsupported:
    'In this kind of document lines and rows are neither added nor removed. Change the text of a line with `at`.',
}

export const CANNOT_WRITE =
  'The app cannot write this text here. Keep to plain words: no new links, addresses, tags or code, and no blank at its edges.'

/** What a line the app does not change is, for the AI that reads it */
export const FIXED: Readonly<Partial<Record<ManualReason, string>>> = {
  formula: 'a formula',
  'sheet-name': 'the name of a sheet',
  'auto-date': 'a date the program fills in by itself',
  field: 'a field the program fills in by itself',
  'chart-data': 'part of a chart',
  code: 'code',
  encoding: 'in a file that is not UTF-8',
}

const fixedReason = ({ view: { fixed }, where }: Line): string =>
  where.area === 'comment'
    ? 'This line is a memo, and memos are not changed.'
    : `The app does not change this line: it is ${FIXED[fixed!] ?? 'of a kind it only shows'}.`

const IS_CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/ // eslint-disable-line no-control-regex
const HALF_CHARACTER = /\p{Cs}/u
const HAS_TEXT = /\S/

const count = (text: string, char: string): number => text.split(char).length - 1

/** Why a text cannot take the place of `was` as one paragraph */
export function textProblem(ext: string, was: string, text: string): string | null {
  if (IS_CONTROL.test(text) || HALF_CHARACTER.test(text))
    return 'The text holds a control character.'
  if (count(text, '\n') > count(was, '\n')) {
    return 'A line is one paragraph and takes no new line break. Put more paragraphs in with `after` and `add`.'
  }
  if (!isMarkdown(ext) && count(text, '\t') > count(was, '\t')) {
    return 'A tab cannot be added. Use blanks.'
  }
  if (placeholdersIn(text) !== placeholdersIn(was)) {
    return was.includes('\ufffc')
      ? 'Each \ufffc stands for an address, a tag or a piece of code. Keep all of them, in their order, or remove the whole line.'
      : 'The text holds \ufffc, which stands for an address, a tag or a piece of code and cannot be added.'
  }
  return null
}

const oneBreak = (text: string): string => text.replace(/\r\n?/g, '\n')

class Steps {
  readonly wrong: Wrong[] = []
  private readonly texts = new Map<number, { change: number; text: string }>()
  private readonly removed = new Map<number, number>()
  private readonly removedRows = new Map<string, { change: number; line: number }>()
  private added: Extract<Step, { kind: 'add' }>[] = []
  private readonly addedRows: Extract<Step, { kind: 'add-row' }>[] = []

  constructor(private readonly document: OpenDocument) {}

  take(change: number, asked: Change): void {
    const refuse = (reason: string) => void this.wrong.push({ change, reason })
    if (change >= MAX_CHANGES) return refuse(`A document takes ${MAX_CHANGES} changes at most.`)
    if ('sheet' in asked) {
      return refuse('Sheets, rows and cells can only be named in a workbook. Use line numbers.')
    }
    if (!('at' in asked) && !LINE_FORMATS.has(this.document.ext)) {
      return refuse(REFUSALS.unsupported)
    }
    const at =
      'at' in asked
        ? asked.at
        : 'after' in asked
          ? asked.after
          : 'remove' in asked
            ? asked.remove
            : 'rowAfter' in asked
              ? asked.rowAfter
              : asked.removeRow
    const index = at - 1
    const line = this.document.lines[index]
    if (!line) {
      const { length } = this.document.lines
      return refuse(`There is no line ${at}. The lines are numbered from 1 to ${length}.`)
    }
    if ('at' in asked) return this.text(change, index, line, oneBreak(asked.text), refuse)
    if ('after' in asked) return this.add(change, index, line, asked.add.map(oneBreak), refuse)
    if ('remove' in asked) return this.remove(change, index, line, refuse)
    if (!line.table) return refuse(REFUSALS['not-a-table'])
    if ('removeRow' in asked) return this.removeRow(change, index, rowKey(line.table))
    const cells = asked.cells.map((cell) => (HAS_TEXT.test(cell) ? oneBreak(cell) : ''))
    const problem = cells.map((cell) => textProblem(this.document.ext, '', cell)).find(Boolean)
    if (problem) return refuse(problem)
    this.addedRows.push({ kind: 'add-row', change, line: index, cells })
  }

  private text(
    change: number,
    index: number,
    line: Line,
    text: string,
    refuse: (reason: string) => void,
  ): void {
    if (line.view.fixed) return refuse(fixedReason(line))
    if (line.unit?.typed) {
      return refuse(
        'This cell holds a number, a date or a time. Give it with `sheet`, `cell` and `value`.',
      )
    }
    const problem = textProblem(this.document.ext, line.view.text, text)
    if (problem) return refuse(problem)
    this.removed.delete(index)
    if (line.table) this.removedRows.delete(rowKey(line.table))
    this.texts.set(index, { change, text: HAS_TEXT.test(text) ? text : '' })
  }

  private add(
    change: number,
    index: number,
    line: Line,
    texts: readonly string[],
    refuse: (reason: string) => void,
  ): void {
    if (line.blank) {
      return refuse('This table cell is empty. Give it its text with `at`.')
    }
    if (line.view.fixed) return refuse(fixedReason(line))
    if (texts.length === 0 || !texts.every((text) => HAS_TEXT.test(text))) {
      return refuse('Each new paragraph needs a text.')
    }
    const problem = texts.map((text) => textProblem(this.document.ext, '', text)).find(Boolean)
    if (problem) return refuse(problem)
    this.added.push({ kind: 'add', change, line: index, texts })
  }

  private remove(
    change: number,
    index: number,
    line: Line,
    refuse: (reason: string) => void,
  ): void {
    if (line.blank) return refuse('This table cell is empty already.')
    if (line.view.fixed) return refuse(fixedReason(line))
    this.texts.delete(index)
    this.removed.set(index, change)
  }

  /** Whatever was asked of its cells before goes with the row */
  private removeRow(change: number, index: number, key: string): void {
    const own = new Set(this.document.rows.get(key))
    for (const line of own) {
      this.texts.delete(line)
      this.removed.delete(line)
    }
    this.added = this.added.filter(({ line }) => !own.has(line))
    this.removedRows.set(key, { change, line: index })
  }

  /**
   * A paragraph that goes while others come after it is rewritten as the first of them: so a
   * cell never is without a paragraph, and the person sees what took the place of what.
   */
  private replaceRemoved(): void {
    this.added = this.added.flatMap((step) => {
      const { line, change, texts } = step
      const was = this.document.lines[line]!.text
      if (!this.removed.has(line) || /[\t\n\ufffc]/.test(was)) return [step]
      this.removed.delete(line)
      const [first = '', ...others] = texts
      this.texts.set(line, { change, text: first })
      return others.length > 0 ? [{ ...step, texts: others }] : []
    })
  }

  done(): Step[] {
    for (const { change, line } of this.added) {
      const { table } = this.document.lines[line]!
      if (table && this.removedRows.has(rowKey(table))) {
        this.wrong.push({ change, reason: 'The table row this line is in is to be removed.' })
      }
    }
    this.replaceRemoved()
    const texts = [...this.texts].flatMap(([line, { change, text }]): Step[] => {
      const { view, blank } = this.document.lines[line]!
      // it says so already
      if (view.text === text) return []
      return [{ kind: blank ? 'fill' : 'text', change, line, text }]
    })
    return [
      ...texts,
      ...[...this.removed].map(([line, change]): Step => ({ kind: 'remove', change, line })),
      ...this.added,
      ...this.addedRows,
      ...[...this.removedRows.values()].map((row): Step => ({ kind: 'remove-row', ...row })),
    ]
  }
}

/** `wrong` is in the order of the changes; with one in it nothing is to be done */
export function stepsOf(
  document: OpenDocument,
  changes: readonly Change[],
): { steps: Step[]; wrong: Wrong[] } {
  const all = new Steps(document)
  changes.forEach((change, n) => all.take(n, change))
  const steps = all.done()
  return { steps, wrong: all.wrong.sort((a, b) => a.change - b.change) }
}
