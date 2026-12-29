/**
 * Reads of a font file what laying text out needs: the character map, the advances, the kerning
 * and a few numbers about lines. The tables stay as they are in the file and are looked up in place.
 *
 * opentype.js makes an object of every character, glyph and pair instead. For a Korean font that is
 * 80MB of memory and a tenth of a second or two, and a deck may be set in twenty of them.
 */
import { closeSync, openSync, readSync } from 'node:fs'
import { sfntTables, tagOf } from '@genoffice/pptx-render'

export interface FaceGlyph {
  index: number
  advanceWidth: number
}

export interface Axis {
  tag: string
  minValue: number
  defaultValue: number
  maxValue: number
}

/** The parts of an opentype.js font that text metrics use, by the same names. */
export interface Face {
  unitsPerEm: number
  /** hhea */
  ascender: number
  descender: number
  outlinesFormat: 'truetype' | 'cff'
  tables: {
    os2?: {
      usWeightClass: number
      fsSelection: number
      sTypoAscender: number
      sTypoDescender: number
      sTypoLineGap: number
      usWinAscent: number
      usWinDescent: number
      panose: number[]
    }
    hhea: { lineGap: number }
    post?: { italicAngle: number }
    /** The axes of a variable face */
    fvar?: { axes: Axis[] }
    /** Its advances depend on them */
    hvar?: object
  }
  variation?: { getTransform(glyph: FaceGlyph, coords: Record<string, number>): FaceGlyph }
  /** 0 = the face has no glyph for it */
  charToGlyphIndex(char: string): number
  charToGlyph(char: string): FaceGlyph
  /** What the face's own `kern` table adds between two characters (font units); null without one */
  kernValue(left: string, right: string): number | null
  /** Kerning as a shaper applies it: GPOS pairs where the face has them, else those of `kern` */
  getKerningValue(left: FaceGlyph, right: FaceGlyph): number
}

const RECORD = 16
const MOST_TABLES = 256

/** A font file of the tables of the face whose directory is at `offset`, those `keep` picks. */
function fileOf(
  path: string,
  offset: number,
  keep: (tag: string) => 'whole' | 'empty' | undefined,
) {
  const fd = openSync(path, 'r')
  try {
    const read = (at: number, length: number): Buffer => {
      const bytes = Buffer.alloc(length)
      readSync(fd, bytes, 0, length, at)
      return bytes
    }
    const count = read(offset, 12).readUInt16BE(4)
    if (!count || count > MOST_TABLES) throw new Error('no table directory')
    const directory = read(offset, 12 + RECORD * count)
    const records: Buffer[] = []
    for (let at = 12; at < directory.length; at += RECORD)
      if (keep(directory.toString('latin1', at, at + 4)))
        records.push(directory.subarray(at, at + RECORD))
    const head = directory.subarray(0, 12)
    head.writeUInt16BE(records.length, 4)
    let end = 12 + RECORD * records.length
    const tables = records.map((record) => {
      const table =
        keep(record.toString('latin1', 0, 4)) === 'whole'
          ? read(record.readUInt32BE(8), record.readUInt32BE(12))
          : Buffer.alloc(0)
      record.writeUInt32BE(end, 8)
      record.writeUInt32BE(table.length, 12)
      end += table.length
      return table
    })
    return Buffer.concat([head, ...records, ...tables])
  } finally {
    closeSync(fd)
  }
}

/**
 * The face whose table directory is at `offset` in a font file, as a file of its own with only the
 * tables asked for. The rest are in its directory, with nothing in them.
 */
export function readTables(path: string, offset: number, wanted: readonly string[]): DataView {
  const file = fileOf(path, offset, (tag) => (wanted.includes(tag) ? 'whole' : 'empty'))
  return new DataView(file.buffer, file.byteOffset, file.byteLength)
}

/** The same without a word of the rest, for a reader that would take them for tables. */
export function copyTables(path: string, offset: number, wanted: readonly string[]): ArrayBuffer {
  const file = fileOf(path, offset, (tag) => (wanted.includes(tag) ? 'whole' : undefined))
  return file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer
}

/** The tables of a file of readTables, each by itself; empty where it was not asked for one. */
function tablesOf(file: DataView): Map<string, DataView> {
  const starts = [...sfntTables(file, 0)].sort((a, b) => a[1] - b[1])
  return new Map(
    starts.map(([tag, at], i) => {
      const end = starts[i + 1]?.[1] ?? file.byteLength
      return [tag, new DataView(file.buffer, file.byteOffset + at, end - at)]
    }),
  )
}

