// The log of edits as bytes: records one after another, each a head of 16 bytes (four 32-bit
// numbers, little-endian: kind, bytes of JSON, count of numbers, raw bytes), then the JSON, the
// numbers (64-bit floats, little-endian as every phone has them in memory) and the raw bytes.
// Items are numbered from 0 in the order they come. A log that was cut off ends in a part of a
// record, which is not read.
import type { Json, ReadStores, Stores } from './values'

export const ITEM = 1
export const STATE = 2

const HEAD_BYTES = 16

/** The parts of one record, in their order; a large part is the caller's own bytes. */
export function recordParts(kind: number, json: Json, stores: Stores): Uint8Array[] {
  const text = new TextEncoder().encode(JSON.stringify(json))
  const numbers = new Float64Array(stores.count)
  let at = 0
  for (const list of stores.numbers) {
    numbers.set(list, at)
    at += list.length
  }
  const head = new DataView(new ArrayBuffer(HEAD_BYTES))
  const sizes = [kind, text.length, stores.count, stores.rawBytes]
  sizes.forEach((size, i) => head.setUint32(i * 4, size, true))
  return [new Uint8Array(head.buffer), text, new Uint8Array(numbers.buffer), ...stores.raw]
}

export interface ReadRecord {
  readonly kind: number
  json(): Json
  readonly stores: ReadStores
}

/** The whole records of a log. */
export function readRecords(log: Uint8Array): ReadRecord[] {
  const view = new DataView(log.buffer, log.byteOffset, log.byteLength)
  const records: ReadRecord[] = []
  for (let at = 0; at + HEAD_BYTES <= log.length;) {
    const [kind, jsonBytes, count, rawBytes] = [0, 4, 8, 12].map((i) =>
      view.getUint32(at + i, true),
    )
    const json = at + HEAD_BYTES
    const numbers = json + jsonBytes!
    const raw = numbers + count! * 8
    const end = raw + rawBytes!
    if (end > log.length) break
    records.push({
      kind: kind!,
      json: () => JSON.parse(new TextDecoder().decode(log.subarray(json, numbers))) as Json,
      stores: {
        numbers(from, n) {
          // a copy, for the numbers may begin at any byte
          const start = numbers + from * 8
          return Array.from(new Float64Array(log.slice(start, start + n * 8).buffer))
        },
        raw: (from, n) => log.slice(raw + from, raw + from + n),
      },
    })
    at = end
  }
  return records
}
