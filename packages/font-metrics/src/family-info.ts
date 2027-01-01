/**
 * Per-family facts the font pickers need but the renderer's font enumeration
 * (queryLocalFonts) does not report: it lists every family under its English
 * name only, so the Korean name and the Hangul coverage are read from the font
 * files' own tables.
 */
import { closeSync, openSync } from 'node:fs'

import { weightFaces, weightsOf, type FontWeight, type WeightFace } from './face-weights'
import {
  faceOffsets,
  fontDirsGeneration,
  norm,
  readTable,
  readTableDir,
  scannedFontFiles,
} from './sfnt'

export interface FamilyInfo {
  /** Korean family name (name table, Windows langID 0x0412) when the font carries one */
  ko?: string
  /** the font declares Hangul coverage, or carries a Korean name */
  hangul: boolean
  /** East Asian text of a slide can be set in it (a:ea) */
  ea?: boolean
  /** Hebrew, Arabic, Thai, Indic and the like can (a:cs) */
  cs?: boolean
  /**
   * The names Office finds its faces by, when the family's own is not one of them: Office goes by
   * nameID 1 (`Paperlogy 7 Bold`), the enumeration by the family that groups the weights
   * (`Paperlogy`, or `Paperlogy 7`), and a file that names the group opens there in another font.
   */
  officeNames?: string[]
  /** its weights beside bold, light to heavy, when it has more than one */
  weights?: FontWeight[]
}

const KOREAN_LANG_ID = 0x0412
const HANGUL = /[ᄀ-ᇿ㄰-㆏가-힣]/

export interface FamilyNameRecord {
  /** 1 = family, 16 = typographic family */
  id: 1 | 16
  name: string
  korean: boolean
}

/** Family-name records (nameID 1/16) of a name table, Windows/Unicode platforms only */
export function parseFamilyNames(buf: Buffer): FamilyNameRecord[] {
  const out: FamilyNameRecord[] = []
  if (buf.length < 6) return out
  const count = buf.readUInt16BE(2)
  const strBase = buf.readUInt16BE(4)
  for (let i = 0; i < count; i++) {
    const r = 6 + 12 * i
    if (r + 12 > buf.length) break
    const platform = buf.readUInt16BE(r)
    const nameId = buf.readUInt16BE(r + 6)
    if ((nameId !== 1 && nameId !== 16) || (platform !== 0 && platform !== 3)) continue
    const len = buf.readUInt16BE(r + 8)
    const off = strBase + buf.readUInt16BE(r + 10)
    if (len === 0 || len % 2 !== 0 || off + len > buf.length) continue
    const name = Buffer.from(buf.subarray(off, off + len))
      .swap16()
      .toString('utf16le')
    out.push({
      id: nameId,
      name,
      korean: platform === 3 && buf.readUInt16BE(r + 4) === KOREAN_LANG_ID,
    })
  }
  return out
}

/** OS/2 ulCodePageRange1 bit 19 (Korean Wansung) or 21 (Korean Johab); absent before OS/2 v1 */
export function declaresHangul(os2: Buffer | null): boolean {
  if (!os2 || os2.length < 82) return false
  return (os2.readUInt32BE(78) & ((1 << 19) | (1 << 21))) !== 0
}

const bitsIn = (bits: (n: number) => boolean, ranges: ReadonlyArray<readonly [number, number]>) =>
  ranges.some(([from, to]) => {
    for (let n = from; n <= to; n++) if (bits(n)) return true
    return false
  })
/** OS/2 ulCodePageRange and ulUnicodeRange bits of the scripts that go into a:ea and a:cs */
const EA_PAGES = [[17, 21]] as const
const EA_RANGES = [
  [28, 28],
  [48, 56],
  [59, 59],
  [61, 61],
] as const
const CS_PAGES = [
  [5, 6],
  [16, 16],
] as const
const CS_RANGES = [
  [11, 25],
  [70, 75],
  [80, 81],
] as const
/** Characters beyond the BMP */
const NON_PLANE_0 = 57

/**
 * Which text of a slide besides Latin a font is for, as PowerPoint for Windows reads it off the
 * OS/2 table when a font is picked. One difference: PowerPoint takes characters beyond the BMP and
 * half-width forms for East Asian text, so Calibri, Cambria, Verdana or Tahoma picked for a line
 * takes its Hangul out of the Korean font. Here only symbol and emoji fonts count by the first of
 * these, the ones that declare no alphabet but Latin 1.
 */
