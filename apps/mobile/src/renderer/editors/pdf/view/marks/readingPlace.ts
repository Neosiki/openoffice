// Where the person reads, for the lists beside or over the pages: they follow it without the whole
// editor being drawn again at every scroll. No React.
import type { ReadingPlace } from './contents'

export interface ReadingPlaces {
  get(): ReadingPlace
  subscribe(listener: () => void): () => void
  /** The view changed (every scroll). */
  moved(): void
  /** The person was taken to this entry: it is the current one until the view moves on. */
  went(key: string): void
  wentTo(): string | null
}

export function createReadingPlaces(read: () => ReadingPlace): ReadingPlaces {
  const listeners = new Set<() => void>()
  let entry: string | null = null
  /** The jump itself moves the view once. */
  let arrived = false
  const tell = () => {
    for (const listener of [...listeners]) listener()
  }
  return {
    get: read,
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    moved() {
      if (arrived) entry = null
      else arrived = true
      tell()
    },
    went(key) {
      entry = key
      arrived = false
      tell()
    },
    wentTo: () => entry,
  }
}
