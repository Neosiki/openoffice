/**
 * What the files that are not an office zip share: reading with a refusal for whatever is
 * wrong, and finding what the pieces of a file change to for a set of edits.
 */
import { createHash } from 'node:crypto'
import { changedText, editsByUnit, type FileText } from './parts'
import type { DocumentText, OpenRefusal, TextEdit } from './types'
import { placeEdits, type Piece, type UnitSource } from './units'
import type { CharChange } from './xml-text'
import { FileRefusal, MAX_FILE_BYTES } from './zip'

/** Reads a file; whatever is wrong with it comes back as a refusal */
export function readWith(
  bytes: Uint8Array,
  read: (bytes: Uint8Array) => FileText,
): DocumentText | { refused: OpenRefusal } {
  try {
    const { sources, tracked } = read(bytes)
    return {
      hash: createHash('sha256').update(bytes).digest('hex'),
      units: sources.map(({ unit }) => unit),
      tracked,
    }
  } catch (error) {
    return { refused: error instanceof FileRefusal ? error.reason : 'damaged' }
  }
}

/** A text with the edits applied to it */
export function editedText(
  text: string,
  edits: readonly Pick<TextEdit, 'start' | 'end' | 'text'>[],
): string {
  const chunks: string[] = []
  let at = 0
  for (const edit of [...edits].sort((a, b) => a.start - b.start || a.end - b.end)) {
    chunks.push(text.slice(at, edit.start), edit.text)
    at = edit.end
  }
  return [...chunks, text.slice(at)].join('')
}

/** Whether a unit reads as wanted; a tab or line break inside a replaced value stays */
export const readsAs = (text: string, wanted: string) =>
  text.replace(/\s+/g, '') === wanted.replace(/\s+/g, '')

export interface UnitChanges {
  changes: Map<Piece, readonly CharChange[]>
  /** what each changed unit has to read as afterwards */
  wanted: Map<UnitSource, string>
}

/** What the pieces of the units and of their copies change to. Throws when an edit has no place. */
export function changeUnits(
  sources: readonly UnitSource[],
  edits: readonly TextEdit[],
): UnitChanges {
  const changes = new Map<Piece, readonly CharChange[]>()
  const wanted = new Map<UnitSource, string>()
  for (const [source, own] of editsByUnit(sources, edits)) {
    for (const runs of [source.runs, ...source.copies]) {
      for (const [piece, mine] of placeEdits(runs, own)) changes.set(piece, mine)
    }
    const text = changedText(source.runs, changes)
    if (!readsAs(text, editedText(source.unit.text, own))) {
      throw new Error('the new text does not fit')
    }
    wanted.set(source, text)
  }
  return { changes, wanted }
}

export interface Splice {
  start: number
  end: number
  text: string
}

/** Puts texts into a source at their places, which must not overlap */
export function spliced(source: string, splices: readonly Splice[]): string {
  const inOrder = [...splices].sort((a, b) => a.start - b.start)
  if (inOrder.some(({ start }, n) => n > 0 && start < inOrder[n - 1]!.end)) {
    throw new Error('two changes of one place')
  }
  return editedText(source, inOrder)
}

/** A text file, and the way back to bytes; without `encode` it is only read */
export interface DecodedText {
  /** without the byte order mark */
  text: string
  encode?(text: string): Uint8Array
}

const UTF8_MARK = Buffer.from([0xef, 0xbb, 0xbf])

/** Reads the bytes of a text file in the encoding they are in. Only UTF-8 is written again. */
export function decodeText(bytes: Uint8Array): DecodedText {
  if (bytes.length > MAX_FILE_BYTES) throw new FileRefusal('too-large', `${bytes.length} bytes`)
  const [first, second] = bytes
  if (first === 0xff && second === 0xfe) return { text: new TextDecoder('utf-16le').decode(bytes) }
  if (first === 0xfe && second === 0xff) return { text: new TextDecoder('utf-16be').decode(bytes) }
  const isMarked = UTF8_MARK.every((byte, at) => bytes[at] === byte)
  try {
    return {
      text: new TextDecoder('utf-8', { fatal: true }).decode(bytes),
      encode: (text) => Buffer.concat([isMarked ? UTF8_MARK : Buffer.alloc(0), Buffer.from(text)]),
    }
  } catch {
    // this decoder reads the larger set of Korean Windows, CP949
    return { text: new TextDecoder('euc-kr').decode(bytes) }
  }
}

/** The units of a file that is not UTF-8: a place in it is shown, never changed */
export function notWritable(sources: readonly UnitSource[]): void {
  for (const { unit } of sources) {
    unit.editable = false
    unit.manual ??= 'encoding'
  }
}
