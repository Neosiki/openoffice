// The log of the pending edits of one recovery copy: what is to be added to it for the state of
// now, and what it says when it is read. An edit is never changed once it is made (undo hangs on
// that), so each is written once, known by the object itself, and a state is the numbers of the
// edits it has. Nothing here knows the buckets by name: one the PC adds comes along by itself.
import type { Breathe } from '../breather'
import { ITEM, readRecords, recordParts, STATE, type ReadRecord } from './records'
import {
  decodeValue,
  encodeValue,
  isLongText,
  isManyNumbers,
  isRecord,
  newStores,
  textItem,
  type Json,
  type Stores,
} from './values'

export const LOG_VERSION = 1

export type LogState = Readonly<Record<string, unknown>>

/** What is known of an item apart from what it holds; undefined: nothing. */
export type AsideOf = (item: object) => Json | undefined

export interface LogAddition {
  readonly bytes: Uint8Array
  /** The native side has it. Until this is called the log is as it was. */
  taken(): void
}

export interface EditLog {
  /** How much of it the native side is known to have. */
  readonly length: number
  /** How much of that the last state still uses. */
  readonly live: number
  add(state: LogState, breathe: Breathe): Promise<LogAddition>
}

/** Copied at once when the bytes are put together. */
const COPY_BYTES = 4 << 20

type ItemValue = object | string

interface Item {
  readonly n: number
  readonly bytes: number
  /** Long text and raw bytes in it, which are items of their own */
  readonly holds: readonly Item[]
}

/** What a state has as items: the objects of its lists and maps, and what is long. */
function eachItem(value: unknown, tell: (item: ItemValue) => void): void {
  if (isLongText(value) || value instanceof Uint8Array || isManyNumbers(value)) return tell(value)
  if (typeof value !== 'object' || value === null) return
  if (isRecord(value)) {
    for (const inner of Object.values(value)) eachItem(inner, tell)
  } else if (Array.isArray(value) || value instanceof Map || value instanceof Set) {
    for (const inner of value.values()) {
      if (isRecord(inner)) tell(inner)
      else eachItem(inner, tell)
    }
  }
}

export function createEditLog(asideOf: AsideOf = () => undefined): EditLog {
  let length = 0
  let live = 0
  let next = 0
  const objects = new WeakMap<object, Item>()
  /** Text has no identity; what no state uses any more is forgotten. */
  let texts = new Map<string, Item>()

  return {
    get length() {
      return length
    },
    get live() {
      return live
    },
    async add(state, breathe) {
      const parts: Uint8Array[] = []
      let size = 0
      let count = next
      const added = new Map<ItemValue, Item>()
      const find = (value: ItemValue) =>
        added.get(value) ?? (typeof value === 'string' ? texts.get(value) : objects.get(value))

      const record = (kind: number, json: Json, stores: Stores): number => {
        const own = recordParts(kind, json, stores)
        const bytes = own.reduce((sum, part) => sum + part.length, 0)
        parts.push(...own)
        size += bytes
        return bytes
      }
      const addItem = (value: ItemValue): Item => {
        const stores = newStores()
        const holds: Item[] = []
        const json =
          typeof value === 'string'
            ? textItem(value, stores)
            : encodeValue(value, stores, (inner) => {
                if (inner === value) return undefined
                if (!isLongText(inner) && !(inner instanceof Uint8Array)) return undefined
                const held = find(inner) ?? addItem(inner)
                holds.push(held)
                return held.n
              })
        const aside = typeof value === 'string' ? undefined : asideOf(value)
        const bytes = record(ITEM, aside === undefined ? [json] : [json, aside], stores)
        const item = { n: count++, bytes, holds }
        added.set(value, item)
        return item
      }

      const values = new Set<ItemValue>()
      eachItem(state, (value) => values.add(value))
      const used = new Set<Item>()
      for (const value of values) {
        const item = find(value) ?? addItem(value)
        used.add(item)
        for (const held of item.holds) used.add(held)
        const turn = breathe()
        if (turn) await turn
      }
      const stores = newStores()
      const json = encodeValue({ v: LOG_VERSION, ...state }, stores, (v) => find(v)?.n)
      const stateBytes = record(STATE, json, stores)

      return {
        bytes: await joined(parts, size, breathe),
        taken() {
          for (const [value, item] of added) {
            if (typeof value === 'string') texts.set(value, item)
            else objects.set(value, item)
          }
          texts = new Map([...texts].filter(([, item]) => used.has(item)))
          next = count
          length += size
          live = [...used].reduce((sum, { bytes }) => sum + bytes, stateBytes)
        },
      }
    },
  }
}

async function joined(
  parts: readonly Uint8Array[],
  size: number,
  breathe: Breathe,
): Promise<Uint8Array> {
  const out = new Uint8Array(size)
  let at = 0
  for (const part of parts) {
    for (let from = 0; from < part.length; from += COPY_BYTES) {
      const piece = part.subarray(from, from + COPY_BYTES)
      out.set(piece, at)
      at += piece.length
      const turn = breathe()
      if (turn) await turn
    }
  }
  return out
}

/**
 * The last state of a log that is whole and can be read. `onAside` is told of the items that have
 * something said beside them. Throws when there is no such state.
 */
export function readEditLog(
  log: Uint8Array,
  onAside: (item: object, aside: Json) => void = () => {},
): Record<string, unknown> {
  const items: ReadRecord[] = []
  const states: ReadRecord[] = []
  for (const record of readRecords(log)) {
    if (record.kind === ITEM) items.push(record)
    if (record.kind === STATE) states.push(record)
  }
  const made = new Map<number, unknown>()
  const item = (n: number): unknown => {
    if (made.has(n)) return made.get(n)
    const record = items[n]
    if (!record) throw new Error(`the log of edits has no item ${n}`)
    const [json, aside] = record.json() as [Json, Json?]
    const value = decodeValue(json, record.stores, item)
    if (aside !== undefined) onAside(value as object, aside)
    made.set(n, value)
    return value
  }
  let why: unknown = new Error('the log of edits has no whole state')
  for (const { json, stores } of states.reverse()) {
    try {
      const { v, ...state } = decodeValue(json(), stores, item) as Record<string, unknown>
      if (v !== LOG_VERSION) throw new Error(`the log of edits is of version ${String(v)}`)
      return state
    } catch (err) {
      why = err
    }
  }
  throw why
}
