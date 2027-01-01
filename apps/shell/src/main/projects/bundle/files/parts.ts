/**
 * The parts of an office file held in memory: read as text when they are asked for, and
 * written back with only the characters changed that a set of edits names.
 */
import { createHash } from 'node:crypto'
import type { DocumentText, OpenRefusal, TextEdit } from './types'
import { hasText } from './unit-list'
import { placeEdits, textOf, type Piece, type Run, type Span, type UnitSource } from './units'
import {
  decodePart,
  rawOffsets,
  readChars,
  sameMarkup,
  writeChars,
  type CharChange,
  type PartText,
} from './xml-text'
import { FileRefusal, openZip, replaceEntries, type ZipFile } from './zip'

/**
 * How much text the parts of one file may hold together. The zip limits allow far more
 * than this, but a part is read whole, and the units made of it take several times its size.
 */
export const MAX_TEXT_BYTES = 256 * 1024 * 1024

/** The order of names with numbers in them: section2 before section10 */
export const byNumber = new Intl.Collator('en', { numeric: true }).compare

export class Parts {
  readonly zip: ZipFile
  private readonly texts = new Map<string, PartText>()
  private read = 0

  constructor(readonly bytes: Uint8Array) {
    this.zip = openZip(bytes)
  }

  get names(): string[] {
    return this.zip.entries.map((entry) => entry.name)
  }

  has(name: string): boolean {
    return this.zip.get(name) !== undefined
  }

  /** The text of a part; throws when the file has none of this name, or it is not XML text */
  text(name: string): PartText {
    let text = this.texts.get(name)
    if (!text) {
      const entry = this.zip.get(name)
      if (!entry) throw new FileRefusal('damaged', `no part ${name}`)
      const bytes = entry.read()
      this.read += bytes.length
      if (this.read > MAX_TEXT_BYTES) throw new FileRefusal('too-large', 'too much text')
      text = decodePart(bytes)
      this.texts.set(name, text)
    }
    return text
  }

  xml(name: string): string {
    return this.text(name).xml
  }
}

/** The runs that hold the characters `from`..`to` of what these read as, cut where needed */
export function cutRuns(parts: Parts, runs: readonly Run[], from: number, to: number): Run[] {
  const out: Run[] = []
  let at = 0
  for (const run of runs) {
    const length = ('fixed' in run ? run.fixed : run.text).length
    const first = Math.max(from - at, 0)
    const last = Math.min(to - at, length)
    at += length
    if (first >= last) continue
    if ('fixed' in run || (first === 0 && last === length)) {
      out.push(run)
      continue
    }
    const raw = parts.xml(run.part).slice(run.start, run.end)
    const [start = 0, end = 0] = rawOffsets(raw, [first, last], run.style)
    out.push({
      ...run,
      start: run.start + start,
      end: run.start + end,
      text: readChars(raw.slice(start, end), run.style),
      bareStart: run.bareStart && first === 0,
      bareEnd: run.bareEnd && last === length,
    })
  }
  return out
}

/** What a reader finds in a file */
export interface FileText {
  sources: UnitSource[]
  tracked: boolean
}

/** What the pieces of a file change to */
export type PieceChanges = ReadonlyMap<Piece, readonly CharChange[]>

/** A kind of file whose units are characters in its parts */
export interface TextFormat<File extends Parts> {
  open(bytes: Uint8Array): File
  read(file: File): FileText
  /** entries that repeat some of the text apart from the units, such as a preview, given whole */
  follow?(
    file: File,
    sources: readonly UnitSource[],
    changes: PieceChanges,
  ): ReadonlyMap<string, Uint8Array>
  /** whether a changed part is the same but for its text; every tag, when not given */
  sameButText?(name: string, was: string, now: string): boolean
}

