/**
 * The zip around an office file, read and written for changing a few characters in it.
 *
 * Only the entries named are packed again. Every other one is copied as it lies in the
 * file, header and all, so the pictures, fonts and parts nobody looked at stay the same
 * to the byte.
 *
 * Everything here is synchronous, as reading and writing a document are, so the metered
 * gate of `zip-gate` (a stream) does not fit. Its two rules hold all the same: the sizes
 * an archive declares pass `assertDeclaredSizesWithinLimits` before anything is inflated,
 * and an entry is inflated only when it is asked for and never past the size it declares.
 */
import { crc32, deflateRawSync, inflateRawSync } from 'node:zlib'
import { assertDeclaredSizesWithinLimits } from '@genoffice/zip-gate'
import type { OpenRefusal } from './types'

/** A larger file is not opened */
export const MAX_FILE_BYTES = 200 * 1024 * 1024

/** Why a file is not read; everything else a reader meets counts as `damaged` */
export class FileRefusal extends Error {
  constructor(
    readonly reason: OpenRefusal,
    detail: string,
  ) {
    super(detail)
    this.name = 'FileRefusal'
  }
}

export interface ZipEntry {
  readonly name: string
  /** the data as it lies in the archive */
  readonly stored: Uint8Array
  /** what the inflated bytes come to, as the archive declares it */
  readonly size: number
  /** the inflated bytes; throws a `FileRefusal` when they are not what the archive says */
  read(): Uint8Array
}

export interface ZipFile {
  /** in the order of the central directory */
  readonly entries: readonly ZipEntry[]
  get(name: string): ZipEntry | undefined
}

const OLE_SIGNATURE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]

/** Whether these bytes are an OLE file: a binary office file, or the box around an encrypted one */
export function isOleFile(bytes: Uint8Array): boolean {
  return OLE_SIGNATURE.every((byte, at) => bytes[at] === byte)
}

const LOCAL_SIGNATURE = 0x04034b50
const CENTRAL_SIGNATURE = 0x02014b50
const END_SIGNATURE = 0x06054b50
const ZIP64_LOCATOR_SIGNATURE = 0x07064b50
const LOCAL_SIZE = 30
const CENTRAL_SIZE = 46
const END_SIZE = 22
const MAX_COMMENT = 0xffff
const FLAG_ENCRYPTED = 0x1
const FLAG_SIZES_FOLLOW = 0x8
const FLAG_UTF8 = 0x800
const STORED = 0
const DEFLATED = 8

const damaged = (detail: string) => new FileRefusal('damaged', `zip: ${detail}`)

/** An entry, and where its two records lie */
interface Entry {
  name: string
  flags: number
  method: number
  crc: number
  size: number
  /** the central directory record */
  central: Uint8Array
  /** the local record: header, data, and what follows the data up to the next record */
  start: number
  end: number
  dataStart: number
  dataEnd: number
}

interface Directory {
  entries: Entry[]
  /** the end record with the comment */
  end: Uint8Array
}

const viewOf = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)

/** Where the end record is. A comment can hold one too: only the one whose sizes add up counts. */
function endRecordAt(bytes: Uint8Array, view: DataView): number {
  const last = bytes.length - END_SIZE
  for (let at = last; at >= Math.max(0, last - MAX_COMMENT); at--) {
    if (view.getUint32(at, true) !== END_SIGNATURE) continue
    if (at + END_SIZE + view.getUint16(at + 20, true) !== bytes.length) continue
    const count = view.getUint16(at + 10, true)
    const size = view.getUint32(at + 12, true)
    const start = view.getUint32(at + 16, true)
    if (start + size > at) {
      if (at >= 20 && view.getUint32(at - 20, true) === ZIP64_LOCATOR_SIGNATURE) return at
      continue
    }
    // an end record in the comment can say "no entries" and hide all of them
    const listed =
      count > 0
        ? size >= CENTRAL_SIZE && view.getUint32(start, true) === CENTRAL_SIGNATURE
        : size === 0 && start === at
    if (listed) return at
  }
  throw damaged('no end of central directory')
}

