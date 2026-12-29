/**
 * Binary Hangul files made for the tests: a real file of the repository whose sections are
 * put together record by record, and a reading of the records that shares no code with what
 * is tested.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  DOC_INFO,
  openHwp,
  recordsOf,
  rewriteStreams,
  SECTION,
  streamOf,
} from '../../../hwp/src/main/hwp5-file'

export const FIXTURES = join(__dirname, '../../../hwp/tests/fixtures')
export const fixture = (name: string) => new Uint8Array(readFileSync(join(FIXTURES, name)))

export const u16 = (...values: number[]) => {
  const out = Buffer.alloc(values.length * 2)
  values.forEach((value, n) => out.writeUInt16LE(value, n * 2))
  return out
}
export const u32 = (...values: number[]) => {
  const out = Buffer.alloc(values.length * 4)
  values.forEach((value, n) => out.writeUInt32LE(value >>> 0, n * 4))
  return out
}
export const wide = (text: string) => Buffer.from(text, 'utf16le')
/** a text with its length before it */
export const counted = (text: string) => Buffer.concat([u16(text.length), wide(text)])
/** four letters as the number they are written as */
export const letters = (name: string) => Buffer.from(name, 'latin1').reverse()

export interface Rec {
  tag: number
  data: Buffer
  below: Rec[]
}
export const rec = (tag: number, data: Buffer = Buffer.alloc(0), below: Rec[] = []): Rec => ({
  tag,
  data,
  below,
})

export function packed(records: readonly Rec[], level = 0): Buffer {
  return Buffer.concat(
    records.flatMap(({ tag, data, below }) => {
      const isLong = data.length >= 0xfff
      const word = (tag | (level << 10) | ((isLong ? 0xfff : data.length) << 20)) >>> 0
      return [u32(word), ...(isLong ? [u32(data.length)] : []), data, packed(below, level + 1)]
    }),
  )
}

/** a control in a text: its code, and the record that stands for it */
export interface Control {
  code: number
  name: string
  record?: Rec
}
export const control = (code: number, name: string, data?: Buffer, below: Rec[] = []): Control => ({
  code,
  name,
  record: rec(71, Buffer.concat([letters(name), data ?? Buffer.alloc(0)]), below),
})
const begins = (kind: string, command: string) =>
  control(3, kind, Buffer.concat([u32(0), Buffer.alloc(1), counted(command), u32(1)]))
export const field = (kind: string, inside: (string | Control)[], command = '') => [
  begins(kind, command),
  ...inside,
  { code: 4, name: `\0${kind.slice(1)}` },
]

export interface ParaOptions {
  /** where another character shape begins, and which */
  shapes?: [number, number][]
  /** marked ranges: from, to, what */
  ranges?: [number, number, number][]
  /** records after its own ones: what follows the last paragraph of a section */
  after?: Rec[]
}

/** a paragraph; characters below 32 in a string are short controls */
export function para(
  inside: string | (string | Control)[],
  { shapes = [[0, 1]], ranges = [], after = [] }: ParaOptions = {},
): Rec {
  const parts = typeof inside === 'string' ? [inside] : inside
  const text = Buffer.concat([
    ...parts.map((part) =>
      typeof part === 'string'
        ? wide(part)
        : Buffer.concat([u16(part.code), letters(part.name), Buffer.alloc(8), u16(part.code)]),
    ),
    u16(13),
  ])
  const controls = parts.flatMap((part) =>
    typeof part !== 'string' && part.record ? [part.record] : [],
  )
  const head = Buffer.concat([
    u32((text.length / 2) | 0x80000000, 0),
    u16(3, 0, shapes.length, ranges.length, 1),
    u32(77),
    u16(0),
  ])
  return rec(66, head, [
    rec(67, text),
    rec(68, u32(...shapes.flat())),
    rec(69, Buffer.alloc(36, 1)),
    ...(ranges.length > 0 ? [rec(70, u32(...ranges.flat()))] : []),
    ...controls,
    ...after,
  ])
}

/** the header of a list and its paragraphs, which stand beside it */
export const list = (paragraphs: Rec[], head: Buffer = Buffer.alloc(16)): Rec[] => [
  rec(72, Buffer.concat([u16(paragraphs.length), head.subarray(2)])),
  ...paragraphs,
]

export const table = (rows: Rec[][][], caption: Rec[] = []) =>
  control(11, 'tbl ', Buffer.alloc(40), [
    ...(caption.length > 0 ? list(caption) : []),
    rec(77, Buffer.alloc(22)),
    ...rows.flatMap((cells, row) =>
      cells.flatMap((paragraphs, column) =>
        list(paragraphs, Buffer.concat([Buffer.alloc(8), u16(column, row), Buffer.alloc(35)])),
      ),
    ),
  ])
export const box = (paragraphs: Rec[]) =>
  control(11, 'gso ', Buffer.alloc(40), [
    rec(76, Buffer.alloc(20), [...list(paragraphs), rec(79, Buffer.alloc(33))]),
  ])

/** a file with these sections in place of its own; `preview` and `info` replace those streams */
export function hangul5(
  paragraphs: Rec[],
  { preview, info = [] }: { preview?: string; info?: Rec[] } = {},
): Uint8Array {
  const opened = openHwp(fixture('memo.hwp'))!
  const streams = new Map([[SECTION(0), packed(paragraphs)]])
  if (preview !== undefined) streams.set('/PrvText', wide(preview))
  if (info.length > 0) {
    const own = streamOf(opened, DOC_INFO)!
    // the flags for tracking are in the file already; its record gives way to the one given
    const kept = recordsOf(own)!
      .filter(({ tag }) => !info.some((other) => other.tag === tag))
      .map(({ start, end }) => own.subarray(start, end))
    streams.set(DOC_INFO, Buffer.concat([...kept, packed(info)]))
  }
  return new Uint8Array(rewriteStreams(opened, streams, new Set(['/PrvText']))!)
}

/** A stream of a file that is not compressed, or a section of one that is */
export const streamIn = (bytes: Uint8Array, path: string, isPlain = false) =>
  streamOf({ ...openHwp(bytes)!, ...(isPlain && { compressed: false }) }, path)!

/** Every record of a section, as `tag` and content */
export function recordsIn(bytes: Uint8Array, section = 0): { tag: number; data: Buffer }[] {
  const data = streamIn(bytes, SECTION(section))
  const out: { tag: number; data: Buffer }[] = []
  for (let at = 0; at < data.length;) {
    const word = data.readUInt32LE(at)
    const isLong = word >>> 20 === 0xfff
    const size = isLong ? data.readUInt32LE(at + 4) : word >>> 20
    const start = at + (isLong ? 8 : 4)
    out.push({ tag: word & 0x3ff, data: data.subarray(start, start + size) })
    at = start + size
  }
  return out
}
