/**
 * A document as an AI reads it to change it: its paragraphs, cells and lines with numbers.
 * The numbers belong to the bytes they were made from and are the same whenever those are.
 */
import type { DocumentRefusal } from '@genoffice/project-store/bundle-api'
import { holdsTooMuch, isHiding } from '../document-text'
import { readDocument } from '../files'
import { LINE_FORMATS } from '../files/lines'
import type { BlankCell, TableSpot } from '../files/lines/types'
import { parseCell } from '../files/sheet-refs'
import type { DocumentText, ManualReason, PlaceWhere, TextUnit } from '../files/types'
import type { MatchLine } from './match'
import { isWorkbook, viewOfWorkbook } from './sheet-view'
import type { DocumentView, ViewLine, ViewPart } from './types'

/** The kinds of documents an AI may change; lowercase, without the dot */
const REVISABLE_EXTS: ReadonlySet<string> = new Set([
  'docx',
  'hwpx',
  'hwp',
  'xlsx',
  'pptx',
  'md',
  'markdown',
])
const MARKDOWN: ReadonlySet<string> = new Set(['md', 'markdown'])

export const isRevisable = (ext: string): boolean => REVISABLE_EXTS.has(ext)
export const isMarkdown = (ext: string): boolean => MARKDOWN.has(ext)

export type NotRevisable = { refused: DocumentRefusal | 'tracked' | 'hides' }

/** A line of the view with what stands behind it in the file */
export interface Line {
  view: ViewLine
  where: PlaceWhere
  /** As it is in the file; '' for an empty table cell */
  text: string
  /** One of the two */
  unit?: TextUnit
  blank?: BlankCell
  table?: TableSpot
  /** Where the cell is that has this name as a field: no text of its row, but it goes with it */
  names?: TableSpot
}

export interface OpenDocument {
  ext: string
  bytes: Uint8Array
  text: DocumentText
  lines: Line[]
  /** Lines by table row, as their indexes; `rowKey` names a row */
  rows: Map<string, number[]>
  /** The names of cells, in the same way */
  names: Map<string, number[]>
}

export const rowKey = ({ n, row }: TableSpot): string => `${n} ${row}`

/**
 * An address, a tag or a piece of code in a line of Markdown is as many placeholders as it
 * has characters. The AI sees one for all of them, and has to leave it in its place.
 */
const PLACEHOLDERS = /\ufffc+/g
export const PLACEHOLDER = '\ufffc'

/** A line as the AI writes it, with the placeholders it has in the file */
export function asInFile(text: string, line: string): string {
  const own = line.match(PLACEHOLDERS) ?? []
  let n = 0
  return text.replace(PLACEHOLDERS, (some) => own[n++] ?? some)
}

export const placeholdersIn = (text: string): number => text.match(PLACEHOLDERS)?.length ?? 0

/** What the app only shows here: alignment changes memos and chart titles, an AI does not */
function fixedReason({ where, manual, editable }: TextUnit): ManualReason | undefined {
  if (manual) return manual
  if (where.area === 'chart') return 'chart-data'
  return where.area === 'comment' || !editable ? 'format' : undefined
}

function lineOf(at: number, unit: TextUnit, spot: TableSpot | undefined): Line {
  const { where, text } = unit
  const isName = where.area === 'field'
  const table = isName ? undefined : spot
  const fixed = fixedReason(unit)
  const view: ViewLine = {
    at,
    where,
    text: text.replace(PLACEHOLDERS, PLACEHOLDER),
    ...(table && { table }),
    ...(fixed && { fixed }),
  }
  return { view, where, text, unit, ...(table && { table }), ...(isName && { names: spot }) }
}

const blankLine = (at: number, blank: BlankCell): Line => {
  const { where, table } = blank
  return { view: { at, where, text: '', table }, where, text: '', blank, table }
}

/** The units in reading order, with the empty table cells between them */
export function linesOf(ext: string, bytes: Uint8Array, { units }: DocumentText): Line[] {
  const { tables, blanks } = LINE_FORMATS.get(ext)?.lines(bytes) ?? {
    tables: new Map<string, TableSpot>(),
    blanks: [],
  }
  const before = new Map<string | undefined, BlankCell[]>()
  for (const blank of blanks) {
    const own = before.get(blank.before)
    if (own) own.push(blank)
    else before.set(blank.before, [blank])
  }
  const lines: Line[] = []
  const addBlanks = (id?: string) => {
    for (const blank of before.get(id) ?? []) lines.push(blankLine(lines.length + 1, blank))
  }
  for (const unit of units) {
    addBlanks(unit.id)
    lines.push(lineOf(lines.length + 1, unit, tables.get(unit.id)))
  }
  addBlanks()
  return lines
}