function nameOf(bytes: Uint8Array, flags: number): string {
  if (!(flags & FLAG_UTF8)) {
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    } catch {
      return Buffer.from(bytes).toString('latin1')
    }
  }
  return new TextDecoder('utf-8').decode(bytes)
}

function readDirectory(bytes: Uint8Array): Directory {
  if (bytes.length > MAX_FILE_BYTES) {
    throw new FileRefusal('too-large', `zip: ${bytes.length} bytes`)
  }
  const view = viewOf(bytes)
  const endAt = endRecordAt(bytes, view)
  const count = view.getUint16(endAt + 10, true)
  const directorySize = view.getUint32(endAt + 12, true)
  const directoryAt = view.getUint32(endAt + 16, true)
  if (
    count === 0xffff ||
    directorySize === 0xffffffff ||
    directoryAt === 0xffffffff ||
    (endAt >= 20 && view.getUint32(endAt - 20, true) === ZIP64_LOCATOR_SIGNATURE)
  ) {
    throw new FileRefusal('unsupported', 'zip: zip64')
  }

  const entries: Entry[] = []
  const names = new Set<string>()
  const directoryEnd = directoryAt + directorySize
  let at = directoryAt
  for (let n = 0; n < count; n++) {
    if (at + CENTRAL_SIZE > directoryEnd || view.getUint32(at, true) !== CENTRAL_SIGNATURE) {
      throw damaged('broken central directory')
    }
    const flags = view.getUint16(at + 8, true)
    const nameLength = view.getUint16(at + 28, true)
    const length =
      CENTRAL_SIZE + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true)
    if (at + length > directoryEnd) throw damaged('broken central directory')
    const name = nameOf(bytes.subarray(at + CENTRAL_SIZE, at + CENTRAL_SIZE + nameLength), flags)
    if (flags & FLAG_ENCRYPTED) throw new FileRefusal('password', `zip: ${name} is encrypted`)
    // two entries of one name: programs do not agree on which of them counts
    if (names.has(name)) throw damaged(`two entries named ${name}`)
    names.add(name)

    const start = view.getUint32(at + 42, true)
    const storedSize = view.getUint32(at + 20, true)
    if (start === 0xffffffff || storedSize === 0xffffffff) {
      throw new FileRefusal('unsupported', 'zip: zip64')
    }
    if (start + LOCAL_SIZE > directoryAt || view.getUint32(start, true) !== LOCAL_SIGNATURE) {
      throw damaged(`no local header for ${name}`)
    }
    // the lengths of the local header's own name and extra field may differ from these
    const dataStart =
      start + LOCAL_SIZE + view.getUint16(start + 26, true) + view.getUint16(start + 28, true)
    entries.push({
      name,
      flags,
      method: view.getUint16(at + 10, true),
      crc: view.getUint32(at + 16, true),
      size: view.getUint32(at + 24, true),
      central: bytes.subarray(at, at + length),
      start,
      end: directoryAt,
      dataStart,
      dataEnd: dataStart + storedSize,
    })
    at += length
  }

  const inFileOrder = byPosition(entries)
  inFileOrder.forEach((entry, n) => {
    entry.end = inFileOrder[n + 1]?.start ?? directoryAt
    if (entry.dataEnd > entry.end) throw damaged(`${entry.name} runs into the next entry`)
  })
  try {
    assertDeclaredSizesWithinLimits(
      entries
        .filter(({ name }) => !name.endsWith('/'))
        .map(({ name, size }) => ({ name, usize: size })),
    )
  } catch (error) {
    throw new FileRefusal('too-large', error instanceof Error ? error.message : String(error))
  }
  return { entries, end: bytes.subarray(endAt) }
}

const byPosition = (entries: readonly Entry[]) => [...entries].sort((a, b) => a.start - b.start)

