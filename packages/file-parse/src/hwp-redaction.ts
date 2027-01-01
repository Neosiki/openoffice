import type { HwpDocument } from '@rhwp/core'
import { readHidingMemoLabel } from '@genoffice/agent-core/hiding-memo'
import { placeholderSource } from '@genoffice/agent-core/redact-core'
import { RedactionMarkError } from './redaction-error'

/**
 * Hidden spans of a Hangul document, read as another file's material.
 *
 * The mark is a memo whose text is `[<prefix>] <label>` (recognised by
 * @genoffice/agent-core/hiding-memo, every screen language's prefix); its
 * anchor is the hidden span. The engine lists each memo with the paragraph it
 * sits in, the path to a table cell or text box inside that paragraph, and the
 * character range of the anchor.
 *
 * Every hiding memo has to be placed exactly: a list that cannot be read, a
 * place the reader does not know (header, footer, notes), a range that does
 * not fit its paragraph, or a memo spanning paragraphs (the engine gives no
 * range for it) throws, and the document is not read. Ordinary memos are left
 * as they are.
 */

/** One memo as the engine lists it. */
export interface HwpListedMemo {
  id?: number
  index?: number
  author?: string
  date?: string | null
  text?: string
  place?: string
  sectionIndex?: number | null
  paraIndex?: number | null
  startCharIdx?: number | null
  endCharIdx?: number | null
  path?: Array<{
    type: string
    controlIndex?: number
    cellIndex?: number
    paraIndex?: number
  }> | null
  page?: number
}

/** One step from a body paragraph into a table cell or text box, as the ...ByPath calls take it. */
export interface HwpCellStep {
  controlIndex: number
  cellIndex: number
  cellParaIndex: number
}

/** One hidden span, placed. */
export interface HwpHiddenRange {
  label: string
  section: number
  /** the body paragraph the span, or the control holding it, sits in */
  paragraph: number
  /** null for the body paragraph itself, else the way into a cell or text box paragraph */
  path: HwpCellStep[] | null
  start: number
  end: number
  /** the hidden words as the engine reads them */
  text: string
}

/** The document's memos. A list that cannot be read is refused rather than read as empty. */
export function hwpMemoListOf(doc: HwpDocument): HwpListedMemo[] {
  let listed: unknown
  try {
    listed = JSON.parse(doc.getMemoList())
  } catch {
    throw new RedactionMarkError('the memo list cannot be read')
  }
  if (!Array.isArray(listed)) throw new RedactionMarkError('the memo list cannot be read')
  return listed as HwpListedMemo[]
}

const isIndex = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0

function stepsOf(path: HwpListedMemo['path']): HwpCellStep[] | null {
  if (!Array.isArray(path) || path.length === 0) return null
  const steps: HwpCellStep[] = []
  for (const step of path) {
    const cellIndex = step.type === 'textbox' ? 0 : step.type === 'cell' ? step.cellIndex : -1
    if (!isIndex(step.controlIndex) || !isIndex(cellIndex) || !isIndex(step.paraIndex)) return null
    steps.push({ controlIndex: step.controlIndex, cellIndex, cellParaIndex: step.paraIndex })
  }
  return steps
}

const unplaced = () => new RedactionMarkError('a hiding memo cannot be placed in the text')

/** Where one hiding memo's anchor is, checked against the document. */
function placeOf(doc: HwpDocument, memo: HwpListedMemo, label: string): HwpHiddenRange {
  const section = memo.sectionIndex
  const paragraph = memo.paraIndex
  const start = memo.startCharIdx
  const end = memo.endCharIdx
  if (!isIndex(section) || !isIndex(paragraph) || !isIndex(start) || !isIndex(end)) throw unplaced()
  if (start >= end) throw unplaced()
  try {
    if (section >= doc.getSectionCount() || paragraph >= doc.getParagraphCount(section)) {
      throw unplaced()
    }
    if (memo.place === 'body' && (memo.path === null || memo.path === undefined)) {
      if (end > doc.getParagraphLength(section, paragraph)) throw unplaced()
      const text = doc.getTextRange(section, paragraph, start, end - start)
      return { label, section, paragraph, path: null, start, end, text }
    }
    const path = memo.place === 'tableCell' || memo.place === 'textBox' ? stepsOf(memo.path) : null
    if (!path) throw unplaced()
    const json = JSON.stringify(path)
    if (end > doc.getCellParagraphLengthByPath(section, paragraph, json)) throw unplaced()
    const text = doc.getTextInCellByPath(section, paragraph, json, start, end - start)
    return { label, section, paragraph, path, start, end, text }
  } catch (thrown) {
    if (thrown instanceof RedactionMarkError) throw thrown
    throw unplaced()
  }
}

/** Every hiding memo of the list, placed; throws when one cannot be. */
export function hwpHiddenRangesOf(
  doc: HwpDocument,
  memos: readonly HwpListedMemo[],
): HwpHiddenRange[] {
  const out: HwpHiddenRange[] = []
  for (const memo of memos) {
    const label = readHidingMemoLabel(String(memo.text ?? ''))
    if (label !== null) out.push(placeOf(doc, memo, label))
  }
  return out
}

