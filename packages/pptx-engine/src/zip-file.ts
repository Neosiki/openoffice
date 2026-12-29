/**
 * Zip archives in files (Node only): what is in one, and writing one from its first byte to its
 * last. Sizes and offsets of 4 GB and more are read and written the zip64 way.
 */
import { createHash } from 'node:crypto'
import type { FileHandle } from 'node:fs/promises'
import { promisify } from 'node:util'
import { inflateRaw, inflateRawSync, type ZlibOptions } from 'node:zlib'

/** An archive to read from: in a file, or in memory */
export interface Source {
  readonly size: number
  /** Exactly so many bytes; throws where there are fewer */
  read(at: number, length: number): Buffer
  /** Fills `into` from there on */
  load(into: Buffer, at: number): Promise<void>
}

export function inMemory(archive: Buffer): Source {
  const read = (at: number, length: number): Buffer => {
    if (at + length > archive.length) throw new Error('zip: the file ends early')
    return archive.subarray(at, at + length)
  }
  return {
    size: archive.length,
    read,
    load: async (into, at) => void read(at, into.length).copy(into),
  }
}

/** One file of an archive, as the directory of the archive tells. */
export interface ZipItem {
  name: string
  /** Where its own header starts; the data comes after it */
  header: number
  /** Length of the data in the archive, and unpacked */
  packed: number
  size: number
  crc: number
  deflated: boolean
}

export interface ZipDirectory {
  /** In the order of the directory, folders left out */
  items: ZipItem[]
  /** Of the directory, which names the size and the checksum of every file */
  hash: string
}

const HEADER = 0x04034b50
const HEADER_BYTES = 30
const RECORD = 0x02014b50
const RECORD_BYTES = 46
const END = 0x06054b50
const END_BYTES = 22
const END64 = 0x06064b50
const END64_BYTES = 56
const END64_LOCATOR = 0x07064b50
const LOCATOR_BYTES = 20
/** The extra field that has what does not fit into 32 bits */
const ZIP64_FIELD = 0x0001
/** In the place of a number that does not fit */
const FULL16 = 0xffff
const FULL32 = 0xffffffff

const FLAG_ENCRYPTED = 0x1
const FLAG_UTF8 = 0x800
const STORED = 0
const DEFLATED = 8
const DOS_FOLDER = 0x10

/** Ten thousand records take a megabyte or two */
const LONGEST_DIRECTORY = 64 * 1024 * 1024

const u64 = (from: Buffer, at: number): number => Number(from.readBigUInt64LE(at))

export function readDirectory(file: Pick<Source, 'size' | 'read'>): ZipDirectory {
  const { at, length, count } = findDirectory(file)
  if (length > LONGEST_DIRECTORY || at + length > file.size)
    throw new Error('zip: corrupt central directory')
  const records = file.read(at, length)
  // A file named twice is the later one, in the place of the first
  const items = new Map<string, ZipItem>()
  let record = 0
  for (let i = 0; i < count; i++) {
    if (record + RECORD_BYTES > length || records.readUInt32LE(record) !== RECORD)
      throw new Error('zip: corrupt central directory')
    const nameAt = record + RECORD_BYTES
    const extraAt = nameAt + records.readUInt16LE(record + 28)
    const extraEnd = extraAt + records.readUInt16LE(record + 30)
    const name = tidyName(records.toString('utf8', nameAt, extraAt))
    const method = records.readUInt16LE(record + 10)
    const item: ZipItem = {
      name,
      size: records.readUInt32LE(record + 24),
      packed: records.readUInt32LE(record + 20),
      header: records.readUInt32LE(record + 42),
      crc: records.readUInt32LE(record + 16),
      deflated: method === DEFLATED,
    }
    readZip64Field(records.subarray(extraAt, extraEnd), item)
    const folder = (records.readUInt32LE(record + 38) & DOS_FOLDER) !== 0 || name.endsWith('/')
    if (!folder) {
      if (records.readUInt16LE(record + 8) & FLAG_ENCRYPTED)
        throw new Error('zip: encrypted entries are not supported')
      if (method !== STORED && method !== DEFLATED)
        throw new Error(`zip: unsupported compression method ${method} for ${name}`)
      if (item.header + HEADER_BYTES + item.packed > at)
        throw new Error(`zip: ${name} declares ${item.packed} bytes outside the archive`)
      items.set(name, item)
    }
    record = extraEnd + records.readUInt16LE(record + 32)
  }
  return { items: [...items.values()], hash: hashOf(records) }
}

const hashOf = (directory: Uint8Array): string =>
  createHash('sha256').update(directory).digest('hex')

