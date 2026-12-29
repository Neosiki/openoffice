/**
 * Office files made in memory for the bundle-files tests, and a reading of the zip
 * around them that shares no code with what is tested.
 */
import { crc32, deflateRawSync, inflateRawSync } from 'node:zlib'

export interface PackedEntry {
  name: string
  data: string | Uint8Array
  /** kept as it is (method 0) instead of deflated */
  stored?: boolean
  /** the sizes follow the data (flag bit 3), as writers that stream leave them */
  streamed?: boolean
  /** an extra field of the local header only, as Office leaves room for growth */
  localExtra?: Uint8Array
  /** an extra field of the central directory only */
  centralExtra?: Uint8Array
  /** MS-DOS time and date */
  time?: number
  date?: number
  flags?: number
  /** what the headers claim instead of the real size */
  claims?: number
  /** a CRC that is not the data's */
  crc?: number
  method?: number
}

const bytesOf = (data: string | Uint8Array): Buffer =>
  typeof data === 'string' ? Buffer.from(data, 'utf8') : Buffer.from(data)

/** A zip with full control over what each header says */
export function packZip(entries: readonly PackedEntry[], comment = ''): Uint8Array {
  const locals: Buffer[] = []
  const centrals: Buffer[] = []
  let at = 0
  for (const entry of entries) {
    const plain = bytesOf(entry.data)
    const stored = entry.stored ? plain : deflateRawSync(plain)
    const method = entry.method ?? (entry.stored ? 0 : 8)
    const flags = (entry.flags ?? 0) | (entry.streamed ? 8 : 0)
    const crc = entry.crc ?? crc32(plain)
    const size = entry.claims ?? plain.length
    const name = Buffer.from(entry.name, 'utf8')
    const localExtra = Buffer.from(entry.localExtra ?? [])
    const centralExtra = Buffer.from(entry.centralExtra ?? [])

    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(flags, 6)
    local.writeUInt16LE(method, 8)
    local.writeUInt16LE(entry.time ?? 0x6000, 10)
    local.writeUInt16LE(entry.date ?? 0x5b9b, 12)
    if (!entry.streamed) {
      local.writeUInt32LE(crc, 14)
      local.writeUInt32LE(stored.length, 18)
      local.writeUInt32LE(size, 22)
    }
    local.writeUInt16LE(name.length, 26)
    local.writeUInt16LE(localExtra.length, 28)
    const record = [local, name, localExtra, stored]
    if (entry.streamed) {
      const descriptor = Buffer.alloc(16)
      descriptor.writeUInt32LE(0x08074b50, 0)
      descriptor.writeUInt32LE(crc, 4)
      descriptor.writeUInt32LE(stored.length, 8)
      descriptor.writeUInt32LE(size, 12)
      record.push(descriptor)
    }

    const central = Buffer.alloc(46)
    central.writeUInt32LE(0x02014b50, 0)
    central.writeUInt16LE(45, 4)
    central.writeUInt16LE(20, 6)
    central.writeUInt16LE(flags, 8)
    central.writeUInt16LE(method, 10)
    central.writeUInt16LE(entry.time ?? 0x6000, 12)
    central.writeUInt16LE(entry.date ?? 0x5b9b, 14)
    central.writeUInt32LE(crc, 16)
    central.writeUInt32LE(stored.length, 20)
    central.writeUInt32LE(size, 24)
    central.writeUInt16LE(name.length, 28)
    central.writeUInt16LE(centralExtra.length, 30)
    central.writeUInt32LE(at, 42)
    centrals.push(central, name, centralExtra)
    locals.push(...record)
    at += record.reduce((sum, part) => sum + part.length, 0)
  }
  const directory = Buffer.concat(centrals)
  const tail = Buffer.from(comment, 'utf8')
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(entries.length, 8)
  end.writeUInt16LE(entries.length, 10)
  end.writeUInt32LE(directory.length, 12)
  end.writeUInt32LE(at, 16)
  end.writeUInt16LE(tail.length, 20)
  return new Uint8Array(Buffer.concat([...locals, directory, end, tail]))
}

export interface ZipRecord {
  name: string
  flags: number
  method: number
  time: number
  date: number
  /** the whole local record: header, data and what follows the data */
  record: Buffer
  /** the data as stored */
  stored: Buffer
  content: Buffer
}

/** What a zip holds, read from its central directory */
export function zipRecords(bytes: Uint8Array): ZipRecord[] {
  const zip = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let end = zip.length - 22
  while (zip.readUInt32LE(end) !== 0x06054b50) end--
  const count = zip.readUInt16LE(end + 10)
  const directory = zip.readUInt32LE(end + 16)
  const heads: { at: number; name: string; local: number }[] = []
  let at = directory
  for (let n = 0; n < count; n++) {
    const nameLength = zip.readUInt16LE(at + 28)
    heads.push({
      at,
      name: zip.toString('utf8', at + 46, at + 46 + nameLength),
      local: zip.readUInt32LE(at + 42),
    })
    at += 46 + nameLength + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32)
  }
  const starts = [...heads.map((head) => head.local), directory].sort((a, b) => a - b)
  return heads.map((head) => {
    const size = zip.readUInt32LE(head.at + 20)
    const method = zip.readUInt16LE(head.at + 10)
    const data =
      head.local + 30 + zip.readUInt16LE(head.local + 26) + zip.readUInt16LE(head.local + 28)
    const stored = zip.subarray(data, data + size)
    return {
      name: head.name,
      flags: zip.readUInt16LE(head.at + 8),
      method,
      time: zip.readUInt16LE(head.at + 12),
      date: zip.readUInt16LE(head.at + 14),
      record: zip.subarray(head.local, starts[starts.indexOf(head.local) + 1]),
      stored,
      content: method === 8 ? inflateRawSync(stored) : stored,
    }
  })
}

/** The text of one entry */
export function partOf(bytes: Uint8Array, name: string): string {
  const found = zipRecords(bytes).find((record) => record.name === name)
  if (!found) throw new Error(`no ${name}`)
  return found.content.toString('utf8')
}

/** The names of the entries whose stored bytes differ between two files with the same entries */
export function changedParts(before: Uint8Array, after: Uint8Array): string[] {
  const was = zipRecords(before)
  const now = zipRecords(after)
  if (was.map((r) => r.name).join('\n') !== now.map((r) => r.name).join('\n')) {
    throw new Error('the entries or their order changed')
  }
  return was.filter((record, n) => !record.record.equals(now[n]!.record)).map((r) => r.name)
}

/** Every tag of an XML part in order, attributes included, without the characters between them */
export function markupOf(xml: string): string[] {
  return xml.match(/<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<(?:"[^"]*"|'[^']*'|[^"'>])*>/g) ?? []
}
