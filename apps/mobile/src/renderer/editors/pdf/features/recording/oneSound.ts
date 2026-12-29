/**
 * A recording as one Ogg Opus file. The recorder begins a new file whenever it goes on after it was
 * cut off (`packages/voice-recorder`), and the document keeps one sound that every player takes:
 * several streams in a row are allowed in a file, but most players stop after the first.
 *
 * The packets stay as they are; only the pages that carry them are numbered on. A join is heard up
 * to 27 ms later than the recorder counts it, as the end of one file is filled up to a whole packet
 * and the next one starts with the delay of its encoder.
 */

const HEADER = 27
const CONTINUED = 1
const FIRST = 2
const LAST = 4
/** Samples in a millisecond: Opus counts at 48 kHz whatever went in. */
const PER_MS = 48
const TWO_32 = 2 ** 32

export interface OneSound {
  readonly bytes: Uint8Array<ArrayBuffer>
  readonly durationMs: number
}

interface Page {
  /** The whole page, in the file it came from */
  readonly bytes: Uint8Array
  readonly granule: number
  readonly last: boolean
  readonly packets: readonly Uint8Array[]
}

const CRC = Uint32Array.from({ length: 256 }, (_, i) => {
  let r = i << 24
  for (let bit = 0; bit < 8; bit++) r = r & 0x80000000 ? (r << 1) ^ 0x04c11db7 : r << 1
  return r
})

/** Of a page, as if the place of the checksum held zeros. */
function checksum(page: Uint8Array): number {
  let r = 0
  for (let i = 0; i < page.length; i++) {
    const byte = i >= 22 && i < 26 ? 0 : page[i]!
    r = (r << 8) ^ CRC[((r >>> 24) ^ byte) & 0xff]!
  }
  return r >>> 0
}

const viewOf = (bytes: Uint8Array): DataView =>
  new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)

const startsWith = (bytes: Uint8Array, text: string): boolean =>
  bytes.length >= text.length && [...text].every((c, i) => bytes[i] === c.charCodeAt(0))

/** The page that begins at `at`; null when none does, or not a whole one. */
function pageAt(file: Uint8Array, at: number): Page | null {
  if (!startsWith(file.subarray(at, at + 5), 'OggS\0')) return null
  const count = file[at + 26]
  if (count === undefined || at + HEADER + count > file.length) return null
  const packets: Uint8Array[] = []
  let from = at + HEADER + count
  let to = from
  for (let i = 0; i < count; i++) {
    const size = file[at + HEADER + i]!
    to += size
    if (size === 255) continue
    packets.push(file.subarray(from, to))
    from = to
  }
  if (to > file.length) return null
  const bytes = file.subarray(at, to)
  const view = viewOf(bytes)
  if (view.getUint32(22, true) !== checksum(bytes)) return null
  // The recorder never spreads a packet over two pages.
  if (from !== to || bytes[5]! & CONTINUED) throw new Error('oneSound: not a file of the recorder')
  return {
    bytes,
    granule: view.getUint32(6, true) + view.getUint32(10, true) * TWO_32,
    last: (bytes[5]! & LAST) !== 0,
    packets,
  }
}

/** Every whole page. A file may end anywhere, and may be damaged: what does not fit is passed by. */
function pagesOf(file: Uint8Array): Page[] {
  const pages: Page[] = []
  for (let at = 0; at + HEADER <= file.length;) {
    const page = pageAt(file, at)
    if (page) {
      pages.push(page)
      at += page.bytes.length
      continue
    }
    at = file.indexOf(0x4f, at + 1)
    if (at < 0) break
  }
  return pages
}

/** How many samples a packet holds (RFC 6716, 3.1). */
function samplesOf(packet: Uint8Array): number {
  const toc = packet[0]
  if (toc === undefined) return 0
  const kind = toc >> 3
  const frame =
    kind < 12
      ? [480, 960, 1920, 2880][kind & 3]!
      : kind < 16
        ? [480, 960][kind & 1]!
        : 120 << (kind & 3)
  return frame * ([1, 2, 2][toc & 3] ?? (packet[1] ?? 0) & 63)
}

const isHead = ({ packets }: Page): boolean => startsWith(packets[0] ?? new Uint8Array(), 'Opus')

export function oneSound(files: readonly Uint8Array[]): OneSound {
  const found = files.map(pagesOf)
  // The settings of the encoder are the same in each of them.
  const head = found
    .map((pages) => pages.filter(isHead))
    .find(([first]) => first && startsWith(first.packets[0]!, 'OpusHead'))
  if (!head) throw new Error('oneSound: no sound of the recorder')
  const preSkip = viewOf(head[0]!.packets[0]!).getUint16(10, true)

  const sounds = found.map((pages) => pages.filter((page) => !isHead(page)))
  const written: { page: Page; granule: number }[] = []
  /** Where the file being written ends so far, with its last packet whole */
  let end = 0
  let granule = 0
  for (const pages of sounds) {
    const start = end
    for (const page of pages) {
      const held = page.packets.reduce((sum, packet) => sum + samplesOf(packet), 0)
      // The last page of a file says where its sound ends, which is within its last packet.
      // Others may say more than was found so far: a page before them is lost.
      granule = start + page.granule
      end = page.last ? Math.max(end + held, granule) : granule
      written.push({ page, granule: end })
    }
  }
  // Only the very end is cut to the sample.
  if (written.length > 0) written.at(-1)!.granule = granule

  const pages = [...head.map((page) => ({ page, granule: 0 })), ...written]
  const bytes = new Uint8Array(pages.reduce((sum, { page }) => sum + page.bytes.length, 0))
  const serial = viewOf(head[0]!.bytes).getUint32(14, true)
  let at = 0
  for (const [i, { page, granule }] of pages.entries()) {
    const copy = bytes.subarray(at, at + page.bytes.length)
    copy.set(page.bytes)
    const view = viewOf(copy)
    copy[5] = (i === 0 ? FIRST : 0) | (i === pages.length - 1 && i >= head.length ? LAST : 0)
    view.setUint32(6, granule % TWO_32, true)
    view.setUint32(10, Math.floor(granule / TWO_32), true)
    view.setUint32(14, serial, true)
    view.setUint32(18, i, true)
    view.setUint32(22, checksum(copy), true)
    at += copy.length
  }
  return { bytes, durationMs: Math.max(0, Math.round((granule - preSkip) / PER_MS)) }
}
