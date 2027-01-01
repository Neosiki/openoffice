/**
 * Changing a document an AI was asked to change: what it asks for, by the numbers of the
 * view it read, and what came of it in the file as it is by then.
 */
import type { AlignMark } from '@genoffice/project-store/align-marks'
import type { DocumentRefusal } from '@genoffice/project-store/bundle-api'
import type { TableSpot } from '../files/lines/types'
import type { ManualReason, PlaceWhere } from '../files/types'

export type Change =
  /** The whole new text of a paragraph or a cell; '' empties it */
  | { at: number; text: string }
  /** New paragraphs like the one at `after` */
  | { after: number; add: string[] }
  | { remove: number }
  /**
   * A new table row after the one this cell is in, like it. A merged cell that reaches further
   * down grows by it; the texts are for the other cells, in order, and all of them may be empty
   */
  | { rowAfter: number; cells: string[] }
  | { removeRow: number }
  /**
   * Workbooks. The numbers of rows are those of the view, whatever is added or removed beside.
   * A text that begins with `=` is a formula; null empties the cell
   */
  | { sheet: string; cell: string; value: SheetValue }
  /**
   * New rows below row `rowsAfter`, with the look of the rows beside them. `cells`: for each new
   * row its values by the letter of the column. In a formula of a new row `{row}` stands for the
   * number of that row: `=B{row}*C{row}`. A range of a formula that ends in row `rowsAfter`
   * takes the new rows in by itself
   */
  | { sheet: string; rowsAfter: number; count: number; cells?: Record<string, SheetValue>[] }
  | { sheet: string; removeRows: [first: number, last: number] }

export type SheetValue = string | number | null

/** One line of the view. The numbers belong to the bytes of `DocumentView.hash` */
export interface ViewLine {
  at: number
  where: PlaceWhere
  /** '' for an empty table cell */
  text: string
  table?: TableSpot
  /** Why the app does not change it */
  fixed?: ManualReason
  /** Workbooks: the formula of the cell, with `=`; `text` is what it gave when the file was saved */
  formula?: string
}

export interface DocumentView {
  hash: string
  /** Of a workbook only the cells that hold something; it can be a part of the lines (`next`) */
  lines: ViewLine[]
  /** Workbooks: every sheet with the cells it uses (`A1:F20`, '' for an empty one) and its first line */
  sheets?: { name: string; used: string; at: number }[]
  /** How many lines there are, when `lines` are only some of them */
  count?: number
  /** There is more: the first line of the next part */
  next?: number
  /** The numbers of the lines that hold the words looked for */
  hits?: number[]
}

/** What to give of a workbook that is too large to be given whole */
export interface ViewPart {
  /** Counted from 1 */
  from?: number
  /** Only the lines around these words */
  find?: string
}

/** As the person sees it: `was` is '' for an added line, `now` for a removed one */
export interface MadeChange {
  where: PlaceWhere
  before: string
  was: string
  now: string
  after: string
  /** For the yellow mark in the editor; a removed line has none */
  mark?: AlignMark
}

/**
 * The person changed the place meanwhile, so theirs stays. For rows of a sheet `where.cell` is a
 * range. For a cell `wanted` is what the AI gave, so that it can be given again as `value`.
 */
export interface LeftChange {
  where: PlaceWhere
  /** What is there now; '' when the paragraph is gone */
  now: string
  /** What the AI wanted there; '' for a line it wanted to remove */
  wanted: string
  /**
   * The change that puts it in after all, by the numbers of the file it was left in. Absent for
   * what has no place there, and when nobody can say which of several it is
   */
  take?: Change
}

export type Revised =
  | {
      status: 'ok'
      after: Uint8Array
      afterHash: string
      made: MadeChange[]
      left: LeftChange[]
      /** Paragraph hashes, so that what is kept for a paragraph finds it again */
      moved: { from: string; to: string }[]
    }
  /** Nothing to write: every change was left, or says what is there already */
  | { status: 'nothing'; left: LeftChange[] }
  | { status: 'refused'; why: DocumentRefusal | 'tracked' | 'hides' }
  /** `change`: its index. The AI is told and tries again */
  | { status: 'invalid'; why: { change: number; reason: string }[] }
  | { status: 'check-failed'; why: string }

/** A `check-failed` whose reason the AI can mend */
export const LINK_ADDED = 'a link was added'

export interface ReviseInput {
  /** Lowercase, without the dot */
  ext: string
  /** The bytes the numbers belong to */
  base: Uint8Array
  /** The file they go into: the same bytes, unless somebody changed it meanwhile */
  now: Uint8Array
  changes: readonly Change[]
}
