/**
 * Adding and removing lines of a document file: paragraphs, and rows of its tables. A new
 * line is made like the one beside it, so it looks as the person had it.
 */
import type { PlaceWhere, TextEdit } from '../types'

/** Where a cell is, counted from 1 in reading order; `n` counts the tables of the file */
export interface TableSpot {
  n: number
  row: number
  column: number
}

/** A table cell without any text, which `TextUnit`s leave out */
export interface BlankCell {
  /** Stable for one content hash of the file, and never the id of a unit */
  id: string
  where: PlaceWhere
  table: TableSpot
  /** The unit it comes right before in reading order; absent: after all of them */
  before?: string
}

/** What `DocumentText` leaves out and line edits need */
export interface DocumentLines {
  /** Unit ids of the paragraphs in table cells, and of the names cells have as fields */
  tables: ReadonlyMap<string, TableSpot>
  blanks: BlankCell[]
}

export type LineEdit =
  /** New paragraphs after this one, like it */
  | { kind: 'add'; after: string; texts: readonly string[] }
  | { kind: 'remove'; unit: string }
  /** Text for an empty cell */
  | { kind: 'fill'; blank: string; text: string }
  /**
   * `like`: a unit or an empty cell of the row the new one follows and looks like. `cells`: the
   * texts of the cells the new row has of its own, in order; a merged cell that reaches further
   * down grows instead. The cells left out are empty.
   */
  | { kind: 'add-row'; like: string; cells: readonly string[] }
  | { kind: 'remove-row'; of: string }

/** Why a line cannot be added or removed; the AI is told, and does something else */
export type LineRefusal =
  /** The only paragraph of a cell, a box or a note: empty its text instead */
  | 'last-paragraph'
  | 'last-row'
  /** A cell that begins in the row reaches over the rows below it, which would be without it */
  | 'merged-cells'
  /** It holds a picture, a table, a note, a field or the settings of a section */
  | 'holds-objects'
  | 'not-a-table'
  | 'too-many-cells'
  /** The app shows this text and does not change it */
  | 'fixed'
  /** The format has no such lines */
  | 'unsupported'

/** Thrown by `editLines`: `edit` is the index of the line edit that cannot be made */
export class LineRefused extends Error {
  constructor(
    readonly edit: number,
    readonly why: LineRefusal,
  ) {
    super(`line edit ${edit}: ${why}`)
  }
}

/** A format whose lines can be added and removed */
export interface LineFormat {
  /** Ids are those `readDocument` gives for the same bytes */
  lines(bytes: Uint8Array): DocumentLines
  /**
   * New bytes with the text edits and the line edits made at once: ids and offsets are those
   * of the bytes given. Everything else stays byte for byte, apart from what the format
   * counts (rows, paragraphs, cached line breaks). Throws `LineRefused`, or an error when a
   * check on the new bytes fails.
   */
  edit(bytes: Uint8Array, texts: readonly TextEdit[], lines: readonly LineEdit[]): Uint8Array
}
