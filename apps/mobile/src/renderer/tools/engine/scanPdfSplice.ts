/**
 * Scan PDFs without their pictures in WebView memory.
 *
 * pdf-lib copies an embedded JPEG unread, and PDFium carries the stream over unread when it
 * only adds text, so both can work on a stand-in: the JPEG's own header (everything they do
 * read: size, colors, EXIF turn) followed by a one-time marker. `planScanPdfSplice` then
 * says how to turn that small PDF into the real one: which of its bytes to keep, where each
 * picture file goes, and the lengths and offsets that change. The native side writes the
 * parts to disk one after another. The result is byte for byte the PDF that embedding the
 * whole pictures gives; anything unexpected throws `ScanPdfSpliceError` instead of guessing.
 */

export class ScanPdfSpliceError extends Error {
  constructor(message: string) {
    super(`scan pdf splice: ${message}`)
    this.name = 'ScanPdfSpliceError'
  }
}

/** A picture kept on disk and the stand-in that was embedded in its place. */
export interface ScanPdfStandIn {
  readonly pageId: string
  readonly sizeBytes: number
  readonly marker: string
  /** Header plus marker, exactly as embedded. */
  readonly bytes: Uint8Array
}

/** One run of the finished file: bytes given here, or a whole picture file. */
export type ScanPdfPart =
  { readonly bytes: Uint8Array } | { readonly pageId: string; readonly sizeBytes: number }

export interface ScanPdfPlan {
  readonly parts: readonly ScanPdfPart[]
  readonly sizeBytes: number
}

/**
 * Length of the JPEG header through its start-of-frame segment. `more`: the header goes on
 * past these bytes. `null`: not a JPEG both header readers (pdf-ops and pdf-lib) walk the
 * same way, so the picture has to be embedded whole.
 */
export function jpegHeaderLength(bytes: Uint8Array): number | 'more' | null {
  if (bytes.length < 2) return 'more'
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return null
  let at = 2
  for (;;) {
    if (at + 4 > bytes.length) return 'more'
    const marker = bytes[at + 1]!
    if (bytes[at] !== 0xff) return null
    // Fill bytes and markers without a length are read differently by the two.
    if (marker < 0xc0 || marker === 0xff || (marker >= 0xd0 && marker <= 0xda)) return null
    if (marker === 0xc8 || marker === 0xcc) return null
    const length = (bytes[at + 2]! << 8) | bytes[at + 3]!
    if (length < 2) return null
    const end = at + 2 + length
    if (marker <= 0xcf && marker !== 0xc4) {
      if (length < 8) return null
      return end <= bytes.length ? end : 'more'
    }
    at = end
  }
}

const encoder = new TextEncoder()

/** 128 random bits per build: a picture or a font cannot hold them by chance. */
export function newScanPdfMarkerPrefix(): string {
  const random = crypto.getRandomValues(new Uint8Array(16))
  return `IEUM-SCAN-${Array.from(random, (b) => b.toString(16).padStart(2, '0')).join('')}-`
}

export function makeScanPdfStandIn(
  prefix: string,
  index: number,
  picture: { readonly pageId: string; readonly sizeBytes: number; readonly header: Uint8Array },
): ScanPdfStandIn {
  const marker = `${prefix}${String(index).padStart(6, '0')}`
  const tail = encoder.encode(marker)
  // pdf-lib reads from the start of the underlying buffer, so this owns its buffer
  const bytes = new Uint8Array(picture.header.length + tail.length)
  bytes.set(picture.header)
  bytes.set(tail, picture.header.length)
  return { pageId: picture.pageId, sizeBytes: picture.sizeBytes, marker, bytes }
}

function indexOfBytes(hay: Uint8Array, needle: Uint8Array, from: number): number {
  const last = hay.length - needle.length
  for (
    let i = hay.indexOf(needle[0]!, from);
    i >= 0 && i <= last;
    i = hay.indexOf(needle[0]!, i + 1)
  ) {
    let k = 1
    while (k < needle.length && hay[i + k] === needle[k]) k++
    if (k === needle.length) return i
  }
  return -1
}

/** Bytes as text one char per byte, for the short ASCII runs around objects. */
function ascii(bytes: Uint8Array, from: number, to: number): string {
  let out = ''
  for (let i = Math.max(0, from); i < Math.min(to, bytes.length); i++) {
    out += String.fromCharCode(bytes[i]!)
  }
  return out
}

interface XrefEntry {
  /** Where the ten-digit offset is written. */
  readonly at: number
  readonly offset: number
}

