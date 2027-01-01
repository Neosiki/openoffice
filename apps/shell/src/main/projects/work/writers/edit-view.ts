import type { PlaceArea } from '../../bundle/files/types'
import { FIXED } from '../../bundle/revise/steps'
import { findLines } from '../../bundle/revise/find-lines'
import type { DocumentView, ViewLine } from '../../bundle/revise/types'
import { oneLine } from '../blocks'

/**
 * A document as the AI that changes it reads it: numbered lines under headings for slides,
 * sheets and tables, a part at a time, or only the lines around some words.
 */

/** Characters of one answer; a longer line is given whole (tunable) */
const PART_CHARS = 24_000
/** Lines a search names by their numbers */
const HITS_NAMED = 50
const SHEETS_NAMED = 50

const AREAS: Partial<Record<PlaceArea, string>> = {
  header: 'Header',
  footer: 'Footer',
  footnote: 'Footnotes',
  endnote: 'Endnotes',
  textbox: 'Text box',
  comment: 'Memos',
  notes: 'Speaker notes',
  master: 'Design behind the slides',
  chart: 'Chart',
  'sheet-header': 'Header and footer',
}
const BODY = 'Text'

function headingOf({ where: { area, slide, sheet }, table }: ViewLine): string {
  const parts = [
    slide !== undefined && `Slide ${slide}`,
    sheet !== undefined && `Sheet "${oneLine(sheet)}"`,
    AREAS[area],
    table && `Table ${table.n}`,
  ]
  return parts.filter(Boolean).join(', ') || BODY
}

/** `note`: what became of the line in this work */
function lineText({ at, where, table, text, fixed, formula }: ViewLine, note?: string): string {
  const spot = table ? `r${table.row}c${table.column}: ` : where.cell ? `${where.cell}: ` : ''
  const isMemo = where.area === 'comment'
  const marks = [
    formula && `formula: ${formula}`,
    fixed && `fixed: ${isMemo ? 'a memo' : (FIXED[fixed] ?? 'only shown')}`,
    note,
  ].filter(Boolean)
  // no text of the document can stand where a number of the app does
  const shown = text.replace(/\r\n?|\n/g, '\n  | ')
  return `${at}| ${spot}${shown}${marks.map((mark) => ` [${mark}]`).join('')}`
}

export interface ReadPart {
  /** Counted from 1 */
  from?: number | undefined
  to?: number | undefined
  /** Words of the document; only the lines around them are given */
  find?: string | undefined
}

/** As many of the lines as fit into one answer; `next`: the first one that did not */
function partOf(
  lines: readonly ViewLine[],
  notes: ReadonlyMap<number, string>,
): { text: string; next: number | null } {
  const out: string[] = []
  let heading = BODY
  let last = 0
  let size = 0
  for (const line of lines) {
    const own = headingOf(line)
    const text = [
      ...(last > 0 && line.at > last + 1 ? ['...'] : []),
      ...(own === heading ? [] : [`## ${own}`]),
      lineText(line, notes.get(line.at)),
    ].join('\n')
    if (out.length > 0 && size + text.length > PART_CHARS) {
      return { text: out.join('\n'), next: line.at }
    }
    out.push(text)
    size += text.length + 1
    heading = own
    last = line.at
  }
  return { text: out.join('\n'), next: null }
}

/** The names of the sheets are texts of the document: they come with it, never in the instructions */
function sheetsText({ sheets = [] }: DocumentView): string {
  if (sheets.length < 2) return ''
  const named = sheets
    .slice(0, SHEETS_NAMED)
    .map(({ name, used, at }) => `"${oneLine(name)}" ${used || '(empty)'} from line ${at}`)
  const more = sheets.length > named.length ? `; and ${sheets.length - named.length} more` : ''
  return `(Sheets: ${named.join('; ')}${more})\n`
}

/**
 * The answer to a call that reads; `problem` when it names nothing to read. `view`: the whole
 * document, or of a large one the part the call asks for.
 */
export function readLines(
  view: DocumentView,
  { from = 1, to, find }: ReadPart,
  notes: ReadonlyMap<number, string>,
): { text: string } | { problem: string } {
  const count = view.count ?? view.lines.length
  if (count === 0) return { text: 'The document holds no text the app can change.' }
  const end = to ?? count
  const within = view.lines.filter(({ at }) => at >= from && at <= end)
  if (find?.trim()) return foundText(view, within, { from, to: end, find }, notes)
  if (within.length === 0) {
    return { problem: `There are no such lines: they are numbered from 1 to ${count}.` }
  }
  const { text, next } = partOf(within, notes)
  const last = next === null ? within.at(-1)!.at : next - 1
  const rest = last === count ? 'This is the end.' : `Go on with {"from": ${last + 1}}.`
  const sheets = from === 1 ? sheetsText(view) : ''
  return { text: `${sheets}${text}\n(Lines ${within[0]!.at}-${last} of ${count}. ${rest})` }
}

function foundText(
  view: DocumentView,
  within: readonly ViewLine[],
  { from, to, find }: { from: number; to: number; find: string },
  notes: ReadonlyMap<number, string>,
): { text: string } {
  // of a large document the search was made where all of its lines are
  const { lines, hits } = view.hits
    ? { lines: within, hits: view.hits.filter((at) => at <= to) }
    : findLines(within, find)
  if (hits.length === 0) {
    const since = from > 1 ? ` from line ${from} on` : ''
    return {
      text: `No line${since} holds "${oneLine(find)}". Try one shorter word, or read the document.`,
    }
  }
  const { text, next } = partOf(lines, notes)
  const after = next ?? view.next
  const rest =
    after === undefined
      ? ''
      : ` Go on with ${JSON.stringify({ find: oneLine(find), from: after })}.`
  const named = hits.slice(0, HITS_NAMED)
  const more = hits.length > named.length ? ` and ${hits.length - named.length} more` : ''
  return { text: `${text}\n(Lines that hold it: ${named.join(', ')}${more}.${rest})` }
}