type CharMap = (code: number) => number

/** The one of a face's maps opentype.js would take: the last that is Unicode's, a symbol font's or
 *  the Mac's. */
function charMap(cmap: DataView): CharMap {
  for (let i = cmap.getUint16(2) - 1; i >= 0; i--) {
    const platform = cmap.getUint16(4 + 8 * i)
    const encoding = cmap.getUint16(6 + 8 * i)
    const known =
      platform === 3
        ? encoding === 0 || encoding === 1 || encoding === 10
        : platform === 0
          ? encoding < 5 || encoding === 6
          : platform === 1 && encoding === 0
    if (!known) continue
    const at = cmap.getUint32(8 + 8 * i)
    switch (cmap.getUint16(at)) {
      case 0:
        return (code) => (code < 256 ? cmap.getUint8(at + 6 + code) : 0)
      case 4:
        return segments(cmap, at)
      case 6: {
        const first = cmap.getUint16(at + 6)
        const count = cmap.getUint16(at + 8)
        return (code) =>
          code >= first && code < first + count ? cmap.getUint16(at + 10 + 2 * (code - first)) : 0
      }
      case 12:
        return groups(cmap, at, true)
      case 13:
        return groups(cmap, at, false)
    }
    break
  }
  throw new Error('no character map')
}

/** Format 4 */
function segments(cmap: DataView, at: number): CharMap {
  const twice = cmap.getUint16(at + 6)
  const ends = at + 14
  const starts = ends + 2 + twice
  const deltas = starts + twice
  const offsets = deltas + twice
  return (code) => {
    if (code >= 0xffff) return 0
    let low = 0
    let high = twice / 2 - 1
    while (low < high) {
      const mid = (low + high) >> 1
      if (cmap.getUint16(ends + 2 * mid) < code) low = mid + 1
      else high = mid
    }
    const first = cmap.getUint16(starts + 2 * low)
    if (code < first || code > cmap.getUint16(ends + 2 * low)) return 0
    const delta = cmap.getUint16(deltas + 2 * low)
    const place = offsets + 2 * low
    const offset = cmap.getUint16(place)
    if (!offset) return (code + delta) & 0xffff
    const entry = place + offset + 2 * (code - first)
    const glyph = entry + 2 <= cmap.byteLength ? cmap.getUint16(entry) : 0
    return glyph && (glyph + delta) & 0xffff
  }
}

/** Formats 12 (one glyph after another) and 13 (one glyph for all) */
function groups(cmap: DataView, at: number, running: boolean): CharMap {
  const count = cmap.getUint32(at + 12)
  return (code) => {
    let low = 0
    let high = count - 1
    while (low <= high) {
      const mid = (low + high) >> 1
      const group = at + 16 + 12 * mid
      const first = cmap.getUint32(group)
      if (code < first) high = mid - 1
      else if (code > cmap.getUint32(group + 4)) low = mid + 1
      else return cmap.getUint32(group + 8) + (running ? code - first : 0)
    }
    return 0
  }
}

type PairValue = (left: number, right: number) => number

/** The pairs of the first subtable of `kern`, which is the one PowerPoint and opentype.js read. */
function kernPairs(kern: DataView): PairValue | undefined {
  if (kern.byteLength < 4) return undefined
  // Windows: version, count, then version, length, coverage. Apple: 32-bit version and count,
  // then length, coverage, tuple
  const at = kern.getUint16(0) === 0 ? 4 + 6 : 8 + 8
  if (kern.byteLength < at + 8) return undefined
  const count = Math.min(kern.getUint16(at), Math.floor((kern.byteLength - at - 8) / 6))
  if (!count) return undefined
  const pairAt = (n: number): number => kern.getUint32(at + 8 + 6 * n)
  const valueAt = (n: number): number => kern.getInt16(at + 12 + 6 * n)
  let n = 1
  while (n < count && pairAt(n - 1) < pairAt(n)) n++
  if (n < count) {
    // Elephant has its pairs in no order
    const all = new Map<number, number>()
    for (let k = 0; k < count; k++) all.set(pairAt(k), valueAt(k))
    return (left, right) => all.get(left * 0x10000 + right) ?? 0
  }
  return (left, right) => {
    const pair = left * 0x10000 + right
    let low = 0
    let high = count - 1
    while (low <= high) {
      const mid = (low + high) >> 1
      const here = pairAt(mid)
      if (here === pair) return valueAt(mid)
      if (here < pair) low = mid + 1
      else high = mid - 1
    }
    return 0
  }
}