function contentOf(entry: Entry, stored: Uint8Array): Uint8Array {
  let content = stored
  if (entry.method === DEFLATED) {
    try {
      // one byte past what it declares is already too much
      content = inflateRawSync(stored, { maxOutputLength: Math.max(1, entry.size) })
    } catch (error) {
      throw damaged(`${entry.name} cannot be inflated: ${String(error)}`)
    }
  } else if (entry.method !== STORED) {
    throw new FileRefusal('unsupported', `zip: ${entry.name} uses method ${entry.method}`)
  }
  if (content.length !== entry.size || crc32(content) !== entry.crc) {
    throw damaged(`${entry.name} is not what the archive says`)
  }
  return content
}

/** Opens a zip held in memory; throws a `FileRefusal` for one that cannot be read */
export function openZip(bytes: Uint8Array): ZipFile {
  const entries = readDirectory(bytes).entries.map((entry): ZipEntry => {
    const stored = bytes.subarray(entry.dataStart, entry.dataEnd)
    return { name: entry.name, stored, size: entry.size, read: () => contentOf(entry, stored) }
  })
  const byName = new Map(entries.map((entry) => [entry.name, entry]))
  return { entries, get: (name) => byName.get(name) }
}

/** A `slice` of a Node buffer is the same memory, and the file read must stay as it is */
const copyOf = (bytes: Uint8Array): Uint8Array => new Uint8Array(bytes)

/** The two records of an entry with new content. A stored entry stays stored. */
function packed(entry: Entry, bytes: Uint8Array, content: Uint8Array) {
  const data = entry.method === STORED ? content : deflateRawSync(content)
  const flags = entry.flags & ~FLAG_SIZES_FOLLOW
  const crc = crc32(content)
  // the header with its own name but without its extra field, which may speak of the old sizes
  const nameEnd = entry.start + LOCAL_SIZE + viewOf(bytes).getUint16(entry.start + 26, true)
  const header = copyOf(bytes.subarray(entry.start, nameEnd))
  const local = viewOf(header)
  local.setUint16(6, flags, true)
  local.setUint16(8, entry.method, true)
  local.setUint32(14, crc, true)
  local.setUint32(18, data.length, true)
  local.setUint32(22, content.length, true)
  local.setUint16(28, 0, true)
  const central = copyOf(entry.central)
  const listed = viewOf(central)
  listed.setUint16(8, flags, true)
  listed.setUint32(16, crc, true)
  listed.setUint32(20, data.length, true)
  listed.setUint32(24, content.length, true)
  return { local: [header, data], central }
}

/**
 * The archive with new content for the entries named, and everything else in it as it
 * was: the stored bytes, order, names, flags and times of the other entries, and the
 * comment. Throws for a name the archive does not have.
 */
export function replaceEntries(
  bytes: Uint8Array,
  contents: ReadonlyMap<string, Uint8Array>,
): Uint8Array {
  const { entries, end } = readDirectory(bytes)
  const inFileOrder = byPosition(entries)
  const missing = [...contents.keys()].find((name) => !entries.some((entry) => entry.name === name))
  if (missing !== undefined) throw new Error(`zip: no entry named ${missing}`)

  const chunks: Uint8Array[] = [bytes.subarray(0, inFileOrder[0]?.start ?? 0)]
  let at = chunks[0]!.length
  const add = (chunk: Uint8Array) => {
    chunks.push(chunk)
    at += chunk.length
  }
  const centrals = new Map<Entry, Uint8Array>()
  for (const entry of inFileOrder) {
    const content = contents.get(entry.name)
    const start = at
    let central: Uint8Array
    if (content === undefined) {
      add(bytes.subarray(entry.start, entry.end))
      central = copyOf(entry.central)
    } else {
      const records = packed(entry, bytes, content)
      records.local.forEach(add)
      central = records.central
    }
    viewOf(central).setUint32(42, start, true)
    centrals.set(entry, central)
  }
  const directoryAt = at
  for (const entry of entries) add(centrals.get(entry)!)
  const tail = copyOf(end)
  viewOf(tail).setUint32(12, at - directoryAt, true)
  viewOf(tail).setUint32(16, directoryAt, true)
  add(tail)

  const out = new Uint8Array(at)
  let written = 0
  for (const chunk of chunks) {
    out.set(chunk, written)
    written += chunk.length
  }
  return out
}