/** Reads a file; whatever is wrong with it comes back as a refusal */
export function readFile<File extends Parts>(
  bytes: Uint8Array,
  { open, read }: Pick<TextFormat<File>, 'open' | 'read'>,
): DocumentText | { refused: OpenRefusal } {
  try {
    const { sources, tracked } = read(open(bytes))
    return {
      hash: createHash('sha256').update(bytes).digest('hex'),
      units: sources.map(({ unit }) => unit),
      tracked,
    }
  } catch (error) {
    return { refused: error instanceof FileRefusal ? error.reason : 'damaged' }
  }
}

/** Splices of the parts of a file, gathered and then written at once */
export class PartEdits {
  private readonly splices = new Map<string, { start: number; end: number; text: string }[]>()
  private readonly dropped = new Set<string>()
  private readonly changed = new Map<Piece, readonly CharChange[]>()

  constructor(private readonly parts: Parts) {}

  get changes(): PieceChanges {
    return this.changed
  }

  splice(span: Span, text: string): void {
    const splices = this.splices.get(span.part)
    if (splices) splices.push({ start: span.start, end: span.end, text })
    else this.splices.set(span.part, [{ start: span.start, end: span.end, text }])
  }

  /** Takes something out. Two units can stand in one paragraph and drop the same. */
  drop(span: Span): void {
    const place = `${span.start} ${span.part}`
    if (this.dropped.has(place)) return
    this.dropped.add(place)
    this.splice(span, '')
  }

  /** Writes new characters into a piece; the rest of it stays as it is written */
  change(piece: Piece, changes: readonly CharChange[]): void {
    const raw = this.parts.xml(piece.part).slice(piece.start, piece.end)
    this.splice(piece, writeChars(raw, changes, piece.style))
    this.changed.set(piece, changes)
  }

  /** The new text of every part that has a splice */
  xml(): Map<string, string> {
    const out = new Map<string, string>()
    for (const [name, splices] of this.splices) {
      const xml = this.parts.xml(name)
      const chunks: string[] = []
      let at = 0
      for (const { start, end, text } of splices.sort(
        (a, b) => a.start - b.start || a.end - b.end,
      )) {
        if (start < at) throw new Error(`two changes of one place in ${name}`)
        chunks.push(xml.slice(at, start), text)
        at = end
      }
      chunks.push(xml.slice(at))
      out.set(name, chunks.join(''))
    }
    return out
  }

  contents(): Map<string, Uint8Array> {
    return new Map([...this.xml()].map(([name, xml]) => [name, this.parts.text(name).encode(xml)]))
  }
}

/** Edits by the unit they belong to. Throws for a unit that is not there or must not change. */
export function editsByUnit<T extends { unitId: string }>(
  sources: readonly UnitSource[],
  edits: readonly T[],
): Map<UnitSource, T[]> {
  const byId = new Map(sources.map((source) => [source.unit.id, source]))
  const out = new Map<UnitSource, T[]>()
  for (const edit of edits) {
    const source = byId.get(edit.unitId)
    if (!source) throw new Error(`no unit ${edit.unitId}`)
    if (!source.unit.editable) throw new Error(`unit ${edit.unitId} is not to be changed`)
    const own = out.get(source)
    if (own) own.push(edit)
    else out.set(source, [edit])
  }
  return out
}

/** What runs read as once their pieces have changed */
export function changedText(runs: readonly Run[], changes: PieceChanges): string {
  return textOf(
    runs.map((run) => {
      const own = 'fixed' in run ? undefined : changes.get(run)
      if (!own || 'fixed' in run) return run
      let text = ''
      let at = 0
      for (const { from, to, text: put } of own) {
        text += run.text.slice(at, from) + put
        at = to
      }
      return { fixed: text + run.text.slice(at) }
    }),
  )
}

/** Writes the edits into every place that repeats the text of a unit */
export function writeCopies(
  parts: PartEdits,
  { copies }: UnitSource,
  edits: readonly TextEdit[],
  done = new Set<Piece>(),
): void {
  for (const copy of copies) {
    for (const [piece, own] of placeEdits(copy, edits)) {
      // two versions of a paragraph share the pieces outside of what they write twice
      if (!done.has(piece)) parts.change(piece, own)
      done.add(piece)
    }
  }
}