/** Index of a glyph in a coverage table; -1 = not in it. */
function coverage(gpos: DataView, at: number, glyph: number): number {
  const ranges = gpos.getUint16(at) === 2
  const size = ranges ? 6 : 2
  let low = 0
  let high = gpos.getUint16(at + 2) - 1
  while (low <= high) {
    const mid = (low + high) >> 1
    const entry = at + 4 + size * mid
    const first = gpos.getUint16(entry)
    const last = ranges ? gpos.getUint16(entry + 2) : first
    if (glyph < first) high = mid - 1
    else if (glyph > last) low = mid + 1
    else return ranges ? gpos.getUint16(entry + 4) + glyph - first : mid
  }
  return -1
}

/** Class of a glyph; 0 = none of its own. */
function classOf(gpos: DataView, at: number, glyph: number): number {
  if (gpos.getUint16(at) === 1) {
    const n = glyph - gpos.getUint16(at + 2)
    return n >= 0 && n < gpos.getUint16(at + 4) ? gpos.getUint16(at + 6 + 2 * n) : 0
  }
  let low = 0
  let high = gpos.getUint16(at + 2) - 1
  while (low <= high) {
    const mid = (low + high) >> 1
    const entry = at + 4 + 6 * mid
    if (glyph < gpos.getUint16(entry)) high = mid - 1
    else if (glyph > gpos.getUint16(entry + 2)) low = mid + 1
    else return gpos.getUint16(entry + 4)
  }
  return 0
}

const DFLT = tagOf('DFLT')
const LATN = tagOf('latn')
const KERN = tagOf('kern')
/** What a font file with CFF outlines begins with */
const OTTO = tagOf('OTTO')
const PAIRS = 2
const EXTENSION = 9
const X_ADVANCE = 4
const bits = (format: number): number => {
  let n = 0
  for (let f = format; f; f >>= 1) n += f & 1
  return n
}

/** Pair kerning of GPOS: the `kern` feature of the default script. */
function gposPairs(gpos: DataView): PairValue | undefined {
  const u16 = (at: number): number => gpos.getUint16(at)
  const scripts = u16(4)
  let script = 0
  for (let i = 0; i < u16(scripts); i++) {
    const name = gpos.getUint32(scripts + 2 + 6 * i)
    if (name !== DFLT && name !== LATN) continue
    script = scripts + u16(scripts + 6 + 6 * i)
    if (name === DFLT) break
  }
  if (!script || !u16(script)) return undefined
  const language = script + u16(script)
  const features = u16(6)
  const lookups = u16(8)
  const tables: number[] = []
  for (let i = 0; i < u16(language + 4); i++) {
    const record = features + 2 + 6 * u16(language + 6 + 2 * i)
    if (gpos.getUint32(record) !== KERN) continue
    const feature = features + u16(record + 4)
    for (let k = 0; k < u16(feature + 2); k++) {
      const lookup = lookups + u16(lookups + 2 + 2 * u16(feature + 4 + 2 * k))
      for (let n = 0; n < u16(lookup + 4); n++) {
        let table = lookup + u16(lookup + 6 + 2 * n)
        let type = u16(lookup)
        if (type === EXTENSION) {
          type = u16(table + 2)
          table += gpos.getUint32(table + 4)
        }
        if (type === PAIRS) tables.push(table)
      }
    }
    break
  }
  if (!tables.length) return undefined
  return (left, right) => {
    for (const at of tables) {
      const covered = coverage(gpos, at + u16(at + 2), left)
      if (covered < 0) continue
      const [first, second] = [u16(at + 4), u16(at + 6)]
      const advance = first & X_ADVANCE ? 2 * bits(first & (X_ADVANCE - 1)) : -1
      const size = 2 * (bits(first) + bits(second))
      if (u16(at) === 1) {
        const set = at + u16(at + 10 + 2 * covered)
        let low = 0
        let high = u16(set) - 1
        while (low <= high) {
          const mid = (low + high) >> 1
          const pair = set + 2 + (2 + size) * mid
          const glyph = u16(pair)
          if (glyph === right) return advance < 0 ? 0 : gpos.getInt16(pair + 2 + advance)
          if (glyph < right) low = mid + 1
          else high = mid - 1
        }
      } else {
        const row = classOf(gpos, at + u16(at + 8), left)
        const column = classOf(gpos, at + u16(at + 10), right)
        const value = at + 16 + size * (row * u16(at + 14) + column)
        return advance < 0 ? 0 : gpos.getInt16(value + advance)
      }
    }
    return 0
  }
}

