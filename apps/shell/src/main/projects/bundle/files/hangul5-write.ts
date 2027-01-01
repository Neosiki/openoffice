/**
 * Writing new characters into the paragraphs of a binary Hangul file, and checking that
 * nothing but them and what counts positions in them is different afterwards.
 */
import {
  PARA_CHAR_SHAPE,
  PARA_HEADER,
  PARA_LINE_SEG,
  PARA_RANGE_TAG,
  PARA_TEXT,
  packedRecord,
  treeOf,
  type RecordNode,
  type RecordStream,
} from './hangul5-file'
import { marksOf, type ParagraphRecord } from './hangul5-text'
import type { PieceChanges } from './parts'
import type { Piece } from './units'
import type { HwpRecord } from '../../../../../../hwp/src/main/hwp5-file'

/** Where the header of a paragraph has its counts; the top bit of the first is a flag */
export const COUNT_FLAG = 0x80000000
export const SHAPES_AT = 12
export const RANGES_AT = 14
export const LINES_AT = 16
export const COUNTS_END = 18

// eslint-disable-next-line no-control-regex -- the characters that are controls in this format
export const UNWRITABLE = /[\u0000-\u001f]/

/** New characters for a stretch of a paragraph, in positions of its text */
interface Change {
  from: number
  to: number
  text: string
  /** where the piece begins they are in: what is put in there belongs to it */
  pieceAt: number
}

/** Where a position of the old text is in the new one */
function moved(changes: readonly Change[], position: number): number {
  let by = 0
  for (const { from, to, text, pieceAt } of changes) {
    const isBefore = to < position || (to === position && (from < to || pieceAt < position))
    if (isBefore) by += text.length - (to - from)
    else if (from < position && position < to)
      return from + by + Math.min(text.length, position - from)
  }
  return position + by
}

export const childOf = (node: RecordNode, tag: number) =>
  node.children.find((child) => child.tag === tag)

/**
 * The records of a paragraph with its text changed: new content by the number of the
 * record, null for the stored lines, which every program works out anew when they are gone.
 */
function changedParagraph(
  { data }: RecordStream,
  node: RecordNode,
  changes: readonly Change[],
): Map<number, Buffer | null> {
  const out = new Map<number, Buffer | null>()
  const contentOf = ({ body, end }: HwpRecord) => Buffer.from(data.subarray(body, end))
  const text = childOf(node, PARA_TEXT)!
  const old = contentOf(text)
  const chunks: Buffer[] = []
  let at = 0
  for (const { from, to, text: put } of changes) {
    chunks.push(old.subarray(at * 2, from * 2), Buffer.from(put, 'utf16le'))
    at = to
  }
  const content = Buffer.concat([...chunks, old.subarray(at * 2)])
  out.set(text.index, content)

  const head = contentOf(node)
  if (head.length < COUNTS_END) throw new Error('a paragraph without its counts')
  const count = head.readUInt32LE(0)
  const length = (count & ~COUNT_FLAG) + (content.length - old.length) / 2
  head.writeUInt32LE(((count & COUNT_FLAG) | length) >>> 0, 0)

  const shapes = childOf(node, PARA_CHAR_SHAPE)
  if (shapes) {
    const was = contentOf(shapes)
    const kept: Buffer[] = []
    let gone = 0
    for (let entry = 0; entry + 8 <= was.length; entry += 8) {
      const own = Buffer.from(was.subarray(entry, entry + 8))
      const from = own.readUInt32LE(0)
      own.writeUInt32LE(moved(changes, from), 0)
      // a shape that has no characters left gives way to the next one
      const isEmptied = entry > 0 && was.readUInt32LE(entry - 8) !== from
      if (isEmptied && kept.at(-1)!.readUInt32LE(0) === own.readUInt32LE(0)) {
        kept.pop()
        gone++
      }
      kept.push(own)
    }
    out.set(shapes.index, Buffer.concat(kept))
    head.writeUInt16LE(head.readUInt16LE(SHAPES_AT) - gone, SHAPES_AT)
  }

  const ranges = childOf(node, PARA_RANGE_TAG)
  if (ranges) {
    const was = contentOf(ranges)
    const kept: Buffer[] = []
    let gone = 0
    for (let entry = 0; entry + 12 <= was.length; entry += 12) {
      const own = Buffer.from(was.subarray(entry, entry + 12))
      const [from, to] = [own.readUInt32LE(0), own.readUInt32LE(4)]
      own.writeUInt32LE(moved(changes, from), 0)
      own.writeUInt32LE(moved(changes, to), 4)
      if (from === to || own.readUInt32LE(0) < own.readUInt32LE(4)) kept.push(own)
      else gone++
    }
    out.set(ranges.index, kept.length > 0 ? Buffer.concat(kept) : null)
    head.writeUInt16LE(head.readUInt16LE(RANGES_AT) - gone, RANGES_AT)
  }

  const lines = childOf(node, PARA_LINE_SEG)
  if (lines) out.set(lines.index, null)
  head.writeUInt16LE(0, LINES_AT)
  out.set(node.index, head)
  return out
}

