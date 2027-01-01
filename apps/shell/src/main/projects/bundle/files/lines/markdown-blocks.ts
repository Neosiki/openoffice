/**
 * What each line of a Markdown source is part of, as far as putting a line beside it or
 * taking it out needs to know.
 */
import { markdownMarks } from '../markdown-marks'

export type BlockKind =
  | 'blank'
  /** front matter, code, comments: left alone */
  | 'fixed'
  | 'heading'
  /** a line of a heading that is marked by the `underline` below it */
  | 'title'
  | 'underline'
  | 'header'
  | 'delimiter'
  | 'row'
  | 'item'
  | 'rule'
  | 'text'

export interface SourceLine {
  raw: string
  /** the line break as it is written; '' at the end of a file without one */
  end: string
}

export interface Block {
  kind: BlockKind
  /** the marks of the quotations around the line */
  quote: string
  /** the line without them */
  body: string
  /** which table of the file, from 1, and which row of it, the header being the first */
  table?: { n: number; row: number }
}

export function splitLines(source: string): SourceLine[] {
  const lines = Array.from(source.matchAll(/([^\r\n]*)(\r\n|\r|\n|$)/g), ([, raw, end]) => ({
    raw: raw!,
    end: end!,
  }))
  // the pattern finds nothing once more at the end
  lines.pop()
  return lines
}

export const joinLines = (lines: readonly SourceLine[]) =>
  lines.map(({ raw, end }) => raw + end).join('')

const QUOTE = /^(?: {0,3}> ?)+/
const FENCE = /^[ \t]*(?:(?:[-*+]|\d{1,9}[.)])[ \t]+)*(`{3,}(?=[^`]*$)|~{3,})/
const HEADING = /^ {0,3}#{1,6}(?:[ \t]|$)/
const RULE = /^ {0,3}([-*_])[ \t]*(?:\1[ \t]*){2,}$/
const UNDERLINE = /^ {0,3}(?:=+|-+)[ \t]*$/
const DELIMITER = /^[ \t]*\|?[ \t]*:?-+:?[ \t]*(?:\|[ \t]*:?-+:?[ \t]*)*\|?[ \t]*$/
export const ITEM = /^([ \t]*)([-*+]|\d{1,9}[.)])([ \t]+)(\[[ xX]\][ \t]+)?/

export const indentOf = (body: string) => /^[ \t]*/.exec(body)![0].replace(/\t/g, '    ').length

/** The cells of a table row, as they are written */
export function rowCells(body: string): string[] {
  const inner = body.trim().replace(/^\|/, '')
  const cells = inner.split(/(?<!\\)\|/)
  if (cells.length > 1 && cells.at(-1)!.trim() === '') cells.pop()
  return cells.map((cell) => cell.trim())
}

/** Lines that code, comments or scripts reach over, besides those of a fence */
function inLongCode(source: string, lines: readonly SourceLine[]): Set<number> {
  const long = markdownMarks(source).code.filter(({ start, end }) =>
    /[\r\n]/.test(source.slice(start, end)),
  )
  const out = new Set<number>()
  let at = 0
  let next = 0
  lines.forEach(({ raw, end }, n) => {
    while (next < long.length && long[next]!.end <= at) next++
    if (next < long.length && long[next]!.start < at + raw.length) out.add(n)
    at += raw.length + end.length
  })
  return out
}

function frontMatterEnd(lines: readonly SourceLine[]): number {
  if (lines[0]?.raw.trimEnd() !== '---') return 0
  const end = lines.findIndex(({ raw }, n) => n > 0 && /^(?:---|\.\.\.)[ \t]*$/.test(raw))
  return end + 1
}

export function blocksOf(source: string, lines: readonly SourceLine[]): Block[] {
  const code = inLongCode(source, lines)
  const front = frontMatterEnd(lines)
  const blocks: Block[] = []
  let fence: string | null = null
  /** where the text of the outermost list item around the line begins */
  let itemText: number | null = null
  let tables = 0

  lines.forEach(({ raw }, n) => {
    const quote = QUOTE.exec(raw)?.[0] ?? ''
    const body = raw.slice(quote.length)
    const before = blocks.at(-1)
    const add = (kind: BlockKind, table?: Block['table']) =>
      blocks.push({ kind, quote, body, ...(table && { table }) })

    if (n < front || code.has(n)) return add('fixed')
    const mark = FENCE.exec(body)?.[1]
    if (fence !== null) {
      if (mark?.startsWith(fence) && /^[ \t]*(?:`+|~+)[ \t]*$/.test(body)) fence = null
      return add('fixed')
    }
    if (mark) {
      fence = mark
      return add('fixed')
    }
    if (body.trim() === '') return add('blank')

    const indent = indentOf(body)
    const item = RULE.test(body) ? null : ITEM.exec(body)
    const isLazy = before?.kind === 'text' || before?.kind === 'item'
    if (itemText !== null && indent < itemText && !item && !isLazy) itemText = null
    if (itemText === null && indent >= 4 && !isLazy) return add('fixed')
    if (item) {
      const start = item[0].replace(/\t/g, '    ').length
      if (itemText === null || indent < itemText) itemText = start
      return add('item')
    }
    if (HEADING.test(body)) return add('heading')
    if (before?.kind === 'text' && UNDERLINE.test(body) && before.quote === quote) {
      for (let at = n - 1; blocks[at]?.kind === 'text'; at--) blocks[at]!.kind = 'title'
      return add('underline')
    }
    if (RULE.test(body)) return add('rule')
    const isUnderText = before?.kind === 'text' || before?.kind === 'item'
    if (isUnderText && body.includes('|') && DELIMITER.test(body) && before.body.includes('|')) {
      if (rowCells(before.body).length === rowCells(body).length && before.kind === 'text') {
        before.kind = 'header'
        before.table = { n: ++tables, row: 1 }
        return add('delimiter', { n: tables, row: 1 })
      }
    }
    const { table } = before ?? {}
    if (table && before!.quote === quote) return add('row', { n: table.n, row: table.row + 1 })
    add('text')
  })
  return blocks
}

/** The last line of the item that begins at a line, with the items and text inside of it */
export function itemEnd(blocks: readonly Block[], from: number): number {
  const { body, quote } = blocks[from]!
  const text = ITEM.exec(body)![0].replace(/\t/g, '    ').length
  const own = indentOf(body)
  let end = from
  for (let at = from + 1; at < blocks.length; at++) {
    const block = blocks[at]!
    if (block.kind === 'blank' && block.quote.trim() === quote.trim()) continue
    if (block.quote.trim() !== quote.trim()) break
    const indent = indentOf(block.body)
    const isLazy = block.kind === 'text' && end === at - 1
    const isInner = block.kind === 'item' ? indent > own : indent >= text
    if (!isInner && !isLazy) break
    end = at
  }
  return end
}