const F2DOT14 = 1 << 14
const FIXED = 1 << 16

function axesOf(fvar: DataView): Axis[] {
  const first = fvar.getUint16(4)
  const size = fvar.getUint16(10)
  return Array.from({ length: fvar.getUint16(8) }, (_, i) => {
    const at = first + size * i
    const [minValue, defaultValue, maxValue] = [4, 8, 12].map(
      (n) => fvar.getInt32(at + n) / FIXED,
    ) as [number, number, number]
    const tag = String.fromCharCode(...[0, 1, 2, 3].map((k) => fvar.getUint8(at + k)))
    return { tag, minValue, defaultValue, maxValue }
  })
}

/** Where a place on the axes is between the ends of each, -1 to 1, bent as `avar` says. */
function onAxes(
  axes: Axis[],
  avar: DataView | undefined,
  coords: Record<string, number>,
): number[] {
  let map = 8
  return axes.map(({ tag, minValue, defaultValue, maxValue }) => {
    const value = Math.min(Math.max(coords[tag] ?? defaultValue, minValue), maxValue) - defaultValue
    const at = value && value / (value < 0 ? defaultValue - minValue : maxValue - defaultValue)
    if (!avar) return at
    const count = avar.getUint16(map)
    const from = (k: number): number => avar.getInt16(map + 2 + 4 * k) / F2DOT14
    const to = (k: number): number => avar.getInt16(map + 4 + 4 * k) / F2DOT14
    let bent = at
    for (let k = 1; k < count; k++) {
      if (at > from(k)) continue
      bent = to(k - 1) + ((at - from(k - 1)) * (to(k) - to(k - 1))) / (from(k) - from(k - 1) || 1)
      break
    }
    map += 2 + 4 * count
    return bent
  })
}

/** What HVAR adds to the advance of a glyph (font units) at a place on the axes. */
function advanceDeltas(hvar: DataView, at: number[]): (glyph: number) => number {
  const store = hvar.getUint32(4)
  const mapping = hvar.getUint32(8)
  const regions = store + hvar.getUint32(store + 2)
  /** How much of a region's deltas count here */
  const share = (region: number): number =>
    at.reduce((part, here, axis) => {
      const place = regions + 4 + 6 * (region * at.length + axis)
      const [start, peak, end] = [0, 2, 4].map((n) => hvar.getInt16(place + n) / F2DOT14) as [
        number,
        number,
        number,
      ]
      if (!peak || start > peak || peak > end || (start < 0 && end > 0)) return part
      if (here < start || here > end) return 0
      if (here === peak) return part
      return part * (here < peak ? (here - start) / (peak - start) : (end - here) / (end - peak))
    }, 1)
  const LONG = 0x8000
  const sets = Array.from({ length: hvar.getUint16(store + 6) }, (_, i) => {
    const set = store + hvar.getUint32(store + 8 + 4 * i)
    const wide = hvar.getUint16(set + 2) & LONG ? 4 : 2
    const words = hvar.getUint16(set + 2) & (LONG - 1)
    const count = hvar.getUint16(set + 4)
    const shares = Array.from({ length: count }, (__, k) => share(hvar.getUint16(set + 6 + 2 * k)))
    const rows = set + 6 + 2 * count
    const size = words * wide + (count - words) * (wide / 2)
    const items = hvar.getUint16(set)
    return (item: number): number => {
      if (item >= items) return 0
      let from = rows + size * item
      return shares.reduce((sum, part, k) => {
        const bytes = k < words ? wide : wide / 2
        const delta =
          bytes === 4 ? hvar.getInt32(from) : bytes === 2 ? hvar.getInt16(from) : hvar.getInt8(from)
        from += bytes
        return sum + part * delta
      }, 0)
    }
  })
  if (!mapping) return (glyph) => sets[0]?.(glyph) ?? 0
  const packed = hvar.getUint8(mapping + 1)
  const inner = (packed & 0xf) + 1
  const size = ((packed & 0x30) >> 4) + 1
  const long = hvar.getUint8(mapping) === 1
  const count = long ? hvar.getUint32(mapping + 2) : hvar.getUint16(mapping + 2)
  const entries = mapping + (long ? 6 : 4)
  return (glyph) => {
    if (!count) return 0
    const place = entries + size * Math.min(glyph, count - 1)
    let entry = 0
    for (let k = 0; k < size; k++) entry = entry * 256 + hvar.getUint8(place + k)
    return sets[Math.floor(entry / 2 ** inner)]?.(entry % 2 ** inner) ?? 0
  }
}

