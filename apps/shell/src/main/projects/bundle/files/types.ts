/**
 * What reading and changing the characters inside a document file takes and
 * gives. No document engine: a file is read as its paragraphs, cells and lines,
 * and written back with only the named characters changed.
 */
import type { ManualReason, PlaceArea, PlaceWhere } from '@genoffice/project-store/bundle-api'

export type { ManualReason, PlaceArea, PlaceWhere }

/** A paragraph, a cell or a line: the unit places are looked for in */
export interface TextUnit {
  /** stable for one content hash of the file */
  id: string
  where: PlaceWhere
  text: string
  /** the first text of the same table row, or left of it in the sheet row (names and links) */
  rowLabel?: string
  /** false: a place here is shown to the person with `manual` as the reason, never changed */
  editable: boolean
  manual?: ManualReason
  /** set for a sheet cell that is a date, time or number constant: its typed value */
  typed?: { kind: 'date' | 'time' | 'datetime' | 'number'; value: string | number }
}

/** Replace the characters `start`..`end` of a unit's text */
export interface TextEdit {
  unitId: string
  start: number
  end: number
  text: string
}

/** Give a date, time or number cell a new typed value */
export interface TypedEdit {
  unitId: string
  /** `YYYY-MM-DD` */
  date?: string
  /** `HH:MM` */
  time?: string
  number?: number
}

export type OpenRefusal =
  'password' | 'distribution' | 'signed' | 'damaged' | 'too-large' | 'unsupported'

export interface DocumentText {
  /** SHA-256 of the bytes, hex */
  hash: string
  units: TextUnit[]
  /** Word and Hangul: change tracking is on, or tracked changes are left in the file */
  tracked: boolean
}

/** `ext`: lowercase, without the dot */
export type ReadDocument = (
  ext: string,
  bytes: Uint8Array,
) => DocumentText | { refused: OpenRefusal }

/**
 * New bytes with exactly these characters changed. Unit ids and offsets are those
 * of the bytes given; all edits apply to that text at once. Throws when two edits
 * of one unit overlap, or when a check on the new bytes fails.
 */
export type EditDocument = (
  ext: string,
  bytes: Uint8Array,
  edits: readonly TextEdit[],
  typed: readonly TypedEdit[],
) => Uint8Array