export function rowsOf(
  lines: readonly Line[],
  of: 'table' | 'names' = 'table',
): Map<string, number[]> {
  const rows = new Map<string, number[]>()
  lines.forEach(({ [of]: table }, n) => {
    if (!table) return
    const own = rows.get(rowKey(table))
    if (own) own.push(n)
    else rows.set(rowKey(table), [n])
  })
  return rows
}

/**
 * Changing a workbook takes three of it at once: as the AI read it, as it is by now, and as it
 * will be. A worker has the memory for three of 600,000 cells.
 */
const MAX_WORKBOOK_XML = 32 * 1024 * 1024

/** Reads a document to change it, or says why that is not to be */
export async function openDocument(
  ext: string,
  bytes: Uint8Array,
): Promise<OpenDocument | NotRevisable> {
  if (!REVISABLE_EXTS.has(ext)) return { refused: 'unsupported' }
  if (holdsTooMuch(ext, bytes, isWorkbook(ext) ? MAX_WORKBOOK_XML : undefined)) {
    return { refused: 'too-large' }
  }
  const text = readDocument(ext, bytes)
  if ('refused' in text) return text
  if (text.tracked) return { refused: 'tracked' }
  // hidden text would be among the lines
  if (await isHiding(ext, bytes, text)) return { refused: 'hides' }
  const lines = linesOf(ext, bytes, text)
  return { ext, bytes, text, lines, rows: rowsOf(lines), names: rowsOf(lines, 'names') }
}

/** The numbered lines of a document; none of them when it may not be changed. `part`: of a workbook */
export async function viewOf(
  ext: string,
  bytes: Uint8Array,
  part: ViewPart = {},
): Promise<DocumentView | NotRevisable> {
  const document = await openDocument(ext, bytes)
  if ('refused' in document) return document
  if (isWorkbook(ext)) return viewOfWorkbook(document, part)
  return { hash: document.text.hash, lines: document.lines.map(({ view }) => view) }
}

const slidesIn = (lines: readonly Line[]) =>
  lines.reduce((most, { where }) => Math.max(most, where.slide ?? 0), 0)
const tablesIn = (lines: readonly Line[]) =>
  lines.reduce((most, { table }) => Math.max(most, table?.n ?? 0), 0)

/**
 * Two versions of a document as lines to match. Slides and tables count by their numbers
 * only while there are as many of them as before: a new one in front moves all the others.
 */
export function comparable(a: OpenDocument, b: OpenDocument): [MatchLine[], MatchLine[]] {
  const bySlide = slidesIn(a.lines) === slidesIn(b.lines)
  const byTable = tablesIn(a.lines) === tablesIn(b.lines)
  const asMatchLines = ({ lines }: OpenDocument): MatchLine[] => {
    const rows = new Map<string, string[]>()
    return lines.map((line) => {
      const { where, view } = line
      const table = line.table ?? line.names
      const cell = cellOf(line)
      const place = [
        where.area,
        where.sheet,
        bySlide && where.slide,
        byTable && table?.n,
        cell?.column,
        view.fixed,
      ]
      const known = { place: JSON.stringify(place), text: view.text }
      if (!cell) return known
      const row = rows.get(cell.row) ?? []
      rows.set(cell.row, row)
      const column = cell.column - 1
      // a cell may hold several paragraphs, and its name is none of them
      if (!line.names) row[column] = `${row[column] ?? ''}${view.text}`
      return { ...known, row, column }
    })
  }
  return [asMatchLines(a), asMatchLines(b)]
}

/** The row a line is in and its column, in a table or in a sheet */
function cellOf({ names, table = names, where }: Line): { row: string; column: number } | null {
  if (table) return { row: rowKey(table), column: table.column }
  const cell = where.area === 'cell' && where.cell ? parseCell(where.cell) : null
  return cell && { row: `${where.sheet} ${cell.row}`, column: cell.column }
}
