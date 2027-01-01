/**
 * The bytes of a document with chosen places changed, made and checked in memory. Writes
 * nothing, and never gives back bytes in which one of the places does not read as wanted.
 */
import { createHash } from 'node:crypto'
import { alignMarkAt, type AlignMark } from '@genoffice/project-store/align-marks'
import { editDocument, readDocument } from './files'
import { editedText } from './files/text-file'
import type { TextEdit, TextUnit, TypedEdit } from './files/types'
import { around, inOneLine, paragraphHash } from './paragraph'
import { typedParts } from './typed-cells'
import type { ChangedPlace, LookPlace, RewriteRequest, RewriteResult } from './types'

const PARTS = { date: 'date', time: 'time', amount: 'number' } as const

/** Where a place is in the text of its unit */
export interface Span {
  start: number
  end: number
}

interface Chosen extends Span {
  place: LookPlace
  unit: TextUnit
  /** which of the units it is */
  index: number
}

/** A place that is not what the look said it is */
class NotAsShown extends Error {}

/** The characters of a typed cell that an edit gives a new value */
function typedSpan(unit: TextUnit, edit: TypedEdit): Span {
  const own = typedParts(unit).filter(({ kind }) => edit[PARTS[kind]] !== undefined)
  if (own.length !== 1) throw new NotAsShown('a cell is no such value')
  return own[0]!
}

const unitIdOf = ({ edit }: LookPlace): string | undefined =>
  edit && ('text' in edit ? edit.text.unitId : edit.typed.unitId)

function chosenPlaces(units: readonly TextUnit[], places: readonly LookPlace[]): Chosen[] {
  const wanted = new Set(places.map(unitIdOf))
  const indexes = new Map<string | undefined, number>()
  units.forEach(({ id }, n) => {
    if (wanted.has(id)) indexes.set(id, n)
  })
  const hashes = new Map<TextUnit, string>()
  const hashOf = (unit: TextUnit) => {
    let hash = hashes.get(unit)
    if (hash === undefined) hashes.set(unit, (hash = paragraphHash(unit.text)))
    return hash
  }
  return places.map((place, n) => {
    const { edit } = place
    if (!edit || place.current || place.manual) throw new NotAsShown(`place ${n} is only shown`)
    const index = indexes.get(unitIdOf(place))
    const unit = index === undefined ? undefined : units[index]
    if (index === undefined || !unit?.editable) throw new NotAsShown(`place ${n} has no unit`)
    const { start, end } = 'text' in edit ? edit.text : typedSpan(unit, edit.typed)
    const was = inOneLine(unit.text.slice(start, end))
    if (was !== place.was || hashOf(unit) !== place.text) {
      throw new NotAsShown(`place ${n} reads differently`)
    }
    return { place, unit, index, start, end }
  })
}

/** A date and a time ticked in one cell are one new value of it */
function editsFor(places: readonly LookPlace[]): { edits: TextEdit[]; typed: TypedEdit[] } {
  const edits: TextEdit[] = []
  const typed = new Map<string, TypedEdit>()
  for (const { edit } of places) {
    if (!edit) continue
    if ('text' in edit) {
      edits.push(edit.text)
      continue
    }
    const known = typed.get(edit.typed.unitId)
    const isTwice =
      known && Object.values(PARTS).some((part) => part in known && part in edit.typed)
    if (isTwice) throw new Error('two values for one cell')
    typed.set(edit.typed.unitId, { ...known, ...edit.typed })
  }
  return { edits, typed: [...typed.values()] }
}

const withoutBlanks = (text: string) => text.replace(/\s+/g, '')

/**
 * Where places are after the change. `wanted` is the new text as it was asked for; in the
 * file a tab or a line break inside a replaced value stays, so blanks are not counted.
 */
export function spansAfter(text: string, wanted: string, spans: readonly Span[]): Span[] {
  if (text === wanted) return [...spans]
  const solid: number[] = []
  for (let at = 0; at < text.length; at++) if (/\S/.test(text[at]!)) solid.push(at)
  return spans.map(({ start, end }) => {
    const first = withoutBlanks(wanted.slice(0, start)).length
    const count = withoutBlanks(wanted.slice(start, end)).length
    return { start: solid[first] ?? text.length, end: (solid[first + count - 1] ?? -1) + 1 }
  })
}

