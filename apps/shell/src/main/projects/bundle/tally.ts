import { itemsOf } from './preview'
import type { DocumentLook, LookPlace } from './types'

/**
 * How often the shared content is written in the documents. Only what is certain counts as
 * old content: a place the person may well leave as it is must not call for them forever.
 */

export interface ItemTally {
  documents: number
  /** Certain places, of the current value and of every old one */
  places: number
  oldPlaces: number
  checkPlaces: number
  /** Written somewhere, in whatever kind of place */
  isWritten: boolean
}

export interface DocumentTally {
  places: Record<string, number>
  oldPlaces: number
}

export interface Tally {
  items: ReadonlyMap<string, ItemTally>
  documents: ReadonlyMap<string, DocumentTally>
}

/** An old value the app could change and the person did not decide to leave */
const isToAlign = ({ current, kept, manual }: LookPlace) => !current && !kept && !manual

export function tallyOf(looks: Iterable<readonly [path: string, look: DocumentLook]>): Tally {
  const items = new Map<string, ItemTally>()
  const documents = new Map<string, DocumentTally>()
  for (const [path, { places }] of looks) {
    const own: DocumentTally = { places: {}, oldPlaces: 0 }
    documents.set(path, own)
    for (const place of places) {
      const isSure = place.tier === 'sure'
      if (isSure && isToAlign(place)) own.oldPlaces++
      for (const id of itemsOf(place)) {
        const item = items.get(id) ?? {
          documents: 0,
          places: 0,
          oldPlaces: 0,
          checkPlaces: 0,
          isWritten: false,
        }
        items.set(id, item)
        item.isWritten = true
        if (isToAlign(place)) item[isSure ? 'oldPlaces' : 'checkPlaces']++
        if (!isSure) continue
        item.places++
        if (!own.places[id]) item.documents++
        own.places[id] = (own.places[id] ?? 0) + 1
      }
    }
  }
  return { items, documents }
}