const FACE_TABLES = [
  'OS/2',
  'avar',
  'cmap',
  'fvar',
  'head',
  'hhea',
  'hmtx',
  'HVAR',
  'kern',
  'maxp',
  'post',
]

/** Reads the face whose table directory is at `offset` in the file. Throws where it is none. */
export function readFace(path: string, offset: number): Face {
  const file = readTables(path, offset, FACE_TABLES)
  const all = tablesOf(file)
  const table = (tag: string): DataView | undefined => {
    const found = all.get(tag)
    return found?.byteLength ? found : undefined
  }
  const [head, hhea, maxp, hmtx, cmap] = ['head', 'hhea', 'maxp', 'hmtx', 'cmap'].map(table)
  if (!head || !hhea || !maxp || !hmtx || !cmap) throw new Error('incomplete')
  const os2 = table('OS/2')
  const post = table('post')
  const kern = table('kern')
  const fvar = table('fvar')
  const hvar = table('HVAR')
  const axes = fvar && axesOf(fvar)
  const glyphs = maxp.getUint16(4)
  const map = charMap(cmap)
  const indexOf = (char: string): number => {
    const glyph = map(char.codePointAt(0) ?? 0)
    // Some fonts name a glyph they do not have where they have none (Hanyang's: 65535)
    return glyph < glyphs ? glyph : 0
  }
  // The last advance holds for every glyph after it
  const wide = Math.min(hhea.getUint16(34), hmtx.byteLength >> 2)
  const advanceOf = (glyph: number): number =>
    wide ? hmtx.getUint16(4 * Math.min(glyph, wide - 1)) : 0
  const pairs = kern && kernPairs(kern)
  let shaped: PairValue | undefined
  let moved: { coords: Record<string, number>; delta: (glyph: number) => number } | undefined
  return {
    unitsPerEm: head.getUint16(18),
    ascender: hhea.getInt16(4),
    descender: hhea.getInt16(6),
    outlinesFormat: file.getUint32(0) === OTTO ? 'cff' : 'truetype',
    tables: {
      ...(os2 && os2.byteLength >= 78
        ? {
            os2: {
              usWeightClass: os2.getUint16(4),
              panose: Array.from({ length: 10 }, (_, i) => os2.getUint8(32 + i)),
              fsSelection: os2.getUint16(62),
              sTypoAscender: os2.getInt16(68),
              sTypoDescender: os2.getInt16(70),
              sTypoLineGap: os2.getInt16(72),
              usWinAscent: os2.getUint16(74),
              usWinDescent: os2.getUint16(76),
            },
          }
        : {}),
      hhea: { lineGap: hhea.getInt16(8) },
      ...(post ? { post: { italicAngle: post.getInt32(4) / FIXED } } : {}),
      ...(axes ? { fvar: { axes } } : {}),
      ...(axes && hvar ? { hvar: {} } : {}),
    },
    ...(axes && hvar
      ? {
          variation: {
            getTransform({ index }, coords) {
              if (moved?.coords !== coords)
                moved = {
                  coords,
                  delta: advanceDeltas(hvar, onAxes(axes, table('avar'), coords)),
                }
              return { index, advanceWidth: Math.round(advanceOf(index) + moved.delta(index)) }
            },
          },
        }
      : {}),
    charToGlyphIndex: indexOf,
    charToGlyph(char) {
      const index = indexOf(char)
      return { index, advanceWidth: advanceOf(index) }
    },
    kernValue: (left, right) => (pairs ? pairs(indexOf(left), indexOf(right)) : null),
    getKerningValue(left, right) {
      shaped ??= shapedPairs(path, offset) ?? pairs ?? (() => 0)
      return shaped(left.index, right.index)
    },
  }
}

/** GPOS is read when something asks for shaped kerning: text on a slide does not. */
function shapedPairs(path: string, offset: number): PairValue | undefined {
  try {
    const gpos = tablesOf(readTables(path, offset, ['GPOS'])).get('GPOS')
    const read = gpos && gposPairs(gpos)
    return (
      read &&
      ((left, right) => {
        try {
          return read(left, right)
        } catch {
          return 0
        }
      })
    )
  } catch {
    return undefined
  }
}