/** Where the chosen places of one unit are in the new text of it; they come in its order */
function readAgain(was: TextUnit, now: TextUnit, own: readonly Chosen[]): Span[] {
  const news = own.map(({ place: { edit, now: text } }) =>
    edit && 'text' in edit ? edit.text.text : text,
  )
  let shift = 0
  const moved: Span[] = own.map(({ start, end }, n) => {
    const from = start + shift
    shift += news[n]!.length - (end - start)
    return { start: from, end: from + news[n]!.length }
  })
  const wanted = editedText(
    was.text,
    own.map(({ start, end }, n) => ({ start, end, text: news[n]! })),
  )
  const spans = spansAfter(now.text, wanted, moved)
  spans.forEach(({ start, end }, n) => {
    if (withoutBlanks(now.text.slice(start, end)) !== withoutBlanks(news[n]!)) {
      throw new Error(`unit ${was.id} does not hold the new text`)
    }
  })
  return spans
}

/** Far more than an alignment mark keeps of a paragraph; one of a megabyte is not read for each */
const MARK_REACH = 4096

export function markAt(text: string, { start, end }: Span): AlignMark {
  const from = Math.max(0, start - MARK_REACH)
  return alignMarkAt(text.slice(from, end + MARK_REACH), start - from, end - from)
}

/** Plain bytes whose memory is their own, so that it can be handed to another thread */
export function owned(bytes: Uint8Array): Uint8Array {
  const isWhole = bytes.byteLength === bytes.buffer.byteLength
  return isWhole ? new Uint8Array(bytes.buffer as ArrayBuffer) : new Uint8Array(bytes)
}

const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex')

/**
 * What is needed of the text of before. The rest of it is let go here: while a large
 * workbook is changed there is no memory for one more copy of it.
 */
function readBefore(ext: string, bytes: Uint8Array, places: readonly LookPlace[]) {
  const read = readDocument(ext, bytes)
  if ('refused' in read) return read
  return { chosen: chosenPlaces(read.units, places), count: read.units.length }
}

export function rewriteDocument(
  ext: string,
  file: Uint8Array,
  { hash, places }: RewriteRequest,
): RewriteResult {
  const bytes = owned(file)
  if (sha256(bytes) !== hash) return { status: 'changed-since' }
  try {
    const was = readBefore(ext, bytes, places)
    if ('refused' in was) return { status: 'refused', why: was.refused }
    const { edits, typed } = editsFor(places)
    const after = editDocument(ext, bytes, edits, typed)
    const now = readDocument(ext, after)
    if ('refused' in now || now.units.length !== was.count) {
      throw new Error('the new file has other units')
    }

    const byUnit = new Map<number, Chosen[]>()
    for (const one of was.chosen.sort((a, b) => a.index - b.index || a.start - b.start)) {
      const own = byUnit.get(one.index)
      if (own) own.push(one)
      else byUnit.set(one.index, [one])
    }
    const changed = new Map<LookPlace, ChangedPlace>()
    const moved = new Map<string, { from: string; to: string }>()
    // `editDocument` has checked that every other unit reads as before
    for (const [index, own] of byUnit) {
      const before = own[0]!.unit
      const unit = now.units[index]!
      if (unit.text !== before.text) {
        const move = { from: paragraphHash(before.text), to: paragraphHash(unit.text) }
        moved.set(`${move.from} ${move.to}`, move)
      }
      readAgain(before, unit, own).forEach((span, n) => {
        const { start, end } = span
        const { sharedId, where, was: old } = own[n]!.place
        const isCell = where.area === 'cell'
        changed.set(own[n]!.place, {
          sharedId,
          where,
          ...around(unit.text, start, end),
          was: old,
          now: inOneLine(unit.text.slice(start, end)),
          mark: {
            ...markAt(unit.text, span),
            ...(isCell && where.sheet !== undefined && { sheet: where.sheet }),
            ...(isCell && where.cell !== undefined && { cell: where.cell }),
          },
        })
      })
    }

    return {
      status: 'ok',
      before: bytes,
      after: after === bytes ? bytes.slice() : owned(after),
      afterHash: sha256(after),
      changed: places.map((place) => changed.get(place)!),
      moved: [...moved.values()],
    }
  } catch (error) {
    return { status: 'check-failed', why: error instanceof Error ? error.message : String(error) }
  }
}