interface Xref {
  readonly start: number
  readonly startxrefAt: number
  readonly startxrefDigits: string
  readonly entries: readonly XrefEntry[]
}

/** Reads the one classic cross-reference table both writers end the file with. */
function readXref(pdf: Uint8Array): Xref {
  const tailFrom = Math.max(0, pdf.length - 64)
  const end = /startxref(\s+)(\d+)\s+%%EOF\s*$/.exec(ascii(pdf, tailFrom, pdf.length))
  if (!end) throw new ScanPdfSpliceError('no startxref')
  const start = Number(end[2])
  const table = ascii(pdf, start, pdf.length)
  let at = 0
  const eat = (pattern: RegExp): RegExpExecArray | null => {
    pattern.lastIndex = at
    const match = pattern.exec(table)
    if (match) at = pattern.lastIndex
    return match
  }
  if (!eat(/xref\s+/y)) throw new ScanPdfSpliceError('no classic xref table')
  const entries: XrefEntry[] = []
  for (let section = eat(/(\d+) (\d+)\s+/y); section; section = eat(/(\d+) (\d+)\s+/y)) {
    const first = Number(section[1])
    const count = Number(section[2])
    for (let i = 0; i < count; i++) {
      const entryAt = start + at
      const entry = eat(/(\d{10}) (\d{5}) ([nf])\s*/y)
      if (!entry) throw new ScanPdfSpliceError(`bad xref entry ${first + i}`)
      if (entry[3] === 'f') continue
      const offset = Number(entry[1])
      const head = `${first + i} ${Number(entry[2])} obj`
      if (offset >= start || ascii(pdf, offset, offset + head.length) !== head) {
        throw new ScanPdfSpliceError(`xref entry ${first + i} does not point at its object`)
      }
      entries.push({ at: entryAt, offset })
    }
  }
  const trailer = table.slice(at)
  if (!trailer.startsWith('trailer')) throw new ScanPdfSpliceError('no trailer')
  if (/\/(Prev|XRefStm)\b/.test(trailer)) throw new ScanPdfSpliceError('more than one xref')
  return {
    start,
    startxrefAt: tailFrom + end.index + 'startxref'.length + end[1]!.length,
    startxrefDigits: end[2]!,
    entries,
  }
}

interface Edit {
  readonly from: number
  readonly to: number
  readonly part: ScanPdfPart
}

const partSize = (part: ScanPdfPart) => ('bytes' in part ? part.bytes.length : part.sizeBytes)

/** Finds one stand-in's stream and the two places its real picture changes. */
function pictureEdits(
  pdf: Uint8Array,
  standIn: ScanPdfStandIn,
  objectOffsets: readonly number[],
): Edit[] {
  const { marker, bytes } = standIn
  const fail = (why: string): never => {
    throw new ScanPdfSpliceError(`${why} (${standIn.pageId})`)
  }
  const needle = encoder.encode(marker)
  const found = indexOfBytes(pdf, needle, 0)
  if (found < 0) return fail('marker not found')
  if (indexOfBytes(pdf, needle, found + 1) >= 0) return fail('marker found twice')
  const to = found + needle.length
  const from = to - bytes.length
  if (from < 0 || indexOfBytes(pdf.subarray(from, to), bytes, 0) !== 0) {
    return fail('stand-in was rewritten')
  }
  if (!/^\r?\nendstream\b/.test(ascii(pdf, to, to + 12))) return fail('stream end not found')
  let objectAt = -1
  for (const offset of objectOffsets) if (offset <= from && offset > objectAt) objectAt = offset
  if (objectAt < 0) return fail('object not found')
  const dict = ascii(pdf, objectAt, from)
  if (!/>>\s*stream\r?\n$/.test(dict) || dict.indexOf('endobj') >= 0) return fail('not a stream')
  const lengths = [...dict.matchAll(/\/Length\s+(\d+)(?=\s*(?:\/|>>))/g)]
  if (lengths.length !== 1 || Number(lengths[0]![1]) !== bytes.length) {
    return fail('stream length does not match')
  }
  const digits = lengths[0]![1]!
  const digitsAt = objectAt + lengths[0]!.index + lengths[0]![0].length - digits.length
  return [
    {
      from: digitsAt,
      to: digitsAt + digits.length,
      part: { bytes: encoder.encode(String(standIn.sizeBytes)) },
    },
    { from, to, part: { pageId: standIn.pageId, sizeBytes: standIn.sizeBytes } },
  ]
}

