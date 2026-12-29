/**
 * A CSV file as a workbook, a piece at a time (Node only).
 *
 * All the cells of a file of 46 MB at once, then their XML, then the archive
 * took 2.5 GB and ten seconds in which nothing else ran. Here the rows are read
 * from the text as they are needed, their XML goes on to be compressed on
 * another thread, and the event loop gets its turn after every piece.
 */
import { open, type FileHandle } from 'node:fs/promises'
import { Readable, Writable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { constants, crc32, createDeflateRaw, deflateRawSync } from 'node:zlib'

import {
  csvRows,
  filledWidth,
  resolveImportDelimiter,
  rowXml,
  workbookParts,
  worksheetEnd,
  worksheetStart,
} from './csv-import'
import { validateSheetName } from './xlsx-sheets'

/// Rows turned into XML before the event loop gets its turn: some 10 ms.
const ROWS_A_PIECE = 2_048

export interface CsvWorkbookOptions {
  readonly sheetName?: string
  /** For a file that says what it is (.tsv); left out, the text decides. */
  readonly delimiter?: string | undefined
}

/** Writes the text's rows to a new .xlsx at `target`; `empty`: there were none. */
export async function writeCsvWorkbook(
  target: string,
  csvText: string,
  { sheetName = 'Sheet1', delimiter }: CsvWorkbookOptions = {},
): Promise<{ empty: boolean }> {
  validateSheetName(sheetName)
  const separator = delimiter ?? resolveImportDelimiter(csvText)
  // The sheet begins with its size.
  let rows = 0
  let columns = 1
  for (const batch of csvRows(csvText, separator, ROWS_A_PIECE)) {
    rows += batch.length
    for (const row of batch) columns = Math.max(columns, filledWidth(row))
    await nextTurn()
  }
  function* pieces(): Generator<Buffer> {
    yield Buffer.from(worksheetStart(Math.max(rows, 1), columns))
    let rowNumber = 0
    for (const batch of csvRows(csvText, separator, ROWS_A_PIECE)) {
      let xml = ''
      for (const row of batch) xml += rowXml(row, (rowNumber += 1))
      yield Buffer.from(xml)
    }
    yield Buffer.from(worksheetEnd())
  }
  const file = await open(target, 'w')
  try {
    const archive = new ArchiveWriter(file)
    for (const [path, xml] of workbookParts([sheetName])) await archive.add(path, xml)
    await archive.addPieces('xl/worksheets/sheet1.xml', pieces())
    await archive.finish()
  } finally {
    await file.close()
  }
  return { empty: rows === 0 }
}

const nextTurn = (): Promise<void> => new Promise((resolve) => setImmediate(resolve))

const LOCAL_HEADER = 0x04034b50
const CENTRAL_HEADER = 0x02014b50
const END_OF_ARCHIVE = 0x06054b50
const DEFLATED = 8
const VERSION = 20
/// 1980-01-01: the archive is the same whenever it is made.
const DATE = 0x21
const UTF8_NAMES = 0x0800
const MOST_BYTES = 0xffffffff

interface ArchiveEntry {
  readonly name: Buffer
  readonly offset: number
  readonly crc: number
  readonly compressed: number
  readonly size: number
}

/** A ZIP archive written front to back; sizes go into a header once they are known. */
class ArchiveWriter {
  private readonly entries: ArchiveEntry[] = []
  private offset = 0

  constructor(private readonly file: FileHandle) {}

  async add(name: string, content: string): Promise<void> {
    const data = Buffer.from(content)
    const compressed = deflateRawSync(data)
    const entry = {
      name: Buffer.from(name),
      offset: this.offset,
      crc: crc32(data),
      compressed: compressed.length,
      size: data.length,
    }
    await this.write(localHeader(entry))
    await this.write(compressed)
    this.entries.push(entry)
  }

  async addPieces(name: string, pieces: Iterable<Buffer>): Promise<void> {
    const place = { name: Buffer.from(name), offset: this.offset }
    await this.write(localHeader({ ...place, crc: 0, compressed: 0, size: 0 }))
    const start = this.offset
    let crc = 0
    let size = 0
    function* measured(): Generator<Buffer> {
      for (const piece of pieces) {
        crc = crc32(piece, crc)
        size += piece.length
        yield piece
      }
    }
    await pipeline(
      Readable.from(measured(), { highWaterMark: 1 }),
      createDeflateRaw({ level: constants.Z_BEST_SPEED, chunkSize: 1 << 18 }),
      new Writable({
        write: (chunk: Buffer, _encoding, done) => void this.write(chunk).then(() => done(), done),
      }),
    )
    const entry = { ...place, crc, compressed: this.offset - start, size }
    if (size > MOST_BYTES || this.offset > MOST_BYTES) {
      throw new Error('CSV import rejected: the file is too large')
    }
    await this.file.write(localHeader(entry), 0, undefined, place.offset)
    this.entries.push(entry)
  }

  async finish(): Promise<void> {
    const start = this.offset
    for (const entry of this.entries) await this.write(centralHeader(entry))
    const end = Buffer.alloc(22)
    end.writeUInt32LE(END_OF_ARCHIVE, 0)
    end.writeUInt16LE(this.entries.length, 8)
    end.writeUInt16LE(this.entries.length, 10)
    end.writeUInt32LE(this.offset - start, 12)
    end.writeUInt32LE(start, 16)
    await this.write(end)
  }

  private async write(data: Buffer): Promise<void> {
    await this.file.write(data, 0, data.length, this.offset)
    this.offset += data.length
  }
}

function localHeader(entry: ArchiveEntry): Buffer {
  const header = Buffer.alloc(30)
  header.writeUInt32LE(LOCAL_HEADER, 0)
  describe(header, 4, entry)
  return Buffer.concat([header, entry.name])
}

function centralHeader(entry: ArchiveEntry): Buffer {
  const header = Buffer.alloc(46)
  header.writeUInt32LE(CENTRAL_HEADER, 0)
  header.writeUInt16LE(VERSION, 4)
  describe(header, 6, entry)
  header.writeUInt32LE(entry.offset, 42)
  return Buffer.concat([header, entry.name])
}

/// What both headers say about an entry, in the same order.
function describe(header: Buffer, at: number, { name, crc, compressed, size }: ArchiveEntry): void {
  header.writeUInt16LE(VERSION, at)
  header.writeUInt16LE(UTF8_NAMES, at + 2)
  header.writeUInt16LE(DEFLATED, at + 4)
  header.writeUInt16LE(DATE, at + 8)
  header.writeUInt32LE(crc, at + 10)
  header.writeUInt32LE(compressed, at + 14)
  header.writeUInt32LE(size, at + 18)
  header.writeUInt16LE(name.length, at + 22)
}
