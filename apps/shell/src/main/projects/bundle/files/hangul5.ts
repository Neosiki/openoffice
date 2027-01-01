/**
 * Hangul files in the binary form (.hwp, HWP 5): every paragraph with text in it, and new
 * bytes with only the named characters changed. The Hangul engine is not involved.
 *
 * A section is a list of records. The characters of a paragraph are in one of them, and
 * what counts positions in it (character shapes, marked ranges, the length in the header)
 * in others beside it, which follow the change. A character below 32 is a control: most
 * take eight code units, and all of them stay in place.
 */
import { DOC_INFO, rewriteStreams } from '../../../../../../hwp/src/main/hwp5-file'
import {
  openBinary,
  StreamReader,
  storedStream,
  TRACKED_CHANGE,
  TRACKING,
  type BinaryFile,
  type RecordStream,
} from './hangul5-file'
import { changedPreview } from './hangul-preview'
import { SectionText, type HangulPieces } from './hangul5-text'
import { changedSections, sameButText } from './hangul5-write'
import { editHangulX, readHangulX } from './hangul-x'
import { checkTexts, type FileText, type Parts, type PieceChanges } from './parts'
import { changeUnits, readWith } from './text-file'
import type { DocumentText, OpenRefusal, TextEdit, TypedEdit } from './types'
import { UnitList, unitSource } from './unit-list'
import type { Piece } from './units'

export const PREVIEW = '/PrvText'

/** the flag of a document that records what is changed in it */
const RECORDS_CHANGES = 1

export interface BinaryText extends FileText, HangulPieces {
  file: BinaryFile
  sections: RecordStream[]
}

/** Whether the document information says that changes are recorded, or keeps a record of one */
function tracksChanges({ data, records }: RecordStream): boolean {
  return records.some(
    ({ tag, body, end }) =>
      tag === TRACKED_CHANGE ||
      (tag === TRACKING && end - body >= 4 && (data.readUInt32LE(body) & RECORDS_CHANGES) !== 0),
  )
}

export function readBinary(bytes: Uint8Array): BinaryText {
  const file = openBinary(bytes)
  const reader = new StreamReader(file.opened)
  const list = new UnitList()
  const pieces: HangulPieces = { paragraphs: new Map(), cells: [], shown: [] }
  const tracked = file.tracked || tracksChanges(reader.stream(DOC_INFO))
  const sections = Array.from({ length: file.sections }, (_, n) => reader.section(n))
  for (const section of sections) new SectionText(section, list, pieces).read()
  const sources = list.done()
  if (file.hasSecondBody) {
    for (const { unit } of sources) {
      unit.editable = false
      unit.manual ??= 'format'
    }
  }
  return { file, sections, sources, tracked, ...pieces }
}

/**
 * The preview after these changes; null when it stays as it is. It is the same text the
 * zipped form of the format has, laid beside the pieces in the order the document is read.
 */
export function preview({ file, shown }: BinaryText, changes: PieceChanges): Buffer | null {
  const stored = storedStream(file.opened, PREVIEW)
  if (!stored) return null
  const now = new Map<Piece, NonNullable<ReturnType<PieceChanges['get']>>>()
  const inOrder = shown.map((piece, start): Piece => {
    const own = changes.get(piece)
    const again = { ...piece, part: PREVIEW, start }
    if (own) now.set(again, own)
    return again
  })
  // all that the function asks of the file is this one entry
  const holder = { zip: { get: () => ({ read: () => stored }) } } as unknown as Parts
  const [changed] = changedPreview(
    holder,
    [unitSource(inOrder, { where: { area: 'body' } })],
    now,
  ).values()
  return changed ? Buffer.from(changed) : null
}

function editBinary(bytes: Uint8Array, edits: readonly TextEdit[]): Uint8Array {
  const before = readBinary(bytes)
  const { changes, wanted } = changeUnits(before.sources, edits)
  const streams = changedSections(changes, before.paragraphs)
  if (streams.size === 0) return bytes
  const shown = preview(before, changes)
  if (shown) streams.set(PREVIEW, shown)
  // the container is read back there: every stream not named here is the same to the byte
  const written = rewriteStreams(before.file.opened, streams, new Set([PREVIEW]))
  if (!written) throw new Error('the new file could not be written')
  const after = readBinary(written)
  if (
    after.sections.length !== before.sections.length ||
    !before.sections.every((section, n) => sameButText(section, after.sections[n]!))
  ) {
    throw new Error('more than text changed')
  }
  checkTexts({ was: before.sources, now: after.sources, wanted })
  return new Uint8Array(written)
}

export const isZip = (bytes: Uint8Array) =>
  bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 3 && bytes[3] === 4

/** A file of the zipped form under this name is read as what it is */
export function readHangul5(bytes: Uint8Array): DocumentText | { refused: OpenRefusal } {
  return isZip(bytes) ? readHangulX(bytes) : readWith(bytes, readBinary)
}

/** Throws when an edit cannot be made or the new bytes do not pass the checks */
export function editHangul5(
  bytes: Uint8Array,
  edits: readonly TextEdit[],
  typed: readonly TypedEdit[],
): Uint8Array {
  if (isZip(bytes)) return editHangulX(bytes, edits, typed)
  if (typed.length > 0) throw new Error('a Hangul document has no typed cells')
  return editBinary(bytes, edits)
}