/** Largest offset the ten-digit xref columns hold. */
const MAX_OFFSET = 9_999_999_999

export function planScanPdfSplice(
  pdf: Uint8Array,
  standIns: readonly ScanPdfStandIn[],
): ScanPdfPlan {
  const xref = readXref(pdf)
  const offsets = xref.entries.map((e) => e.offset)
  const pictures = standIns
    .flatMap((standIn) => pictureEdits(pdf, standIn, offsets))
    .sort((a, b) => a.from - b.from)
  for (let i = 1; i < pictures.length; i++) {
    if (pictures[i]!.from < pictures[i - 1]!.to) throw new ScanPdfSpliceError('pictures overlap')
  }
  if (pictures.length > 0 && pictures.at(-1)!.to > xref.start) {
    throw new ScanPdfSpliceError('picture after the xref')
  }

  const moved = (offset: number) =>
    pictures.reduce(
      (sum, e) => (e.to <= offset ? sum + partSize(e.part) - (e.to - e.from) : sum),
      offset,
    )
  const edits: Edit[] = [...pictures]
  for (const entry of xref.entries) {
    const next = moved(entry.offset)
    if (next > MAX_OFFSET) throw new ScanPdfSpliceError('file too large for its xref')
    edits.push({
      from: entry.at,
      to: entry.at + 10,
      part: { bytes: encoder.encode(String(next).padStart(10, '0')) },
    })
  }
  edits.push({
    from: xref.startxrefAt,
    to: xref.startxrefAt + xref.startxrefDigits.length,
    part: { bytes: encoder.encode(String(moved(xref.start))) },
  })
  edits.sort((a, b) => a.from - b.from)

  // Runs of plain bytes are joined, so the native side gets one run between two pictures.
  const parts: ScanPdfPart[] = []
  let run: Uint8Array[] = []
  const flush = () => {
    const size = run.reduce((n, b) => n + b.length, 0)
    if (size > 0) {
      const joined = new Uint8Array(size)
      let at = 0
      for (const b of run) {
        joined.set(b, at)
        at += b.length
      }
      parts.push({ bytes: joined })
    }
    run = []
  }
  let at = 0
  for (const edit of edits) {
    run.push(pdf.subarray(at, edit.from))
    if ('bytes' in edit.part) run.push(edit.part.bytes)
    else {
      flush()
      parts.push(edit.part)
    }
    at = edit.to
  }
  run.push(pdf.subarray(at))
  flush()

  const plan: ScanPdfPlan = { parts, sizeBytes: parts.reduce((n, p) => n + partSize(p), 0) }
  checkPlan(plan, standIns.length)
  return plan
}

/** Reads the finished layout back: every xref entry must land on its object. */
function checkPlan(plan: ScanPdfPlan, pictures: number): void {
  const at = (offset: number, length: number): string => {
    let start = 0
    for (const part of plan.parts) {
      const size = partSize(part)
      if (offset < start + size) {
        return 'bytes' in part ? ascii(part.bytes, offset - start, offset - start + length) : ''
      }
      start += size
    }
    return ''
  }
  const last = plan.parts.at(-1)
  if (!last || !('bytes' in last)) throw new ScanPdfSpliceError('result has no tail')
  if (plan.parts.filter((p) => 'pageId' in p).length !== pictures) {
    throw new ScanPdfSpliceError('result has the wrong number of pictures')
  }
  const tail = ascii(last.bytes, 0, last.bytes.length)
  const start = Number(/startxref\s+(\d+)\s+%%EOF\s*$/.exec(tail)?.[1] ?? -1)
  const lastFrom = plan.sizeBytes - last.bytes.length
  if (start < lastFrom || !tail.startsWith('xref', start - lastFrom)) {
    throw new ScanPdfSpliceError('result startxref is wrong')
  }
  let number = 0
  for (const line of tail.slice(start - lastFrom).split(/\r?\n|\r/)) {
    if (line.startsWith('trailer')) break
    const section = /^(\d+) (\d+)\s*$/.exec(line)
    if (section) number = Number(section[1])
    const entry = /^(\d{10}) (\d{5}) ([nf])/.exec(line)
    if (!entry) continue
    const head = `${number} ${Number(entry[2])} obj`
    if (entry[3] === 'n' && at(Number(entry[1]), head.length) !== head) {
      throw new ScanPdfSpliceError(`result xref entry ${number} is wrong`)
    }
    number++
  }
}
