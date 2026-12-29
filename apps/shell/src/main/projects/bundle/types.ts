/**
 * What the parts of the linked-documents service hand each other (decision 0287). They run
 * in the shell's main process and its worker threads; nothing here reaches a window, which
 * gets only what `@genoffice/project-store/bundle-api` says.
 */
import type { AlignMark } from '@genoffice/project-store/align-marks'
import type {
  CheckReason,
  DocumentRefusal,
  ManualReason,
  PlaceTier,
  PlaceWhere,
  SharedKind,
  StoredKeptPlace,
} from '@genoffice/project-store/bundle-api'
import type { Compared, CompareWith } from './changed-values'
import type { TextEdit, TypedEdit } from './files/types'
import type { SharedValue } from './values/types'

/** A version of a file on disk, told without opening it */
export interface FileVersion {
  mtimeMs: number
  size: number
}

/** A document of a project folder */
export interface BundleDocument {
  /** Folder-relative, `/` separated, NFC: the name `bundle.json` and the screens use */
  relPath: string
  /** Where it is on disk */
  path: string
  /** Lowercase, without the dot */
  ext: string
}

/** What to look for in one document */
export interface LookFor {
  shared: readonly SharedValue[]
  /** The places of this document the person left as they are */
  kept: readonly StoredKeptPlace[]
  /** Its cells that shared values are linked to: a linked cell is never a place */
  linked: readonly { sheet: string; cell: string }[]
  /**
   * Looks at the letters put together (NFC), however the document has them. What is found then
   * is told, but stands at no place of the document: nothing can be changed by it
   */
  composed?: true
}

// ────────────────────────────────────────────────────────────
// Reading
// ────────────────────────────────────────────────────────────

/** One place of a document that holds a value of a shared item, the current or an old one */
export interface LookPlace {
  sharedId: string
  /** The value of the item it holds: what `kept` in `bundle.json` remembers */
  held: string | number
  current: boolean
  where: PlaceWhere
  /** What stands around it in its paragraph, cut to `CONTEXT_CHARS` when that is long */
  before: string
  was: string
  after: string
  /** What takes its place; '' when it holds the current value */
  now: string
  tier: PlaceTier
  reason?: CheckReason
  others?: string[]
  /** Set: it is shown to the person and never changed */
  manual?: ManualReason
  /** The person left it as it is, and neither the shared value nor the paragraph changed since */
  kept: boolean
  /** First 16 hex digits of the SHA-256 of its paragraph */
  text: string
  /** The change that writes `now`; absent for a current or a manual place */
  edit?: { text: TextEdit } | { typed: TypedEdit }
}

/** A text that may be an old value in a notation the app does not know */
export interface LookNear {
  sharedId: string
  where: PlaceWhere
  before: string
  text: string
  after: string
}

/** What one reading of a document says about the shared content */
export interface DocumentLook {
  version: FileVersion
  /** SHA-256 of the bytes, hex */
  hash: string
  tracked: boolean
  /** It holds a mark that hides something from AIs, or nobody can say that it holds none */
  hides: boolean
  /** In the order of the document */
  places: LookPlace[]
  near: LookNear[]
  /** Paragraphs of `LookFor.kept` that it does not have, as `StoredKeptPlace.text` names them */
  keptGone: string[]
}

export type LookResult =
  | { status: 'ok'; look: DocumentLook }
  | {
      status: 'refused'
      why: DocumentRefusal
      /** Null when the file could not even be looked up */
      version: FileVersion | null
      /** `damaged`, and there is a mark in it that hides something from AIs all the same */
      hides?: true
    }

/** A date, time or amount one document holds, for the suggestions */
export interface ValueInDocument {
  kind: Exclude<SharedKind, 'text'>
  /** null: a date without a year (`monthDay` says which day) */
  value: string | number | null
  monthDay?: string
  /** 0 (Sunday) to 6, when one is written beside it */
  weekday?: number
  currency?: string
  /** How often this document holds it so */
  places: number
  /** What people call it here, with how often: the words before it, the first cell of its row */
  names: { name: string; count: number }[]
  /** The first sentence that holds it */
  example: { before: string; hit: string; after: string }
}