export function declaredScripts(os2: Buffer | null): { ea: boolean; cs: boolean } {
  if (!os2 || os2.length < 58) return { ea: false, cs: false }
  const range = (n: number) => ((os2.readUInt32BE(42 + 4 * (n >> 5)) >>> (n & 31)) & 1) === 1
  const page = (n: number) => os2.length >= 82 && ((os2.readUInt32BE(78) >>> n) & 1) === 1
  const symbols = range(NON_PLANE_0) && !bitsIn(page, [[1, 8]])
  return {
    ea: bitsIn(page, EA_PAGES) || bitsIn(range, EA_RANGES) || symbols,
    cs: bitsIn(page, CS_PAGES) || bitsIn(range, CS_RANGES),
  }
}

/** One family spelling of one face, with the Korean spelling of the same nameID */
export interface FaceFamily {
  name: string
  ko?: string
  hangul: boolean
  ea?: boolean
  cs?: boolean
  /** the nameID 1 family of the face, in English, when `name` is not a nameID 1 family itself */
  office?: string
}

/**
 * A Korean name is paired with the other spellings of the same nameID only: a
 * face whose family (1) is `X Bold` under the typographic family (16) `X` must
 * not label `X` with the Korean of `X Bold`.
 */
export function faceFamilies(
  records: readonly FamilyNameRecord[],
  hangulDeclared: boolean,
  scripts: Pick<FaceFamily, 'ea' | 'cs'> = {},
): FaceFamily[] {
  const out: FaceFamily[] = []
  const office = records.filter((r) => r.id === 1)
  const officeName = (office.find((r) => !r.korean) ?? office[0])?.name
  for (const id of [16, 1] as const) {
    const names = records.filter((r) => r.id === id)
    const ko = names.find((r) => r.korean && HANGUL.test(r.name))?.name
    for (const { name } of names) {
      if (out.some((f) => f.name === name)) continue
      out.push({
        name,
        ...(ko ? { ko } : {}),
        hangul: !!ko || hangulDeclared,
        ...scripts,
        ...(officeName && office.every((r) => r.name !== name) ? { office: officeName } : {}),
      })
    }
  }
  return out
}

// The OS groups weight/width/slope faces into one family and drops those words
// from its name (`KoPubDotum Bold` → `KoPubDotum`, `A2Z 1 Thin` → `A2Z 1`), so an
// enumerated family can be a face's family name minus a style suffix.
const STYLE_SUFFIX =
  /^(?:[\s-]+(?:extra|ultra|semi|demi)?[\s-]?(?:thin|hairline|light|regular|normal|book|medium|bold|heavy|black|italic|oblique|condensed|narrow|expanded))+$/i

function mergeFaces(
  family: string,
  hits: readonly FaceFamily[],
  suffixOf?: (f: FaceFamily) => string,
) {
  let ko: string | undefined
  let hangul = false
  const scripts: Pick<FaceFamily, 'ea' | 'cs'> = {}
  for (const f of hits) {
    hangul ||= f.hangul
    for (const key of ['ea', 'cs'] as const)
      if (f[key] !== undefined) scripts[key] = scripts[key] || f[key]
    if (ko !== undefined || !f.ko) continue
    const suffix = suffixOf?.(f) ?? ''
    if (!f.ko.toLowerCase().endsWith(suffix.toLowerCase())) continue
    const name = f.ko.slice(0, f.ko.length - suffix.length).trim()
    if (name && norm(name) !== norm(family)) ko = name
  }
  return { ...(ko ? { ko } : {}), hangul, ...scripts }
}

/**
 * Info for each enumerated family whose files say something of it, and for the names Office knows
 * its faces by; the rest are left out.
 */