function findDirectory(file: Pick<Source, 'size' | 'read'>): {
  at: number
  length: number
  count: number
} {
  const length = Math.min(file.size, LOCATOR_BYTES + END_BYTES + FULL16)
  const tail = file.read(file.size - length, length)
  for (let end = length - END_BYTES; end >= 0; end--) {
    // A comment may have the four bytes in it too, but it does not end with the file then
    if (tail.readUInt32LE(end) !== END) continue
    if (end + END_BYTES + tail.readUInt16LE(end + 20) !== length) continue
    const directory = {
      count: tail.readUInt16LE(end + 10),
      length: tail.readUInt32LE(end + 12),
      at: tail.readUInt32LE(end + 16),
    }
    const full =
      directory.count === FULL16 || directory.length === FULL32 || directory.at === FULL32
    if (!full) return directory
    const locator = end - LOCATOR_BYTES
    if (locator < 0 || tail.readUInt32LE(locator) !== END64_LOCATOR) return directory
    const end64 = file.read(u64(tail, locator + 8), END64_BYTES)
    if (end64.readUInt32LE(0) !== END64) throw new Error('zip: corrupt zip64 directory')
    return { count: u64(end64, 32), length: u64(end64, 40), at: u64(end64, 48) }
  }
  throw new Error('zip: end of central directory not found')
}

/** Of the numbers that did not fit, the field has the values, in this order. */
function readZip64Field(extra: Buffer, item: ZipItem): void {
  for (let at = 0; at + 4 <= extra.length; at += 4 + extra.readUInt16LE(at + 2)) {
    if (extra.readUInt16LE(at) !== ZIP64_FIELD) continue
    let value = at + 4
    for (const key of ['size', 'packed', 'header'] as const) {
      if (item[key] !== FULL32) continue
      if (value + 8 > extra.length) throw new Error('zip: corrupt central directory')
      item[key] = u64(extra, value)
      value += 8
    }
    return
  }
}

/** The path a name means, as the reader of small decks (JSZip) has it. */
function tidyName(name: string): string {
  if (!/(^|\/)\.{0,2}(\/|$)/.test(name)) return name
  const steps: string[] = []
  const names = name.split('/')
  names.forEach((step, i) => {
    if (step === '.' || (step === '' && i > 0 && i < names.length - 1)) return
    if (step === '..') steps.pop()
    else steps.push(step)
  })
  return steps.join('/')
}

/** Where the data of a file starts. `header` = its header, from the start of it on. */
export function dataStart(item: ZipItem, header: Buffer): number {
  if (header.length < HEADER_BYTES || header.readUInt32LE(0) !== HEADER)
    throw new Error(`zip: corrupt local header for ${item.name}`)
  // The names and fields here are not always those of the directory
  return item.header + HEADER_BYTES + header.readUInt16LE(26) + header.readUInt16LE(28)
}
dataStart.needs = HEADER_BYTES

type Unpacked = Pick<ZipItem, 'name' | 'size' | 'deflated'>

const inflateAside = promisify<Buffer, ZlibOptions, Buffer>(inflateRaw)

/** Unpacks data, and refuses to give more or less than the directory says. */
export function unpack(item: Unpacked, data: Buffer): Buffer {
  if (!item.deflated) return complete(item, data)
  try {
    data = inflateRawSync(data, atMost(item))
  } catch (error) {
    throw notInflated(item, error)
  }
  return complete(item, data)
}

/** The same on another thread */
export async function unpackAside(item: Unpacked, data: Buffer): Promise<Buffer> {
  if (!item.deflated) return complete(item, data)
  try {
    data = await inflateAside(data, atMost(item))
  } catch (error) {
    throw notInflated(item, error)
  }
  return complete(item, data)
}

const atMost = ({ size }: Unpacked): ZlibOptions => ({ maxOutputLength: Math.max(1, size) })

function notInflated({ name, size }: Unpacked, error: unknown): Error {
  const longer = (error as NodeJS.ErrnoException).code === 'ERR_BUFFER_TOO_LARGE'
  const what = longer
    ? `declares ${size} uncompressed bytes but inflates past that`
    : `cannot be inflated: ${(error as Error).message}`
  return new Error(`zip rejected: part ${name} ${what}`, { cause: error })
}

function complete({ name, size }: Unpacked, bytes: Buffer): Buffer {
  if (bytes.length !== size)
    throw new Error(`zip: part ${name} has ${bytes.length} bytes, not ${size}`)
  return bytes
}

const WRITE_AT_ONCE = 1024 * 1024