export interface DocumentValues {
  version: FileVersion
  values: ValueInDocument[]
  /** The longer lines of the document, hashed: tells a copy of another document */
  lines: string[]
}

export type ValuesResult =
  | { status: 'ok'; found: DocumentValues }
  | { status: 'refused'; why: DocumentRefusal; version: FileVersion | null }

/** What a person changed in a document since it was last looked at this way */
export type CompareResult =
  | ({ status: 'ok' } & Compared)
  | { status: 'refused'; why: DocumentRefusal; version: FileVersion | null }

/** What a linked cell holds now. `cell` differs from the one asked for when rows moved */
export type CellReading =
  | {
      status: 'ok'
      cell: string
      label: string
      kind: 'date' | 'time' | 'amount'
      value: string | number
      /** `HH:MM` of a cell that holds a date and a time; `kind` is `date` then */
      time?: string
    }
  | { status: 'lost' | 'empty' | 'not-a-number' }

// ────────────────────────────────────────────────────────────
// Changing
// ────────────────────────────────────────────────────────────

/** One changed place, as the record of an alignment keeps it */
export interface ChangedPlace {
  sharedId: string
  where: PlaceWhere
  before: string
  was: string
  now: string
  after: string
  /** How an editor finds it again */
  mark: AlignMark
}

export interface RewriteRequest {
  /** The bytes the places were found in; other bytes are refused */
  hash: string
  /** Places of a look of these bytes, none of them current, manual or rivals of each other */
  places: readonly LookPlace[]
}

export type RewriteResult =
  | {
      status: 'ok'
      before: Uint8Array
      after: Uint8Array
      afterHash: string
      /** In the order of the request */
      changed: ChangedPlace[]
      /** The paragraphs that read differently now, as `LookPlace.text` names them */
      moved: { from: string; to: string }[]
    }
  | { status: 'changed-since' }
  /** The new bytes did not pass a check of their own; `why` is for the log */
  | { status: 'check-failed'; why: string }
  | { status: 'refused'; why: DocumentRefusal }

/**
 * Everything that opens a document. Nothing here decides whether it may be opened: a caller
 * asks only for documents of a project that are on this PC, and `rewrite` writes nothing.
 */
export interface BundleReader {
  /** Answers from memory while neither the file nor `what` changed */
  look(document: BundleDocument, what: LookFor): Promise<LookResult>
  /** Every date, time and amount it holds */
  values(document: BundleDocument): Promise<ValuesResult>
  /** What it holds of the shared content now, and which values were changed since `before` */
  compare(document: BundleDocument, what: CompareWith): Promise<CompareResult>
  /** The cells of a workbook that hold one of these amounts */
  amountCells(
    document: BundleDocument,
    amounts: readonly number[],
  ): Promise<{ value: number; sheet: string; cell: string; label: string }[]>
  /** One answer per link, in order; null when the workbook cannot be read */
  readCells(
    document: BundleDocument,
    cells: readonly { sheet: string; cell: string; label: string }[],
  ): Promise<CellReading[] | null>
  /** Which of these texts hold an old value in a place that would be `sure` */
  holdOld(texts: readonly string[], shared: readonly SharedValue[]): Promise<boolean[]>
  /** The bytes with the places changed, made and checked in memory */
  rewrite(document: BundleDocument, request: RewriteRequest): Promise<RewriteResult>
  /** SHA-256 of the file as it is now; null when it cannot be read */
  hashOf(path: string): Promise<string | null>
  close(): void
}

/** Characters of a paragraph shown on each side of a place when the paragraph is long */
export const CONTEXT_CHARS = 40