export function resolveFamilyInfo(
  families: readonly string[],
  faces: readonly FaceFamily[],
  weighted: readonly WeightFace[] = [],
): Array<[string, FamilyInfo]> {
  const exact = new Map<string, FaceFamily[]>()
  for (const f of faces) {
    const key = norm(f.name)
    const list = exact.get(key)
    if (list) list.push(f)
    else exact.set(key, [f])
  }
  const infoOf = (family: string): FamilyInfo | undefined => {
    const named = exact.get(norm(family))
    const lower = family.toLowerCase()
    const suffixOf = (f: FaceFamily) => f.name.slice(family.length)
    const hits =
      named ??
      faces.filter((f) => f.name.toLowerCase().startsWith(lower) && STYLE_SUFFIX.test(suffixOf(f)))
    const info = mergeFaces(family, hits, named ? undefined : suffixOf)
    if (!info.hangul && info.ea === undefined) return undefined
    if (named?.some((f) => !f.office)) return info
    const names = new Set(hits.map((f) => f.office ?? f.name))
    return { ...info, officeNames: [...names].sort((a, b) => a.localeCompare(b)) }
  }
  const enumerated = new Set(families.map(norm))
  const out = new Map<string, FamilyInfo>()
  for (const family of families) {
    const weights = weightsOf(family, weighted, enumerated)
    const read = infoOf(family)
    if (!read && weights.length === 0) continue
    const info: FamilyInfo = read ?? { hangul: false }
    out.set(family, weights.length > 0 ? { ...info, weights } : info)
    // a weight is for the scripts its family is for; an instance has no name table to ask
    const { hangul, ea, cs } = info
    for (const { name } of weights) {
      if (name === family) continue
      out.set(name, infoOf(name) ?? { hangul, ...(ea === undefined ? {} : { ea, cs }) })
    }
    for (const name of info.officeNames ?? []) {
      const own = infoOf(name)
      if (own) out.set(name, own)
    }
  }
  return [...out]
}

interface InstalledFaces {
  faces: FaceFamily[]
  weighted: WeightFace[]
}

function scanFile(path: string, { faces, weighted }: InstalledFaces, seen: Set<string>): void {
  let fd: number
  try {
    fd = openSync(path, 'r')
  } catch {
    return
  }
  try {
    for (const offset of faceOffsets(fd)) {
      const tables = readTableDir(fd, offset)
      if (!tables) continue
      const name = readTable(fd, tables, 'name', 1 << 20)
      if (!name) continue
      const os2 = readTable(fd, tables, 'OS/2', 512)
      const scripts = declaredScripts(os2)
      weighted.push(...weightFaces(name, os2, readTable(fd, tables, 'fvar', 1 << 16)))
      for (const f of faceFamilies(parseFamilyNames(name), declaresHangul(os2), scripts)) {
        // the faces of one family repeat the same spellings
        const key = JSON.stringify(f)
        if (seen.has(key)) continue
        seen.add(key)
        faces.push(f)
      }
    }
  } catch {
    /* unreadable or malformed file: skip */
  } finally {
    closeSync(fd)
  }
}

let scan: Promise<InstalledFaces> | null = null
let scanGeneration = -1

/** Scanned once per process (fonts installed later show up after a restart), yielding
 * between batches: the whole scan is ~0.5s of small reads, too long for one main-process turn.
 * Naming the app's own font folders (configureExtraFontDirs) starts it over. */
function installedFaces(): Promise<InstalledFaces> {
  if (scanGeneration !== fontDirsGeneration()) {
    scan = null
    scanGeneration = fontDirsGeneration()
  }
  scan ??= (async () => {
    const installed: InstalledFaces = { faces: [], weighted: [] }
    const seen = new Set<string>()
    let n = 0
    for (const path of scannedFontFiles()) {
      scanFile(path, installed, seen)
      if (++n % 16 === 0) await new Promise<void>((r) => setImmediate(r))
    }
    return installed
  })()
  return scan
}

const MAX_FAMILIES = 5000
const MAX_FAMILY_CHARS = 256

/** IPC entry: `families` is the renderer's enumeration, so it is validated as untrusted input. */
export async function familyInfoFor(families: unknown): Promise<Array<[string, FamilyInfo]>> {
  if (!Array.isArray(families)) return []
  const names = families
    .filter((f): f is string => typeof f === 'string' && f.length <= MAX_FAMILY_CHARS)
    .slice(0, MAX_FAMILIES)
  const { faces, weighted } = await installedFaces()
  return resolveFamilyInfo(names, faces, weighted)
}
