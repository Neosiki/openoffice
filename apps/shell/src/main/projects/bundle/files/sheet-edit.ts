/**
 * Changing cells of a workbook: texts that several cells share, dates and numbers, and
 * the mark that makes Excel work the formulas out anew.
 */
import type { OfficeFile } from './ooxml'
import {
  changedText,
  changeUnit,
  checkParts,
  checkTexts,
  editsByUnit,
  PartEdits,
  writeCopies,
} from './parts'
import type { Workbook } from './sheet'
import { type CellSource, readSharedStrings, type SharedString } from './sheet-cells'
import { dayOf, readSerial, withDate } from './sheet-dates'
import type { TextEdit, TypedEdit } from './types'
import { placeEdits, type Piece, type UnitSource } from './units'
import { sameMarkup, scanXml, writeChars, type CharChange } from './xml-text'
import { replaceEntries } from './zip'

/** The cells of one shared text that all change the same way */
interface Group {
  edits: readonly TextEdit[]
  cells: CellSource[]
}

/** An entry of the shared list with some characters changed, as it is to be written */
function changedEntry(
  xml: string,
  string: SharedString,
  changes: ReadonlyMap<Piece, readonly CharChange[]>,
): string {
  const splices = [
    ...[...changes].map(([piece, own]) => ({
      ...piece,
      text: writeChars(xml.slice(piece.start, piece.end), own, piece.style),
    })),
    ...string.readings.map((span) => ({ ...span, text: '' })),
  ].sort((a, b) => a.start - b.start)
  let out = ''
  let at = string.start
  for (const { start, end, text } of splices) {
    out += xml.slice(at, start) + text
    at = end
  }
  return out + xml.slice(at, string.end)
}

/**
 * Changes a text that cells share. When all of them change alike it is changed where it
 * stands. Otherwise the ones to change get an entry of their own at the end of the list
 * and point there, and the others keep the old one.
 */
