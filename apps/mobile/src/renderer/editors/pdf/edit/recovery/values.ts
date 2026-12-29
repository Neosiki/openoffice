// Values as the log of edits holds them. A record is JSON with two stores beside it: numbers as
// they are in memory (the points of a stroke are twice as long as text, and slower) and raw bytes.
// What JSON has no word for is an object whose first key is `$`:
//   u undefined · n a number JSON drops · f numbers at `at` in the number store · b bytes, and
//   t text, at `at` in the raw store · m a map · s a set · o an object that has a key `$` itself
//   r the item `n` · i a list of items, those in a row as [first, last]

export type Json = null | boolean | number | string | Json[] | { [key: string]: Json }

/** A list of numbers from this length on goes to the number store. */
const MANY_NUMBERS = 16
/** Text from this length on (a picture) is an item of its own, so that it is written once. */
const LONG_TEXT = 1024

type Leaf = string | number | boolean | null | undefined | Uint8Array

/**
 * `T` where the log can hold it, and not `T` where it cannot: a function, and with it anything
 * that has methods (a Blob, a Date, a node of the page).
 */
export type Loggable<T> = T extends Leaf
  ? T
  : T extends (...args: never[]) => unknown
    ? never
    : T extends ReadonlyMap<infer K, infer V>
      ? ReadonlyMap<Loggable<K>, Loggable<V>>
      : T extends ReadonlySet<infer V>
        ? ReadonlySet<Loggable<V>>
        : { [K in keyof T]: Loggable<T[K]> }

export class NotLoggable extends Error {
  constructor(value: unknown) {
    super(`the log of edits cannot hold ${Object.prototype.toString.call(value)}`)
    this.name = 'NotLoggable'
  }
}

/** The two stores of a record that is being made. */
export interface Stores {
  readonly numbers: number[][]
  count: number
  readonly raw: Uint8Array[]
  rawBytes: number
}

export const newStores = (): Stores => ({ numbers: [], count: 0, raw: [], rawBytes: 0 })

/** The number of the item that holds a value; undefined: it goes in the record itself. */
export type ItemOf = (value: object | string) => number | undefined

export const isLongText = (value: unknown): value is string =>
  typeof value === 'string' && value.length >= LONG_TEXT

export function isManyNumbers(value: unknown): value is number[] {
  if (!Array.isArray(value) || value.length < MANY_NUMBERS) return false
  for (const n of value) if (typeof n !== 'number') return false
  return true
}

const isObject = (value: unknown): value is object => typeof value === 'object' && value !== null

/** An object of the edits: what the log holds as an item where a list or a map has it. */
export const isRecord = (value: unknown): value is Record<string, unknown> => {
  if (!isObject(value)) return false
  const proto: unknown = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

const encoder = new TextEncoder()

/** Text as an item: as bytes when it is plain ASCII, as base64 is. */
export function textItem(text: string, into: Stores): Json {
  const bytes = encoder.encode(text)
  // each other letter takes more than one byte
  return bytes.length === text.length ? { ...rawAt(bytes, into), $: 't' } : text
}

function rawAt(bytes: Uint8Array, into: Stores) {
  const at = into.rawBytes
  into.raw.push(bytes)
  into.rawBytes += bytes.length
  return { $: 'b', at, n: bytes.length }
}

export function encodeValue(value: unknown, into: Stores, itemOf: ItemOf): Json {
  if (value === undefined) return { $: 'u' }
  if (value === null || typeof value === 'boolean') return value
  if (typeof value === 'number') {
    if (Number.isFinite(value) && !Object.is(value, -0)) return value
    return { $: 'n', v: Object.is(value, -0) ? '-0' : String(value) }
  }
  if (typeof value === 'string' || isObject(value)) {
    const n = itemOf(value)
    if (n !== undefined) return { $: 'r', n }
    if (typeof value === 'string') return value
  }
  const inner = (v: unknown) => encodeValue(v, into, itemOf)
  if (value instanceof Uint8Array) return rawAt(value, into)
  if (Array.isArray(value)) {
    if (isManyNumbers(value)) {
      const at = into.count
      into.numbers.push(value)
      into.count += value.length
      return { $: 'f', at, n: value.length }
    }
    return itemList(value, itemOf) ?? Array.from(value, inner)
  }
  if (value instanceof Map) return { $: 'm', e: [...value].map(([k, v]) => [inner(k), inner(v)]) }
  if (value instanceof Set) return { $: 's', e: [...value].map(inner) }
  if (!isRecord(value)) throw new NotLoggable(value)
  const entries = Object.entries(value).map(([k, v]): [string, Json] => [k, inner(v)])
  return '$' in value ? { $: 'o', e: entries } : Object.fromEntries(entries)
}

/** A list that is all items, as their numbers. */
function itemList(list: readonly unknown[], itemOf: ItemOf): Json | null {
  if (list.length === 0) return null
  const runs: [number, number][] = []
  for (const value of list) {
    const n = isRecord(value) ? itemOf(value) : undefined
    if (n === undefined) return null
    const run = runs.at(-1)
    if (run && run[1] === n - 1) run[1] = n
    else runs.push([n, n])
  }
  return { $: 'i', n: runs.map(([from, to]) => (from === to ? from : [from, to])) }
}

/** The stores of a record that is read. */
export interface ReadStores {
  numbers(at: number, n: number): number[]
  raw(at: number, n: number): Uint8Array
}

const latin1 = new TextDecoder('latin1')

export function decodeValue(json: Json, from: ReadStores, item: (n: number) => unknown): unknown {
  const inner = (v: Json) => decodeValue(v, from, item)
  if (json === null || typeof json !== 'object') return json
  if (Array.isArray(json)) return json.map(inner)
  if (!('$' in json)) {
    return Object.fromEntries(Object.entries(json).map(([k, v]) => [k, inner(v)]))
  }
  const { at, n, e } = json as { at: number; n: number; e: [Json, Json][] }
  switch (json.$) {
    case 'u':
      return undefined
    case 'n':
      return Number(json.v)
    case 'f':
      return from.numbers(at, n)
    case 'b':
      return from.raw(at, n)
    case 't':
      return latin1.decode(from.raw(at, n))
    case 'm':
      return new Map(e.map(([k, v]) => [inner(k), inner(v)]))
    case 's':
      return new Set((e as Json[]).map(inner))
    case 'o':
      return Object.fromEntries(e.map(([k, v]) => [k, inner(v)]))
    case 'r':
      return item(n)
    case 'i':
      return (json.n as (number | [number, number])[]).flatMap((run) => {
        if (typeof run === 'number') return [item(run)]
        return Array.from({ length: run[1] - run[0] + 1 }, (_, i) => item(run[0] + i))
      })
    default:
      throw new Error(`the log of edits has a value of a kind not known: ${String(json.$)}`)
  }
}
