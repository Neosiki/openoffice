/**
 * Lines of a Markdown file: a new one is an item after a list item, a row after a table
 * row, and a paragraph of its own after anything else.
 */
import { markdownMarks } from '../markdown-marks'
import { editMarkdown, markdownSource } from '../plain'
import type { TextEdit } from '../types'
import {
  blocksOf,
  indentOf,
  ITEM,
  itemEnd,
  joinLines,
  rowCells,
  splitLines,
  type Block,
  type SourceLine,
} from './markdown-blocks'
import {
  LineRefused,
  type DocumentLines,
  type LineEdit,
  type LineFormat,
  type LineRefusal,
  type TableSpot,
} from './types'

const refuse = (edit: number, why: LineRefusal): never => {
  throw new LineRefused(edit, why)
}

/** Pictures, notes and what notes and links are defined by */
const OBJECTS = /!\[|\[\^|<img\b|^[ \t]*\[[^\]]+\]:/i

interface MarkdownFile {
  text: string
  lines: SourceLine[]
  blocks: Block[]
  /** by the id of the unit; none for code */
  lineOf: Map<string, number>
  /** ids of all units */
  units: Set<string>
  encode?: (text: string) => Uint8Array
}

function open(bytes: Uint8Array): MarkdownFile {
  const { text, sources, encode } = markdownSource(bytes)
  const lines = splitLines(text)
  const starts = new Map<number, number>()
  let at = 0
  const lineAt: number[] = []
  lines.forEach(({ raw, end }, n) => {
    starts.set(at, n)
    lineAt.push(at)
    at += raw.length + end.length
  })
  const lineOf = new Map<string, number>()
  let line = 0
  for (const { unit, runs } of sources) {
    const piece = runs.find((run) => 'part' in run)
    if (!piece || !('part' in piece)) continue
    while (line + 1 < lines.length && lineAt[line + 1]! <= piece.start) line++
    lineOf.set(unit.id, line)
  }
  const units = new Set(sources.map(({ unit }) => unit.id))
  return { text, lines, blocks: blocksOf(text, lines), lineOf, units, encode }
}

function linesOf({ lineOf, blocks }: MarkdownFile): DocumentLines {
  const tables = new Map<string, TableSpot>()
  for (const [id, line] of lineOf) {
    const { kind, table } = blocks[line]!
    // a line is a whole row, so that all of it counts as the first cell
    if (table && kind !== 'delimiter') tables.set(id, { ...table, column: 1 })
  }
  return { tables, blanks: [] }
}

/** New lines after a line; `isApart`: with an empty line on each side */
interface NewLines {
  lines: string[]
  isApart: boolean
  quote: string
}

class Changes {
  readonly removed = new Map<number, number>()
  readonly added = new Map<number, NewLines[]>()
  /** the number of the last new item after a line */
  private readonly numbers = new Map<number, number>()

  constructor(private readonly blocks: readonly Block[]) {}

  private put(after: number, lines: NewLines): void {
    this.added.set(after, [...(this.added.get(after) ?? []), lines])
  }

  /** The first line of the paragraph (or the item) that a line of text goes on */
  private paragraphStart(line: number): number {
    let at = line
    const isText = (kind?: string) => kind === 'text' || kind === 'title'
    while (isText(this.blocks[at]!.kind) && isText(this.blocks[at - 1]?.kind)) at--
    const goesOn = isText(this.blocks[at]!.kind) && this.blocks[at - 1]?.kind === 'item'
    return goesOn ? at - 1 : at
  }

  add(line: number, text: string, edit: number): void {
    const start = this.paragraphStart(line)
    const { kind, table } = this.blocks[start]!
    if (kind === 'fixed' || kind === 'delimiter') refuse(edit, 'fixed')
    if (table) return this.addRow(line, rowCells(this.unquoted(text, line)), edit, true)
    if (kind === 'item') return this.addItem(start, text)
    this.addParagraph(start, text)
  }

  private unquoted = (text: string, line: number) =>
    this.blocks[line]!.quote ? text.replace(/^ {0,3}> ?/, '') : text

  private addParagraph(start: number, text: string): void {
    const { quote, body, kind } = this.blocks[start]!
    let end = start
    if (kind === 'text' || kind === 'title') {
      while (this.blocks[end + 1]?.kind === kind) end++
      if (this.blocks[end + 1]?.kind === 'underline') end++
    }
    const indent = kind === 'text' ? /^[ \t]*/.exec(body)![0] : ''
    const lines = text.split('\n').map((one) => {
      const own = this.unquoted(one, start)
      return own.trim() ? quote + indent + own.trimStart() : quote.trimEnd()
    })
    this.put(end, { lines, isApart: true, quote })
  }

  private addItem(start: number, text: string): void {
    const { quote, body } = this.blocks[start]!
    const [, indent = '', mark = '', gap = '', task] = ITEM.exec(body)!
    const end = itemEnd(this.blocks, start)
    const [first = '', ...more] = text.split('\n').map((one) => this.unquoted(one, start))
    const isApart = this.isLoose(start, end)
    const own = ITEM.exec(first)
    if (own && indentOf(first) > indentOf(body)) {
      // written as an item inside of this one
      this.put(end, { lines: [first, ...more].map((one) => quote + one), isApart, quote })
      return
    }
    const isNumbered = /^\d/.test(mark)
    const isSameKind = own !== null && /^\d/.test(own[2]!) === isNumbered
    const box = isSameKind ? own[4] : undefined
    const content = isSameKind ? first.slice(own[0].length) : first.trimStart()
    const begin = `${indent}${isNumbered ? this.nextNumber(start, end, mark) : mark}${gap}`
    const lines = [`${quote}${begin}${box ?? (task ? '[ ] ' : '')}${content}`]
    const inner = ' '.repeat(begin.length)
    lines.push(
      ...more.map((one) => (one.trim() ? quote + inner + one.trimStart() : quote.trimEnd())),
    )
    this.put(end, { lines, isApart, quote })
  }

  /** The item of the same list before or after this one */
  private sibling(from: number, step: 1 | -1): number | undefined {
    const { body, quote } = this.blocks[from]!
    for (let at = from + step; this.blocks[at]; at += step) {
      const block = this.blocks[at]!
      if (block.kind === 'blank') continue
      if (block.quote !== quote) return undefined
      const indent = indentOf(block.body)
      if (block.kind === 'item' && indent === indentOf(body)) return at
      const goesOn = block.kind === 'text' && this.blocks[at - 1]?.kind !== 'blank'
      if (indent <= indentOf(body) && !goesOn) return undefined
    }
    return undefined
  }

  private isLoose(start: number, end: number): boolean {
    const next = this.sibling(start, 1)
    if (next !== undefined) return next > end + 1
    return this.sibling(start, -1) !== undefined && this.blocks[start - 1]!.kind === 'blank'
  }

  /** The numbers after it stay as they are: a list is counted from its first */
  private nextNumber(start: number, end: number, mark: string): string {
    const own = Number.parseInt(mark, 10)
    const before = this.sibling(start, -1)
    const beforeMark = before === undefined ? '' : ITEM.exec(this.blocks[before]!.body)![2]!
    const isRepeated = beforeMark === mark
    const number = isRepeated ? own : (this.numbers.get(end) ?? own) + 1
    this.numbers.set(end, number)
    return `${number}${mark.at(-1)}`
  }

  addRow(line: number, cells: readonly string[], edit: number, isWritten: boolean): void {
    const { table, kind } = this.blocks[line]!
    if (!table || kind === 'delimiter') return refuse(edit, 'not-a-table')
    let header = line
    while (this.blocks[header]!.kind !== 'header') header--
    const width = rowCells(this.blocks[header]!.body).length
    if (cells.length > width) refuse(edit, 'too-many-cells')
    const { quote, body } = this.blocks[line]!
    const written = Array.from({ length: width }, (_, n) => {
      const cell = cells[n] ?? ''
      return isWritten ? cell : cell.replace(/(?<!\\)\|/g, '\\|').replace(/\s*\n\s*/g, '<br>')
    })
    const pad = /\|[ \t]/.test(body) ? ' ' : ''
    const indent = /^[ \t]*/.exec(body)![0]
    const begin = body.trimStart().startsWith('|') ? `|${pad}` : ''
    const end = body.trimEnd().endsWith('|') || !written.at(-1) ? `${pad}|` : ''
    const row = `${quote}${indent}${begin}${written.join(`${pad}|${pad}`)}${end}`
    this.put(kind === 'header' ? line + 1 : line, { lines: [row], isApart: false, quote })
  }

  remove(line: number, edit: number): void {
    const { kind, body } = this.blocks[line]!
    if (['fixed', 'delimiter', 'header', 'underline'].includes(kind)) refuse(edit, 'fixed')
    if (OBJECTS.test(body)) refuse(edit, 'holds-objects')
    if (!this.removed.has(line)) this.removed.set(line, edit)
  }

  removeRow(line: number, edit: number): void {
    if (!this.blocks[line]!.table) refuse(edit, 'not-a-table')
    this.remove(line, edit)
  }

  /** What goes with the lines taken out, or keeps one of them */
  settle(): void {
    for (const [line, edit] of [...this.removed]) {
      const { kind } = this.blocks[line]!
      if (kind === 'item') {
        for (let at = line + 1; at <= itemEnd(this.blocks, line); at++) {
          // what is inside of an item would be left without it
          if (this.blocks[at]!.kind !== 'blank' && !this.removed.has(at)) {
            refuse(edit, 'holds-objects')
          }
        }
      }
      if (kind !== 'title') continue
      let [first, last] = [line, line]
      while (this.blocks[first - 1]?.kind === 'title') first--
      while (this.blocks[last + 1]?.kind === 'title') last++
      const isWhole = Array.from({ length: last - first + 1 }, (_, n) => first + n).every((at) =>
        this.removed.has(at),
      )
      if (isWhole) this.removed.set(last + 1, edit)
    }
  }
}

interface OutLine extends SourceLine {
  /** the line it was; none for a new one */
  from?: number
}

const isBlank = ({ raw }: OutLine) => /^[ \t>]*$/.test(raw)

function assembled(lines: readonly SourceLine[], blocks: readonly Block[], changes: Changes) {
  const out: OutLine[] = []
  const end = lines.find((line) => line.end)?.end ?? '\n'
  const blank = (quote: string) => ({ raw: quote.trimEnd(), end })
  const endsBlank = () => out.length === 0 || isBlank(out.at(-1)!)
  /** a line has gone here, and it was of this kind */
  let gone: Block['kind'] | null = null
  let isApart = false

  lines.forEach((line, n) => {
    const { kind, quote } = blocks[n]!
    if (changes.removed.has(n)) gone = kind
    else if (kind === 'blank') {
      // one of the two empty lines around what has gone
      if (!(gone && endsBlank())) out.push({ ...line, from: n })
      isApart = false
    } else {
      const before = out.at(-1)
      const wouldJoin =
        gone !== null &&
        gone !== 'text' &&
        kind === 'text' &&
        before?.from !== undefined &&
        blocks[before.from]!.kind === 'text'
      if ((isApart || wouldJoin) && !endsBlank()) out.push(blank(quote))
      out.push({ ...line, from: n })
      gone = null
      isApart = false
    }
    for (const added of changes.added.get(n) ?? []) {
      if (added.isApart && !endsBlank()) out.push(blank(added.quote))
      out.push(...added.lines.map((raw) => ({ raw, end })))
      gone = null
      ;({ isApart } = added)
    }
  })

  const trailing = (some: readonly OutLine[]) => {
    let count = 0
    while (count < some.length && isBlank(some.at(-1 - count)!)) count++
    return count
  }
  const kept = trailing(lines)
  while (out.length > 0 && trailing(out) > kept) out.pop()
  const last = lines.at(-1)?.end ?? ''
  return out.map((line, n) => ({ ...line, end: n === out.length - 1 ? last : line.end || end }))
}

/** For each line what it is and which of its characters are no text */
function lookOf(text: string, lines: readonly SourceLine[]): string[] {
  const blocks = blocksOf(text, lines)
  const { masked, code } = markdownMarks(text)
  const marks = [...masked, ...code].sort((a, b) => a.start - b.start)
  let at = 0
  let next = 0
  return lines.map(({ raw, end }, n) => {
    const own: string[] = []
    while (next < marks.length && marks[next]!.end <= at) next++
    for (let k = next; k < marks.length && marks[k]!.start < at + raw.length; k++) {
      own.push(`${Math.max(0, marks[k]!.start - at)}-${Math.min(raw.length, marks[k]!.end - at)}`)
    }
    at += raw.length + end.length
    return `${blocks[n]!.kind} ${own.join()}`
  })
}

/** Throws when a line that was to stay is something else now: code, or another kind of block */
function checkKept(was: string, lines: readonly SourceLine[], now: readonly OutLine[]): void {
  const before = lookOf(was, lines)
  const after = lookOf(joinLines(now), now)
  now.forEach(({ from }, n) => {
    if (from !== undefined && before[from] !== after[n]) {
      throw new Error(`line ${from + 1} does not read as before`)
    }
  })
}

function gather(edits: readonly LineEdit[], file: MarkdownFile): Changes {
  const changes = new Changes(file.blocks)
  const lineOf = (id: string, edit: number): number => {
    const line = file.lineOf.get(id)
    if (line !== undefined && file.encode) return line
    if (!file.units.has(id)) throw new Error(`no unit ${id}`)
    return refuse(edit, 'fixed')
  }
  edits.forEach((edit, n) => {
    if (edit.kind === 'add') {
      const line = lineOf(edit.after, n)
      for (const text of edit.texts) changes.add(line, text.replace(/\r\n?/g, '\n'), n)
    } else if (edit.kind === 'remove') changes.remove(lineOf(edit.unit, n), n)
    else if (edit.kind === 'add-row') changes.addRow(lineOf(edit.like, n), edit.cells, n, false)
    else if (edit.kind === 'remove-row') changes.removeRow(lineOf(edit.of, n), n)
    else throw new Error(`no empty cell ${edit.blank}`)
  })
  changes.settle()
  return changes
}

export const MARKDOWN_LINES: LineFormat = {
  lines: (bytes) => linesOf(open(bytes)),

  edit(bytes, texts: readonly TextEdit[], edits) {
    if (edits.length === 0) return editMarkdown(bytes, texts, [])
    const was = open(bytes)
    const changes = gather(edits, was)
    // a changed text keeps to its line, so that lines are still counted the same
    const text = markdownSource(editMarkdown(bytes, texts, [])).text
    const lines = splitLines(text)
    if (lines.length !== was.lines.length) throw new Error('a changed line became several')
    const now = assembled(lines, was.blocks, changes)
    checkKept(text, lines, now)
    return was.encode!(joinLines(now))
  },
}
