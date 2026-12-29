/**
 * The container and the records of a binary Hangul file (.hwp, HWP 5): opening it with the
 * reason when that is not possible, and the records of a stream as the tree they are.
 */
import { inflateRawSync } from 'node:zlib'
import * as CFB from 'cfb'
import {
  COMPRESSED,
  DISTRIBUTION,
  ENCRYPTED,
  FILE_HEADER,
  SECTION,
  SIGNATURE,
  ensureHwp5Wasm,
  inspectHwp5WithWasm,
  pathsOf,
  recordsOf,
  sectionCount,
  streamOf,
  type HwpRecord,
  type OpenedHwp,
} from '../../../../../../hwp/src/main/hwp5-file'
import { MAX_TEXT_BYTES } from './parts'
import { FileRefusal, isOleFile, MAX_FILE_BYTES } from './zip'

export const PARA_HEADER = 66
export const PARA_TEXT = 67
export const PARA_CHAR_SHAPE = 68
export const PARA_LINE_SEG = 69
export const PARA_RANGE_TAG = 70
export const CTRL_HEADER = 71
export const LIST_HEADER = 72
export const TABLE = 77
export const CTRL_DATA = 87
export const EQUATION = 88
export const WORD_ART = 90
export const FORM_OBJECT = 91
export const MEMO_LIST = 93
/** In the document information: how changes are recorded, and one record per change */
export const TRACKING = 32
export const TRACKED_CHANGE = 96

/** Properties in the file header */
const PROPERTIES_AT = 36
const SIGNED = 0x80
/** the content is encrypted with a license or a certificate, which no password opens */
const OTHER_LOCKS = 0x10 | 0x100 | 0x400
const TRACKED = 0x4000

const SIGNATURE_STREAM = /\/_?DigitalSignature$/i
/** a second copy of the body, for viewing */
const VIEW_TEXT = /^\/ViewText\//i

export interface BinaryFile {
  opened: OpenedHwp
  sections: number
  /** the header says that the file keeps a record of changes */
  tracked: boolean
  /**
   * The body stands in the file twice. Neither the container code nor this module writes
   * both, so such a file is only read.
   */
  hasSecondBody: boolean
}

function container(bytes: Uint8Array): OpenedHwp | null {
  if (ensureHwp5Wasm()) {
    const { bytes: readable, info } = inspectHwp5WithWasm(bytes)
    return info.valid
      ? { backend: 'wasm', bytes: readable, info, compressed: info.compressed }
      : null
  }
  const cfb = CFB.read(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength), {
    type: 'buffer',
  })
  const opened: OpenedHwp = { backend: 'cfb', cfb, compressed: false }
  const header = streamOf(opened, FILE_HEADER)
  if (!header || header.toString('latin1', 0, SIGNATURE.length) !== SIGNATURE) return null
  return { ...opened, compressed: (header.readUInt32LE(PROPERTIES_AT) & COMPRESSED) !== 0 }
}

/** A stream as it lies in the container */
export const storedStream = (opened: OpenedHwp, path: string) =>
  streamOf({ ...opened, compressed: false }, path)

/** Opens a file held in memory; throws a `FileRefusal` for one that cannot be read */
export function openBinary(bytes: Uint8Array): BinaryFile {
  if (bytes.length > MAX_FILE_BYTES) throw new FileRefusal('too-large', `${bytes.length} bytes`)
  if (!isOleFile(bytes)) {
    const start = Buffer.from(bytes.subarray(0, SIGNATURE.length)).toString('latin1')
    // the format before this one begins with the same words, outside of any container
    throw new FileRefusal(start === SIGNATURE ? 'unsupported' : 'damaged', 'no container')
  }
  const opened = container(bytes)
  const header = opened && storedStream(opened, FILE_HEADER)
  if (!opened || !header || header.length < PROPERTIES_AT + 4) {
    throw new FileRefusal('damaged', 'not a Hangul file')
  }
  const properties = header.readUInt32LE(PROPERTIES_AT)
  if (properties & ENCRYPTED) throw new FileRefusal('password', 'encrypted')
  if (properties & DISTRIBUTION) throw new FileRefusal('distribution', 'distributed')
  if (properties & OTHER_LOCKS) throw new FileRefusal('unsupported', 'locked by a license')
  const paths = pathsOf(opened)
  if (properties & SIGNED || paths.some((path) => SIGNATURE_STREAM.test(path))) {
    throw new FileRefusal('signed', 'signed')
  }
  const sections = sectionCount(opened)
  if (sections === 0) throw new FileRefusal('damaged', 'no section in it')
  return {
    opened,
    sections,
    tracked: (properties & TRACKED) !== 0,
    hasSecondBody: paths.some((path) => VIEW_TEXT.test(path)),
  }
}

/** A record with the records below it */
export interface RecordNode extends HwpRecord {
  /** its place among the records of the stream */
  index: number
  children: RecordNode[]
}

export interface RecordStream {
  path: string
  data: Buffer
  records: HwpRecord[]
}

/** Reads streams of records, all of them together within the limit for text */
export class StreamReader {
  private read = 0

  constructor(private readonly opened: OpenedHwp) {}

  section(index: number): RecordStream {
    return this.stream(SECTION(index))
  }

  stream(path: string): RecordStream {
    const stored = storedStream(this.opened, path)
    if (!stored) throw new FileRefusal('damaged', `no stream ${path}`)
    const data = this.opened.compressed ? this.inflated(stored) : stored
    this.read += data.length
    if (this.read > MAX_TEXT_BYTES) throw new FileRefusal('too-large', 'too much text')
    const records = recordsOf(data)
    if (!records) throw new FileRefusal('damaged', `${path} is not a list of records`)
    return { path, data, records }
  }

  private inflated(stored: Buffer): Buffer {
    try {
      return inflateRawSync(stored, { maxOutputLength: MAX_TEXT_BYTES })
    } catch (error) {
      const isTooLarge = (error as NodeJS.ErrnoException).code === 'ERR_BUFFER_TOO_LARGE'
      throw new FileRefusal(isTooLarge ? 'too-large' : 'damaged', String(error))
    }
  }
}

/** How deep records may lie in one another. A box in a cell in a box takes a few levels each. */
const MAX_DEPTH = 400

/** The records as the tree their levels make */
export function treeOf(records: readonly HwpRecord[]): RecordNode[] {
  const roots: RecordNode[] = []
  const open: RecordNode[] = []
  records.forEach((record, index) => {
    const node: RecordNode = { ...record, index, children: [] }
    while (open.length > 0 && open.at(-1)!.level >= node.level) open.pop()
    if (open.length >= MAX_DEPTH) throw new FileRefusal('damaged', 'nested too deeply')
    const siblings = open.at(-1)?.children ?? roots
    siblings.push(node)
    open.push(node)
  })
  return roots
}

/** A record with new content, as it is written in the stream */
export function packedRecord({ tag, level }: HwpRecord, content: Buffer): Buffer {
  const isLong = content.length >= 0xfff
  const head = Buffer.alloc(isLong ? 8 : 4)
  const size = isLong ? 0xfff : content.length
  head.writeUInt32LE(((tag & 0x3ff) | ((level & 0x3ff) << 10) | (size << 20)) >>> 0, 0)
  if (isLong) head.writeUInt32LE(content.length, 4)
  return Buffer.concat([head, content])
}