export class ZipWriter {
  private at = 0
  private count = 0
  private readonly records: Buffer[] = []
  private waiting: Uint8Array[] = []
  private waitingBytes = 0

  constructor(private readonly file: FileHandle) {}

  /** Starts a file, of which the data comes through `write`. */
  async add({ name, packed, size, crc, deflated }: Omit<ZipItem, 'header'>): Promise<ZipItem> {
    const header = this.at
    const nameBytes = Buffer.from(name, 'utf8')
    const wide = size >= FULL32 || packed >= FULL32
    const far = header >= FULL32
    const common = Buffer.alloc(26)
    common.writeUInt16LE(wide ? 45 : 20, 0)
    common.writeUInt16LE(nameBytes.length === name.length ? 0 : FLAG_UTF8, 2)
    common.writeUInt16LE(deflated ? DEFLATED : STORED, 4)
    // 1 January 1980, as in the files of PowerPoint
    common.writeUInt16LE(0x21, 8)
    common.writeUInt32LE(crc, 10)
    common.writeUInt32LE(wide ? FULL32 : packed, 14)
    common.writeUInt32LE(wide ? FULL32 : size, 18)
    common.writeUInt16LE(nameBytes.length, 22)

    const sizes = wide ? [size, packed] : []
    const headerExtra = zip64Field(sizes)
    common.writeUInt16LE(headerExtra.length, 24)
    await this.write(Buffer.concat([uint32(HEADER), common, nameBytes, headerExtra]))

    const recordExtra = zip64Field(far ? [...sizes, header] : sizes)
    common.writeUInt16LE(wide || far ? 45 : 20, 0)
    common.writeUInt16LE(recordExtra.length, 24)
    const rest = Buffer.alloc(14)
    rest.writeUInt32LE(far ? FULL32 : header, 10)
    const madeBy = common.subarray(0, 2)
    this.records.push(uint32(RECORD), madeBy, common, rest, nameBytes, recordExtra)
    this.count++
    return { name, header, packed, size, crc, deflated }
  }

  async write(bytes: Uint8Array): Promise<void> {
    this.at += bytes.length
    this.waiting.push(bytes)
    this.waitingBytes += bytes.length
    if (this.waitingBytes >= WRITE_AT_ONCE) await this.flush()
  }

  private async flush(): Promise<void> {
    const bytes = this.waiting.length === 1 ? this.waiting[0]! : Buffer.concat(this.waiting)
    this.waiting = []
    this.waitingBytes = 0
    for (let done = 0; done < bytes.length;)
      done += (await this.file.write(bytes, done)).bytesWritten
  }

  /** Writes the directory, and resolves with its hash. */
  async end({ zip64 = false } = {}): Promise<string> {
    const { at, count } = this
    const directory = Buffer.concat(this.records)
    await this.write(directory)
    if (zip64 || count >= FULL16 || at >= FULL32 || directory.length >= FULL32) {
      const end64 = Buffer.alloc(END64_BYTES + LOCATOR_BYTES)
      end64.writeUInt32LE(END64, 0)
      end64.writeUInt32LE(END64_BYTES - 12, 4)
      end64.writeUInt16LE(45, 12)
      end64.writeUInt16LE(45, 14)
      for (const [i, value] of [count, count, directory.length, at].entries())
        end64.writeBigUInt64LE(BigInt(value), 24 + 8 * i)
      end64.writeUInt32LE(END64_LOCATOR, END64_BYTES)
      end64.writeBigUInt64LE(BigInt(this.at), END64_BYTES + 8)
      end64.writeUInt32LE(1, END64_BYTES + 16)
      await this.write(end64)
    }
    const end = Buffer.alloc(END_BYTES)
    end.writeUInt32LE(END, 0)
    end.writeUInt16LE(Math.min(count, FULL16), 8)
    end.writeUInt16LE(Math.min(count, FULL16), 10)
    end.writeUInt32LE(Math.min(directory.length, FULL32), 12)
    end.writeUInt32LE(Math.min(at, FULL32), 16)
    await this.write(end)
    await this.flush()
    return hashOf(directory)
  }
}

function uint32(value: number): Buffer {
  const bytes = Buffer.alloc(4)
  bytes.writeUInt32LE(value)
  return bytes
}

function zip64Field(values: number[]): Buffer {
  if (!values.length) return Buffer.alloc(0)
  const field = Buffer.alloc(4 + 8 * values.length)
  field.writeUInt16LE(ZIP64_FIELD, 0)
  field.writeUInt16LE(8 * values.length, 2)
  for (const [i, value] of values.entries()) field.writeBigUInt64LE(BigInt(value), 4 + 8 * i)
  return field
}
