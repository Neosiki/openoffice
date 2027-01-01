/** What Word, Hangul (.hwpx) and PowerPoint files do each in their own way when lines change */
import type { PartEdits, Parts, TextFormat } from '../parts'
import type { Splice } from '../text-file'
import type { PlaceWhere } from '../types'
import type { LineRefusal } from './types'
import type { Grid, NewCell, RowAfter } from './xml-grid'
import type { Elem } from './xml-outline'

/** A part whose lines can change */
export interface Story {
  part: string
  where: PlaceWhere
}

export interface FieldMark {
  begins?: string
  ends?: string
}

/** What changes in one part */
export interface PartPlan {
  part: string
  xml: string
  outline: readonly Elem[]
  /** how many new paragraphs come after these */
  added: ReadonlyMap<Elem, number>
  /** the paragraphs that go, with the line edit that says so */
  removed: ReadonlyMap<Elem, number>
  tables: { grid: Grid; rows: RowAfter[] }[]
  edits: PartEdits
  /** whether an element is the second way to write the same content, for older programs */
  isRepeat(element: Elem): boolean
  refuse(edit: number, why: LineRefusal): never
}

export interface RowContext {
  grid: Grid
  /** which row of the table the new one follows, and which it will be, from 0 */
  was: number
  at: number
  /** numbers given to new rows, for ones that nothing else may have */
  ids: Set<string>
  /** the element with all that is in it, for a cell of the grid */
  detailOf(element: Elem): Elem
}

/** Page and column breaks that belong to the paragraph they are before */
export interface BreakRules {
  /** those of a paragraph of the outline, by the names the format has for them */
  of(xml: string, paragraph: Elem): string[]
  /** What to put in place of what in a paragraph to have them before it */
  before(xml: string, paragraph: Elem, breaks: readonly string[]): Splice
}

export interface LineRules<File extends Parts = Parts> {
  format: TextFormat<File>
  /** in the order they are read */
  stories(file: File): Story[]
  style?: 'local'
  paragraph: string
  table: string
  row: string
  cell: string
  /** elements with paragraphs of their own that are in no cell of the table around them */
  boxes: ReadonlySet<string>
  /** elements a field that begins outside of them does not reach into */
  apart: ReadonlySet<string>
  /** the ways to write one content, each inside the element that holds them all */
  ways: ReadonlySet<string>
  /** a cell with one of these is not empty, also when there is no text in it */
  objects: ReadonlySet<string>
  /** what else the functions here look for in the outline */
  others: readonly string[]

  /** Where a paragraph or cell is; null when lines of its kind are not changed */
  placeOf(element: Elem, story: PlaceWhere): PlaceWhere | null
  gridOf(xml: string, table: Elem): Grid
  /** Whether the file counts this row as another one than it is */
  isUneven?(xml: string, grid: Grid, row: number): boolean
  /** Tells of each element of the outline whether a field begins or ends with it, and which */
  fieldMarks?(xml: string, elements: readonly Elem[]): (element: Elem) => FieldMark | null
  breaks?: BreakRules
  /** Whether it stands in a control whose content is not made of lines */
  isShut?(element: Elem): boolean

  // the elements from here on are those of `detailsOf`

  /** Whether there is nothing in a paragraph or row but text, its look and the breaks before it */
  isPlain(xml: string, element: Elem): boolean
  /**
   * Paragraphs like this one, the first with these breaks before it; `drops` are the parts of
   * it that move into them
   */
  paragraphsLike(
    xml: string,
    like: Elem,
    texts: readonly string[],
    breaks: readonly string[],
  ): { xml: string; drops: Elem[] }
  /** A paragraph without text, with this one in it; null when its runs hold something else */
  filled(xml: string, paragraph: Elem, text: string): string | null
  rowLike(xml: string, like: Elem, cells: readonly NewCell[], context: RowContext): string
  /** Brings what the part counts in line with its lines */
  settle?(plan: PartPlan): void
}