const withoutSpaces = (text: string) => text.replace(/\s+/g, '')

/**
 * Changes a unit and every copy of it. Gives back what it reads as afterwards: the edits
 * applied to its text, except that a tab or line break inside a replaced value stays.
 */
export function changeUnit(
  parts: PartEdits,
  source: UnitSource,
  edits: readonly TextEdit[],
): string {
  const changes = placeEdits(source.runs, edits)
  for (const [piece, own] of changes) parts.change(piece, own)
  writeCopies(parts, source, edits, new Set(changes.keys()))
  for (const span of source.stale) parts.drop(span)

  const text = changedText(source.runs, changes)
  let wanted = source.unit.text
  for (const { start, end, text: put } of [...edits].sort((a, b) => b.start - a.start)) {
    wanted = wanted.slice(0, start) + put + wanted.slice(end)
  }
  if (withoutSpaces(text) !== withoutSpaces(wanted)) throw new Error('the new text does not fit')
  return text
}

export interface WrittenCheck {
  /** the units of the new file, read again */
  now: readonly UnitSource[]
  /** what each of the old units has to read as */
  wanted: ReadonlyMap<UnitSource, string>
  was: readonly UnitSource[]
}

/** Every unit reads as wanted, and no other text changed, came or went */
export function checkTexts({ was, now, wanted }: WrittenCheck): void {
  const texts = was
    .map((source) => ({ source, text: wanted.get(source) ?? source.unit.text }))
    .filter(({ text }) => hasText(text))
  if (texts.length !== now.length) throw new Error('the new file has other units')
  texts.forEach(({ source, text }, n) => {
    const { unit } = now[n]!
    if (unit.text !== text || unit.manual !== source.unit.manual) {
      throw new Error(`unit ${source.unit.id} does not read as wanted`)
    }
  })
}

/**
 * The new archive holds the same entries in the same order, the ones that were not to
 * change have the same stored bytes, and the changed ones pass `same`. `whole`: entries
 * that were written as a whole.
 */
export function checkParts(
  before: Parts,
  after: Parts,
  changed: ReadonlySet<string>,
  same: (name: string, was: string, now: string) => boolean = (_name, was, now) =>
    sameMarkup(was, now),
  whole: ReadonlyMap<string, Uint8Array> = new Map(),
): void {
  const was = before.zip.entries
  const now = after.zip.entries
  if (was.length !== now.length) throw new Error('the new file has other entries')
  was.forEach((entry, n) => {
    const other = now[n]!
    if (entry.name !== other.name) throw new Error('the new file has other entries')
    if (whole.has(entry.name)) return
    const kept = changed.has(entry.name)
      ? same(entry.name, before.xml(entry.name), after.xml(entry.name))
      : Buffer.compare(entry.stored, other.stored) === 0
    if (!kept) throw new Error(`more than text changed in ${entry.name}`)
  })
}

/** Changes a file and checks the new bytes; throws when an edit cannot be made or a check fails */
export function editFile<File extends Parts>(
  bytes: Uint8Array,
  edits: readonly TextEdit[],
  format: TextFormat<File>,
): Uint8Array {
  const before = format.open(bytes)
  const { sources } = format.read(before)
  const parts = new PartEdits(before)
  const wanted = new Map<UnitSource, string>()
  for (const [source, own] of editsByUnit(sources, edits)) {
    wanted.set(source, changeUnit(parts, source, own))
  }
  const contents = parts.contents()
  const whole = format.follow?.(before, sources, parts.changes) ?? new Map<string, Uint8Array>()
  const written = replaceEntries(bytes, new Map([...contents, ...whole]))
  const after = format.open(written)
  checkParts(before, after, new Set(contents.keys()), format.sameButText, whole)
  checkTexts({ was: sources, now: format.read(after).sources, wanted })
  return written
}