/** New content by the number of the record; null for a record that goes */
export type RecordContents = Map<number, Buffer | null>

/** What the records of the sections change to when the text of these pieces does */
export function changedRecords(
  changes: PieceChanges,
  paragraphs: ReadonlyMap<Piece, ParagraphRecord>,
): Map<RecordStream, RecordContents> {
  const byParagraph = new Map<RecordNode, { stream: RecordStream; changes: Change[] }>()
  for (const [piece, own] of changes) {
    const { stream, node } = paragraphs.get(piece)!
    const pieceAt = (piece.start - childOf(node, PARA_TEXT)!.body) / 2
    const known = byParagraph.get(node) ?? { stream, changes: [] }
    byParagraph.set(node, known)
    for (const { from, to, text } of own) {
      if (UNWRITABLE.test(text)) throw new Error('a character that cannot be written')
      known.changes.push({ from: pieceAt + from, to: pieceAt + to, text, pieceAt })
    }
  }
  const contents = new Map<RecordStream, RecordContents>()
  for (const [node, { stream, changes: own }] of byParagraph) {
    own.sort((a, b) => a.from - b.from || a.to - b.to)
    const known: RecordContents = contents.get(stream) ?? new Map()
    contents.set(stream, known)
    for (const [index, content] of changedParagraph(stream, node, own)) known.set(index, content)
  }
  return contents
}

/** New bytes for the sections that have a change in them, by their path */
export function changedSections(
  changes: PieceChanges,
  paragraphs: ReadonlyMap<Piece, ParagraphRecord>,
): Map<string, Buffer> {
  return new Map(
    [...changedRecords(changes, paragraphs)].map(([{ path, data, records }, own]) => {
      const chunks = records.map((record, n) => {
        const content = own.get(n)
        if (content === undefined) return data.subarray(record.start, record.end)
        return content === null ? Buffer.alloc(0) : packedRecord(record, content)
      })
      return [path, Buffer.concat(chunks)]
    }),
  )
}

/** The controls in a text, one after the other, without the plain characters between them */
const controlsOf = ({ data }: RecordStream, text: RecordNode) =>
  Buffer.concat(marksOf(data, text).map(({ at, end }) => data.subarray(at, end)))

/** The paragraphs are the same but for their plain text and what counts positions in it */
function sameParagraph(
  before: RecordStream,
  was: RecordNode,
  after: RecordStream,
  now: RecordNode,
): boolean {
  const head = before.data.subarray(was.body, was.end)
  const other = after.data.subarray(now.body, now.end)
  if (head.length !== other.length || head.length < COUNTS_END) return false
  const kept = [head, other].map((bytes) =>
    Buffer.concat([bytes.subarray(4, SHAPES_AT), bytes.subarray(COUNTS_END)]),
  )
  if (!kept[0]!.equals(kept[1]!)) return false
  if (head[3]! >> 7 !== other[3]! >> 7) return false
  const [text, next] = [childOf(was, PARA_TEXT), childOf(now, PARA_TEXT)]
  if (!text || !next || !controlsOf(before, text).equals(controlsOf(after, next))) return false
  const grown = (next.end - next.body - (text.end - text.body)) / 2
  const count = (bytes: Buffer) => bytes.readUInt32LE(0) & ~COUNT_FLAG
  if (count(other) !== count(head) + grown) return false
  const entries = (node: RecordNode, tag: number, size: number) => {
    const record = childOf(node, tag)
    return record ? (record.end - record.body) / size : 0
  }
  return (
    entries(now, PARA_LINE_SEG, 1) === 0 &&
    other.readUInt16LE(LINES_AT) === 0 &&
    other.readUInt16LE(SHAPES_AT) - head.readUInt16LE(SHAPES_AT) ===
      entries(now, PARA_CHAR_SHAPE, 8) - entries(was, PARA_CHAR_SHAPE, 8) &&
    other.readUInt16LE(RANGES_AT) - head.readUInt16LE(RANGES_AT) ===
      entries(now, PARA_RANGE_TAG, 12) - entries(was, PARA_RANGE_TAG, 12)
  )
}

/** What a changed paragraph may have different: its text, and the records that follow it */
const FOLLOWS = new Set([PARA_TEXT, PARA_CHAR_SHAPE, PARA_LINE_SEG, PARA_RANGE_TAG])

/** Whether two readings of a section differ in nothing but the text of paragraphs */
export function sameButText(before: RecordStream, after: RecordStream): boolean {
  const same = (was: readonly RecordNode[], now: readonly RecordNode[]): boolean =>
    was.length === now.length &&
    was.every((node, n) => {
      const other = now[n]!
      if (node.tag !== other.tag || node.level !== other.level) return false
      const isEqual = before.data
        .subarray(node.body, node.end)
        .equals(after.data.subarray(other.body, other.end))
      if (isEqual && same(node.children, other.children)) return true
      const others = ({ children }: RecordNode) => children.filter(({ tag }) => !FOLLOWS.has(tag))
      return (
        node.tag === PARA_HEADER &&
        sameParagraph(before, node, after, other) &&
        same(others(node), others(other))
      )
    })
  return same(treeOf(before.records), treeOf(after.records))
}
