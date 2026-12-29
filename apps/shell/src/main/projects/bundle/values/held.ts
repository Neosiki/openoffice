/** The values of the shared items, read once and looked up by what a text says */
import type { HeldValue, SharedKind, SharedValue } from './types'

/** Minutes since midnight of an `HH:MM` value */
export function minutesOf(value: string | number): number | null {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(value))
  return match ? Number(match[1]) * 60 + Number(match[2]) : null
}

export const amountOf = ({ value }: HeldValue): number | null =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : null

/** An amount that does not name its currency is in won */
export const currencyOf = (held: HeldValue): string => held.currency ?? 'KRW'

/** The lists `prepareShared` made: they stay as they are */
const prepared = new WeakSet<readonly SharedValue[]>()

/**
 * A copy of the shared items for looking through many paragraphs with `findPlaces` and
 * `findNear`: what those make of the items is made once and not for each paragraph.
 */
export function prepareShared(shared: readonly SharedValue[]): readonly SharedValue[] {
  const copy = structuredClone(shared) as SharedValue[]
  for (const item of copy) {
    for (const old of item.was) Object.freeze(old)
    Object.freeze(item.was)
    Object.freeze(item)
  }
  prepared.add(Object.freeze(copy))
  return copy
}

/** What `make` makes of a list of items, remembered for a prepared one */
export function perShared<T>(
  make: (shared: readonly SharedValue[]) => T,
): (shared: readonly SharedValue[]) => T {
  const made = new WeakMap<readonly SharedValue[], T>()
  return (shared) => {
    if (!prepared.has(shared)) return make(shared)
    if (!made.has(shared)) made.set(shared, make(shared))
    return made.get(shared)!
  }
}

/** One value of one shared item, the current one or an old one */
export interface Held<T> {
  item: SharedValue
  value: T
  source: HeldValue
  current: boolean
  /** The current value of the item: what is written where an old one stands */
  now: T
}

/**
 * Every value of the items of one kind, by a key the finds have too: of each item the
 * current value first, then the old ones. A value that cannot be read is left out, and an
 * item whose current value cannot be read has nothing to write, so all of it is.
 */
export function heldBy<T, K>(
  shared: readonly SharedValue[],
  kind: SharedKind,
  read: (held: HeldValue) => T | null,
  keyOf: (value: T) => K,
): Map<K, Held<T>[]> {
  const map = new Map<K, Held<T>[]>()
  for (const item of shared) {
    const now = item.kind === kind ? read(item) : null
    if (now === null) continue
    for (const source of [item, ...item.was]) {
      const value = read(source)
      if (value === null) continue
      const held = { item, value, source, current: source === item, now }
      const same = map.get(keyOf(value))
      if (same) same.push(held)
      else map.set(keyOf(value), [held])
    }
  }
  return map
}

/** Of the values that fit one place the one each item has there: the first, which is the newest */
export function onePerItem<T>(held: readonly Held<T>[]): readonly Held<T>[] {
  if (held.length < 2) return held
  const seen = new Set<SharedValue>()
  return held.filter(({ item }) => !seen.has(item) && seen.add(item))
}