function changeShared(
  book: Workbook,
  parts: PartEdits,
  groups: ReadonlyMap<number, readonly Group[]>,
  wanted: Map<UnitSource, string>,
): void {
  if (!book.stringsPart || groups.size === 0) return
  const xml = book.file.xml(book.stringsPart)
  const added: string[] = []
  for (const [index, own] of groups) {
    const string = book.strings[index]!
    const changing = own.reduce((sum, { cells }) => sum + cells.length, 0)
    own.forEach(({ edits, cells }, n) => {
      const changes = placeEdits(string.runs, edits)
      const text = changedText(string.runs, changes)
      for (const cell of cells) {
        wanted.set(cell, text)
        writeCopies(parts, cell, edits)
      }
      if (n === 0 && changing === book.uses.get(index)) {
        for (const [piece, piecewise] of changes) parts.change(piece, piecewise)
        for (const reading of string.readings) parts.drop(reading)
        return
      }
      const place = String(book.strings.length + added.length)
      added.push(changedEntry(xml, string, changes))
      for (const cell of cells) parts.splice(cell.value!, place)
    })
  }
  if (added.length === 0) return
  const { end } = book.strings.at(-1)!
  parts.splice({ part: book.stringsPart, start: end, end }, added.join(''))
  scanXml(xml, {
    elements: {
      's:sst': {
        open: (tag) => {
          const count = /(\suniqueCount\s*=\s*["'])(\d+)/.exec(xml.slice(tag.start, tag.end))
          if (!count) return
          const start = tag.start + count.index + count[1]!.length
          parts.splice(
            { part: book.stringsPart!, start, end: start + count[2]!.length },
            String(book.strings.length + added.length),
          )
        },
      },
    },
  })
}

/** The new stored value of a typed cell, and what it reads as */
function newValue(
  { unit, typed, value }: CellSource,
  { date, time, number }: TypedEdit,
  from1904: boolean,
): { written: string; text: string } {
  const kind = unit.typed!.kind
  const isGiven = [date !== undefined, time !== undefined, number !== undefined]
  const fits =
    kind === 'number'
      ? isGiven[2] && !isGiven[0] && !isGiven[1] && Number.isFinite(number)
      : !isGiven[2] &&
        (isGiven[0] || isGiven[1]) &&
        (!isGiven[0] || kind !== 'time') &&
        (!isGiven[1] || kind !== 'date')
  if (!fits) throw new Error(`cell ${unit.where.cell} is no such value`)
  if (kind === 'number') return { written: String(number), text: String(number) }
  if (typed!.serial === null) {
    if (date !== undefined) dayOf(date, false)
    if (time !== undefined) withDate(0, { time }, false)
    const written = value!.text
      .replace(/^\d{4}-\d{2}-\d{2}/, (was) => date ?? was)
      .replace(/\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?/, (was) => (time ? `${time}:00` : was))
    const [day, clock] = unit.text.includes(' ') ? unit.text.split(' ') : [unit.text, unit.text]
    const text =
      kind === 'datetime' ? `${date ?? day} ${time ?? clock}` : (date ?? time ?? unit.text)
    return { written, text }
  }
  const serial = withDate(typed!.serial, { date, time }, from1904)
  return { written: String(serial), text: readSerial(serial, typed!.format!, from1904)!.text }
}

/** Marks the workbook so that Excel works every formula out when it opens the file */
function recalculate(book: Workbook, parts: PartEdits): void {
  const xml = book.file.xml(book.main)
  let place = 0
  let prefix = ''
  let isMarked = false
  const after = { close: (tag: { end: number }) => (place = tag.end) }
  scanXml(xml, {
    elements: {
      // what may come before `calcPr`; the order of a workbook's elements is fixed
      's:sheets': {
        open: (tag) => (prefix = /^<([^\s:/>]+:)?/.exec(xml.slice(tag.start, tag.end))![1] ?? ''),
        close: after.close,
      },
      's:functionGroups': after,
      's:externalReferences': after,
      's:definedNames': after,
      's:calcPr': {
        open: (tag) => {
          isMarked = true
          const written = xml.slice(tag.start, tag.end)
          const mark = /(\sfullCalcOnLoad\s*=\s*)(?:"([^"]*)"|'([^']*)')/.exec(written)
          if (mark) {
            if (/^(?:1|true)$/.test(mark[2] ?? mark[3]!)) return
            const start = tag.start + mark.index + mark[1]!.length
            const end = tag.start + mark.index + mark[0].length
            parts.splice({ part: book.main, start, end }, '"1"')
            return
          }
          const end = tag.end - (written.endsWith('/>') ? 2 : 1)
          parts.splice({ part: book.main, start: end, end }, ' fullCalcOnLoad="1"')
        },
      },
    },
  })
  if (isMarked) return
  parts.splice(
    { part: book.main, start: place, end: place },
    `<${prefix}calcPr fullCalcOnLoad="1"/>`,
  )
}

const CALC = /<(?:[^\s:/>]+:)?calcPr(?=[\s/>])[^>]*>/

/** The shared list as it was, entry by entry, with nothing but more entries after them */
function onlyAdded(book: Workbook, now: OfficeFile): boolean {
  const was = book.strings
  const next = readSharedStrings(now, book.stringsPart!)
  const [before, after] = [book.file.xml(book.stringsPart!), now.xml(book.stringsPart!)]
  return (
    next.length >= was.length &&
    was.every((string, n) => {
      const other = next[n]!
      const own = before.slice(string.start, string.end)
      const kept = after.slice(other.start, other.end)
      return own === kept || sameMarkup(changedEntry(before, string, new Map()), kept)
    })
  )
}

export function editBook(
  bytes: Uint8Array,
  edits: readonly TextEdit[],
  typed: readonly TypedEdit[],
  format: { open(bytes: Uint8Array): OfficeFile; read(file: OfficeFile): Workbook },
): Uint8Array {
  const before = format.open(bytes)
  const book = format.read(before)
  const parts = new PartEdits(before)
  const wanted = new Map<UnitSource, string>()

  const groups = new Map<number, Group[]>()
  for (const [source, own] of editsByUnit<TextEdit>(book.sources, edits)) {
    const cell: CellSource = source
    if (cell.typed) throw new Error(`cell ${cell.unit.where.cell} holds a value, not text`)
    if (cell.string === undefined) {
      wanted.set(cell, changeUnit(parts, cell, own))
      continue
    }
    const same = groups.get(cell.string) ?? []
    groups.set(cell.string, same)
    const key = keyOf(own)
    const group = same.find((other) => keyOf(other.edits) === key)
    if (group) group.cells.push(cell)
    else same.push({ edits: own, cells: [cell] })
  }
  changeShared(book, parts, groups, wanted)

  for (const [source, own] of editsByUnit<TypedEdit>(book.sources, typed)) {
    const cell: CellSource = source
    if (!cell.typed) throw new Error(`cell ${cell.unit.where.cell} holds text, not a value`)
    if (own.length > 1) throw new Error('two values for one cell')
    const { written, text } = newValue(cell, own[0]!, book.from1904)
    parts.splice(cell.value!, written)
    // a chart keeps the number too
    for (const [run] of cell.copies) if (run && !('fixed' in run)) parts.splice(run, written)
    wanted.set(cell, text)
  }
  if (wanted.size > 0 && book.hasFormulas) recalculate(book, parts)

  const contents = parts.contents()
  const written = replaceEntries(bytes, contents)
  const after = format.open(written)
  checkParts(before, after, new Set(contents.keys()), (name, was, now) => {
    if (name === book.stringsPart) return onlyAdded(book, after)
    if (name === book.main) return sameMarkup(was.replace(CALC, ''), now.replace(CALC, ''))
    return sameMarkup(was, now)
  })
  checkTexts({ was: book.sources, now: format.read(after).sources, wanted })
  return written
}

const keyOf = (edits: readonly TextEdit[]) =>
  JSON.stringify(
    edits
      .map(({ start, end, text }) => [start, end, text])
      .sort((a, b) => Number(a[0]) - Number(b[0]) || Number(a[1]) - Number(b[1])),
  )