/** One paragraph, read and changed through the engine at its own character offsets. */
interface ParagraphText {
  length(): number
  read(offset: number, count: number): string
  remove(offset: number, count: number): void
  insert(offset: number, text: string): void
}

function paragraphTextOf(doc: HwpDocument, range: HwpHiddenRange): ParagraphText {
  const { section, paragraph } = range
  if (!range.path) {
    return {
      length: () => doc.getParagraphLength(section, paragraph),
      read: (offset, count) => doc.getTextRange(section, paragraph, offset, count),
      remove: (offset, count) => void doc.deleteText(section, paragraph, offset, count),
      insert: (offset, text) => void doc.insertText(section, paragraph, offset, text),
    }
  }
  const path = JSON.stringify(range.path)
  return {
    length: () => doc.getCellParagraphLengthByPath(section, paragraph, path),
    read: (offset, count) => doc.getTextInCellByPath(section, paragraph, path, offset, count),
    remove: (offset, count) =>
      void doc.deleteTextInCellByPath(section, paragraph, path, offset, count),
    insert: (offset, text) =>
      void doc.insertTextInCellByPath(section, paragraph, path, offset, text),
  }
}

/** The ranges of one paragraph in order; overlapping ones are one, under the first label. */
function mergedRanges(ranges: readonly HwpHiddenRange[]): HwpHiddenRange[] {
  const merged: HwpHiddenRange[] = []
  for (const range of [...ranges].sort((a, b) => a.start - b.start)) {
    const last = merged[merged.length - 1]
    if (last && range.start < last.end) last.end = Math.max(last.end, range.end)
    else merged.push({ ...range })
  }
  return merged
}

/**
 * Puts the label in the place of every hidden span, in the opened document (a
 * copy of the file's bytes, never saved). Everything read from it afterwards has
 * the label however the engine writes the paragraph out: its plain-text export
 * breaks a line where a note is anchored, and a hidden word with a note inside
 * it is then on two lines, where no search finds it. A paragraph that does not
 * read as expected afterwards fails the read.
 */
export function concealInDocument(doc: HwpDocument, ranges: readonly HwpHiddenRange[]): void {
  if (ranges.length === 0) return
  const paragraphs = new Map<string, HwpHiddenRange[]>()
  for (const range of ranges) {
    const key = `${range.section}:${range.paragraph}:${JSON.stringify(range.path)}`
    const own = paragraphs.get(key)
    if (own) own.push(range)
    else paragraphs.set(key, [range])
  }
  // emptying a memo's anchor removes the memo, and the controls after it in that
  // paragraph move up: what is inside a paragraph's controls goes first
  const depth = (own: HwpHiddenRange[]) => own[0]!.path?.length ?? 0
  const inwardFirst = [...paragraphs.values()].sort((a, b) => depth(b) - depth(a))
  try {
    // or the engine lays the pages out again after every change; nobody looks at
    // the pages of this copy, so the batch is not closed
    doc.beginBatch()
    for (const own of inwardFirst) {
      const text = paragraphTextOf(doc, own[0]!)
      const spans = mergedRanges(own)
      let expected = ''
      let cursor = 0
      for (const span of spans) {
        if (span.start > cursor) expected += text.read(cursor, span.start - cursor)
        expected += placeholderSource(span.label)
        cursor = span.end
      }
      const length = text.length()
      if (length > cursor) expected += text.read(cursor, length - cursor)
      for (const span of spans.reverse()) {
        text.remove(span.start, span.end - span.start)
        text.insert(span.start, placeholderSource(span.label))
      }
      if (text.read(0, text.length()) !== expected) throw unplaced()
    }
  } catch (thrown) {
    if (thrown instanceof RedactionMarkError) throw thrown
    throw unplaced()
  }
}

const normalize = (text: string) => text.replace(/\s+/g, ' ').trim()
const MARKER = /\{\{[^{}]*\}\}/g

/**
 * What hides the hidden words where they stand a second time, unmarked, in text
 * the walk did not produce: the lines the engine's plain-text export carries
 * that no walked paragraph accounts for (a text box, a table inside a cell, a
 * paragraph with a note or an empty fill-in field in it). Every occurrence of a
 * hidden piece is replaced, more than the editor hides but never less, and a
 * piece that still shows (spaced differently, split across lines) fails the read.
 */
export function concealerOf(ranges: readonly HwpHiddenRange[]): (line: string) => string {
  const pieces = new Map<string, string>()
  for (const range of ranges) {
    for (const part of range.text.split(/[\r\n\t]+/)) {
      for (const piece of [part.trim(), normalize(part)]) {
        if (piece && !pieces.has(piece)) pieces.set(piece, placeholderSource(range.label))
      }
    }
  }
  const ordered = [...pieces.keys()].sort((a, b) => b.length - a.length)
  if (ordered.length === 0) return (line) => line
  const pattern = new RegExp(
    ordered.map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'),
    'g',
  )
  return (line) => {
    const out = line.replace(pattern, (found) => pieces.get(found)!)
    const left = normalize(out.replace(MARKER, ' '))
    if (ordered.some((piece) => left.includes(normalize(piece)))) {
      throw new RedactionMarkError('hidden words show in a form that cannot be hidden')
    }
    return out
  }
}
