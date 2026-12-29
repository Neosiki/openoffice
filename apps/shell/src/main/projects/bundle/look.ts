/**
 * What the paragraphs, cells and lines of one document say about the shared content: the
 * places that hold a value, the texts that may hold an old one, and what of them the app
 * cannot change. Pure: the text is read before.
 */
import type { StoredKeptPlace } from '@genoffice/project-store/bundle-api'
import type { TextUnit } from './files/types'
import { around, inOneLine, paragraphHash } from './paragraph'
import { TypedCells } from './typed-cells'
import type { BundleDocument, DocumentLook, LookFor, LookPlace } from './types'
import { findNear, findPlaces, prepareShared } from './values'
import type { FoundPlace, NearMiss } from './values/types'

export type Look = Pick<DocumentLook, 'places' | 'near' | 'keptGone'>

/** A place of a unit: `edit` as if it could be changed */
type Place = Omit<FoundPlace, 'tier'> & { edit: NonNullable<LookPlace['edit']> }

/** The name without the extension, which is no text of the document and is only shown */
function nameUnit({ relPath, ext }: Pick<BundleDocument, 'relPath' | 'ext'>): TextUnit {
  const name = relPath.slice(relPath.lastIndexOf('/') + 1)
  const hasExt = ext !== '' && name.toLowerCase().endsWith(`.${ext}`)
  return {
    id: 'file-name',
    where: { area: 'file-name' },
    text: hasExt ? name.slice(0, -ext.length - 1) : name,
    editable: false,
    manual: 'file-name',
  }
}

/** The places the person left as they are, by item, value and paragraph */
class KeptPlaces {
  private readonly against = new Map<string, (string | number)[]>()

  constructor(kept: readonly StoredKeptPlace[]) {
    for (const { id, value, text, against } of kept) {
      const key = JSON.stringify([id, value, text])
      const same = this.against.get(key)
      if (same) same.push(against)
      else this.against.set(key, [against])
    }
  }

  /** `before`: it was kept while the item had another value than now */
  of(id: string, held: string | number, text: string, now: string | number | undefined) {
    if (this.against.size === 0) return null
    const against = this.against.get(JSON.stringify([id, held, text]))
    if (!against) return null
    return now !== undefined && against.includes(now) ? 'kept' : 'before'
  }
}

/** The paragraphs places were kept in that are none of these units, as hashes */
function goneFrom(
  units: readonly TextUnit[],
  kept: readonly StoredKeptPlace[],
  places: readonly LookPlace[],
): string[] {
  const gone = new Set(kept.map(({ text }) => text))
  for (const { text } of places) gone.delete(text)
  // mostly none is left by now, and nothing has to be hashed for it
  for (const { text } of units) {
    if (gone.size === 0) break
    gone.delete(paragraphHash(text))
  }
  return [...gone]
}

const SHORT_TEXT = 200
const TEXTS_REMEMBERED = 20_000

interface Found {
  places: readonly FoundPlace[]
  near: readonly NearMiss[]
}

/** Finds in a text; the cells of a workbook say the same short thing again and again */
function finder(items: LookFor['shared']): (text: string) => Found {
  const shared = prepareShared(items)
  const known = new Map<string, Found>()
  return (text) => {
    const same = known.get(text)
    if (same) return same
    const places = findPlaces(text, shared)
    const found = { places, near: findNear(text, shared, places) }
    if (text.length <= SHORT_TEXT && known.size < TEXTS_REMEMBERED) known.set(text, found)
    return found
  }
}

export function lookIn(
  document: Pick<BundleDocument, 'relPath' | 'ext'>,
  units: readonly TextUnit[],
  { shared, kept, linked }: LookFor,
): Look {
  const look: Look = { places: [], near: [], keptGone: [] }
  if (shared.length === 0) return look
  const find = finder(shared)
  const typed = new TypedCells(shared, units)
  const keptPlaces = new KeptPlaces(kept)
  const values = new Map(shared.map(({ id, value }) => [id, value]))
  const linkedCells = new Set(linked.map(({ sheet, cell }) => `${sheet}\n${cell}`))
  const isLinked = ({ where, text }: TextUnit) =>
    (where.area === 'cell' || (where.area === 'formula' && text.startsWith('='))) &&
    linkedCells.has(`${where.sheet}\n${where.cell}`)

  const add = (unit: TextUnit, places: readonly Place[]) => {
    const { where, text } = unit
    const hash = places.length > 0 ? paragraphHash(text) : ''
    const manual = unit.editable ? undefined : (unit.manual ?? 'format')
    for (const { sharedId, start, end, was, now, held, current, others, ...place } of places) {
      const left =
        current || manual ? null : keptPlaces.of(sharedId, held, hash, values.get(sharedId))
      const reason = left === 'before' ? 'kept-before' : place.reason
      look.places.push({
        sharedId,
        held,
        current,
        where,
        ...around(text, start, end),
        was: inOneLine(was),
        now: inOneLine(now),
        tier: reason ? 'check' : 'sure',
        ...(reason && { reason }),
        ...(others && { others }),
        ...(manual && { manual }),
        kept: left === 'kept',
        text: hash,
        ...(!current && !manual && { edit: place.edit }),
      })
    }
  }

  for (const unit of [...units, nameUnit(document)]) {
    if (linkedCells.size > 0 && isLinked(unit)) continue
    if (unit.typed) {
      add(
        unit,
        typed.placesIn(unit).map((place) => ({ ...place, edit: { typed: place.edit } })),
      )
      continue
    }
    const { places, near } = find(unit.text)
    add(
      unit,
      places.map((place) => {
        const { start, end, now } = place
        return { ...place, edit: { text: { unitId: unit.id, start, end, text: now } } }
      }),
    )
    for (const { sharedId, start, end, text } of near) {
      look.near.push({
        sharedId,
        where: unit.where,
        ...around(unit.text, start, end),
        text: inOneLine(text),
      })
    }
  }
  look.keptGone = goneFrom(units, kept, look.places)
  return look
}
