/**
 * Table style resolution — tableStyleId referenced by a:tblPr → final fill/text styles
 * for each table region.
 *
 * Two sources:
 * 1. <a:tblStyle> in ppt/tableStyles.xml (custom styles embedded in the file);
 * 2. PowerPoint built-in styles (tableStyles.xml usually has only the def id, no body):
 *    the definitions PowerPoint itself writes for its gallery (table-style-builtin.ts), read
 *    the way those of a deck are. The GUID table comes from official Microsoft docs. Unknown
 *    GUIDs return undefined (keeping the unstyled rendering).
 */
import { XMLParser } from 'fast-xml-parser'
import { applyColorMods } from './color'
import { resolveSchemeColor, type Theme } from './theme'
import type { Fill, Stroke } from './types'
import { builtinTableStyleXml, type TableStyleFamily } from './table-style-builtin'
import { asXmlNode, srgbHexValue, xmlArray, type XmlNode } from './xml-utils'

/** Style for one table region (whole table / banding / first row, etc.). */
export interface TablePartStyle {
  fill?: Fill
  /** <a:fillRef>: a fill of the theme with a color in it (parse.ts instantiates it with phClr) */
  fillRef?: { idx: number; phClr?: string }
  bold?: boolean
  textColor?: string
  /** <a:tcTxStyle><a:fontRef idx>: the theme font scheme cell text follows (every built-in
   *  style says minor), ranking above presentation defaults but below the cell's own styles */
  fontRef?: 'minor' | 'major'
  /** <a:tcTxStyle><a:font>: explicit per-bucket typefaces */
  font?: { latin?: string; ea?: string; cs?: string }
  /** <a:tcBdr>: the region's own edges and the lines between its cells; null = expressly none */
  lines?: Partial<Record<'l' | 'r' | 't' | 'b' | 'insideH' | 'insideV', Stroke | null>>
}

/** The regions of a table, each overriding those before it */
const REGIONS = [
  'wholeTbl',
  'band1H',
  'band2H',
  'band1V',
  'band2V',
  'lastCol',
  'firstCol',
  'lastRow',
  'firstRow',
  'seCell',
  'swCell',
  'neCell',
  'nwCell',
] as const

export type TableRegion = (typeof REGIONS)[number]

export interface TableStyleDef extends Partial<Record<TableRegion, TablePartStyle>> {
  /** <a:tblBg> direct fill: whole-table background under transparent/alpha cell fills */
  tblBg?: Fill
  /** <a:tblBg><a:fillRef>: theme fillStyleLst template ref (parse.ts instantiates it with phClr) */
  tblBgRef?: { idx: number; phClr?: string }
  /** <a:tblBg><a:effectRef>: the effect of the theme the whole table has */
  effectRef?: { idx: number; phClr?: string }
}

/** Region toggles from a:tblPr. */
export interface TableStyleFlags {
  firstRow: boolean
  lastRow: boolean
  firstCol: boolean
  lastCol: boolean
  bandRow: boolean
  bandCol: boolean
}

// 74 built-in style GUIDs -> family + accent (GUID table from official Microsoft docs hh273476).
// themed1 without accent = No Style, No Grid; themed2 without accent = No Style, Table Grid.
const BUILTIN: Record<string, { family: TableStyleFamily; accent?: string }> = {
  '{2D5ABB26-0587-4C30-8999-92F81FD0307C}': { family: 'themed1' },
  '{3C2FFA5D-87B4-456A-9821-1D502468CF0F}': { family: 'themed1', accent: 'accent1' },
  '{284E427A-3D55-4303-BF80-6455036E1DE7}': { family: 'themed1', accent: 'accent2' },
  '{69C7853C-536D-4A76-A0AE-DD22124D55A5}': { family: 'themed1', accent: 'accent3' },
  '{775DCB02-9BB8-47FD-8907-85C794F793BA}': { family: 'themed1', accent: 'accent4' },
  '{35758FB7-9AC5-4552-8A53-C91805E547FA}': { family: 'themed1', accent: 'accent5' },
  '{08FB837D-C827-4EFA-A057-4D05807E0F7C}': { family: 'themed1', accent: 'accent6' },
  '{5940675A-B579-460E-94D1-54222C63F5DA}': { family: 'themed2' },
  '{D113A9D2-9D6B-4929-AA2D-F23B5EE8CBE7}': { family: 'themed2', accent: 'accent1' },
  '{18603FDC-E32A-4AB5-989C-0864C3EAD2B8}': { family: 'themed2', accent: 'accent2' },
  '{306799F8-075E-4A3A-A7F6-7FBC6576F1A4}': { family: 'themed2', accent: 'accent3' },
  '{E269D01E-BC32-4049-B463-5C60D7B0CCD2}': { family: 'themed2', accent: 'accent4' },
  '{327F97BB-C833-4FB7-BDE5-3F7075034690}': { family: 'themed2', accent: 'accent5' },
  '{638B1855-1B75-4FBE-930C-398BA8C253C6}': { family: 'themed2', accent: 'accent6' },
  '{9D7B26C5-4107-4FEC-AEDC-1716B250A1EF}': { family: 'light1' },
  '{3B4B98B0-60AC-42C2-AFA5-B58CD77FA1E5}': { family: 'light1', accent: 'accent1' },
  '{0E3FDE45-AF77-4B5C-9715-49D594BDF05E}': { family: 'light1', accent: 'accent2' },
  '{C083E6E3-FA7D-4D7B-A595-EF9225AFEA82}': { family: 'light1', accent: 'accent3' },
  '{D27102A9-8310-4765-A935-A1911B00CA55}': { family: 'light1', accent: 'accent4' },
  '{5FD0F851-EC5A-4D38-B0AD-8093EC10F338}': { family: 'light1', accent: 'accent5' },
  '{68D230F3-CF80-4859-8CE7-A43EE81993B5}': { family: 'light1', accent: 'accent6' },
  '{7E9639D4-E3E2-4D34-9284-5A2195B3D0D7}': { family: 'light2' },
  '{69012ECD-51FC-41F1-AA8D-1B2483CD663E}': { family: 'light2', accent: 'accent1' },
  '{72833802-FEF1-4C79-8D5D-14CF1EAF98D9}': { family: 'light2', accent: 'accent2' },
  '{F2DE63D5-997A-4646-A377-4702673A728D}': { family: 'light2', accent: 'accent3' },
  '{17292A2E-F333-43FB-9621-5CBBE7FDCDCB}': { family: 'light2', accent: 'accent4' },
  '{5A111915-BE36-4E01-A7E5-04B1672EAD32}': { family: 'light2', accent: 'accent5' },
  '{912C8C85-51F0-491E-9774-3900AFEF0FD7}': { family: 'light2', accent: 'accent6' },
  '{616DA210-FB5B-4158-B5E0-FEB733F419BA}': { family: 'light3' },
  '{BC89EF96-8CEA-46FF-86C4-4CE0E7609802}': { family: 'light3', accent: 'accent1' },
  '{5DA37D80-6434-44D0-A028-1B22A696006F}': { family: 'light3', accent: 'accent2' },
  '{8799B23B-EC83-4686-B30A-512413B5E67A}': { family: 'light3', accent: 'accent3' },
  '{ED083AE6-46FA-4A59-8FB0-9F97EB10719F}': { family: 'light3', accent: 'accent4' },
  '{BDBED569-4797-4DF1-A0F4-6AAB3CD982D8}': { family: 'light3', accent: 'accent5' },
  '{E8B1032C-EA38-4F05-BA0D-38AFFFC7BED3}': { family: 'light3', accent: 'accent6' },
  '{793D81CF-94F2-401A-BA57-92F5A7B2D0C5}': { family: 'medium1' },
  '{B301B821-A1FF-4177-AEE7-76D212191A09}': { family: 'medium1', accent: 'accent1' },
  '{9DCAF9ED-07DC-4A11-8D7F-57B35C25682E}': { family: 'medium1', accent: 'accent2' },
  '{1FECB4D8-DB02-4DC6-A0A2-4F2EBAE1DC90}': { family: 'medium1', accent: 'accent3' },
  '{1E171933-4619-4E11-9A3F-F7608DF75F80}': { family: 'medium1', accent: 'accent4' },
  '{FABFCF23-3B69-468F-B69F-88F6DE6A72F2}': { family: 'medium1', accent: 'accent5' },
  '{10A1B5D5-9B99-4C35-A422-299274C87663}': { family: 'medium1', accent: 'accent6' },
  '{073A0DAA-6AF3-43AB-8588-CEC1D06C72B9}': { family: 'medium2' },
  '{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}': { family: 'medium2', accent: 'accent1' },
  '{21E4AEA4-8DFA-4A89-87EB-49C32662AFE0}': { family: 'medium2', accent: 'accent2' },
  '{F5AB1C69-6EDB-4FF4-983F-18BD219EF322}': { family: 'medium2', accent: 'accent3' },
  '{00A15C55-8517-42AA-B614-E9B94910E393}': { family: 'medium2', accent: 'accent4' },
  '{7DF18680-E054-41AD-8BC1-D1AEF772440D}': { family: 'medium2', accent: 'accent5' },
  '{93296810-A885-4BE3-A3E7-6D5BEEA58F35}': { family: 'medium2', accent: 'accent6' },
  '{8EC20E35-A176-4012-BC5E-935CFFF8708E}': { family: 'medium3' },
  '{6E25E649-3F16-4E02-A733-19D2CDBF48F0}': { family: 'medium3', accent: 'accent1' },
  '{85BE263C-DBD7-4A20-BB59-AAB30ACAA65A}': { family: 'medium3', accent: 'accent2' },
  '{EB344D84-9AFB-497E-A393-DC336BA19D2E}': { family: 'medium3', accent: 'accent3' },
  '{EB9631B5-78F2-41C9-869B-9F39066F8104}': { family: 'medium3', accent: 'accent4' },
  '{74C1A8A3-306A-4EB7-A6B1-4F7E0EB9C5D6}': { family: 'medium3', accent: 'accent5' },
  '{2A488322-F2BA-4B5B-9748-0D474271808F}': { family: 'medium3', accent: 'accent6' },
  '{D7AC3CCA-C797-4891-BE02-D94E43425B78}': { family: 'medium4' },
  '{69CF1AB2-1976-4502-BF36-3FF5EA218861}': { family: 'medium4', accent: 'accent1' },
  '{8A107856-5554-42FB-B03E-39F5DBC370BA}': { family: 'medium4', accent: 'accent2' },
  '{0505E3EF-67EA-436B-97B2-0124C06EBD24}': { family: 'medium4', accent: 'accent3' },
  '{C4B1156A-380E-4F78-BDF5-A606A8083BF9}': { family: 'medium4', accent: 'accent4' },
  '{22838BEF-8BB2-4498-84A7-C5851F593DF1}': { family: 'medium4', accent: 'accent5' },
  '{16D9F66E-5EB9-4882-86FB-DCBF35E3C3E4}': { family: 'medium4', accent: 'accent6' },
  '{E8034E78-7F5D-4C2E-B375-FC64B27BC917}': { family: 'dark1' },
  '{125E5076-3810-47DD-B79F-674D7AD40C01}': { family: 'dark1', accent: 'accent1' },
  '{37CE84F3-28C3-443E-9E96-99CF82512B78}': { family: 'dark1', accent: 'accent2' },
  '{D03447BB-5D67-496B-8E87-E561075AD55C}': { family: 'dark1', accent: 'accent3' },
  '{E929F9F4-4A8F-4326-A1B4-22849713DDAB}': { family: 'dark1', accent: 'accent4' },
  '{8FD4443E-F989-4FC4-A0C8-D5A2AF1F390B}': { family: 'dark1', accent: 'accent5' },
  '{AF606853-7671-496A-8E4F-DF71F8EC918B}': { family: 'dark1', accent: 'accent6' },
  '{5202B0CA-FC54-4496-8BCA-5EF66A818D29}': { family: 'dark2' },
  '{0660B408-B3CF-4A94-85FC-2B1E0A45F4A2}': { family: 'dark2', accent: 'accent1' },
  '{91EBBBCC-DAD2-459C-BE2E-F6DE35CF9A28}': { family: 'dark2', accent: 'accent3' },
  '{46F890A9-2807-4EBB-B81D-B2AA78EC7F39}': { family: 'dark2', accent: 'accent5' },
}

const FAMILY_LABEL: Record<TableStyleFamily, string> = {
  themed1: 'Themed Style 1',
  themed2: 'Themed Style 2',
  light1: 'Light Style 1',
  light2: 'Light Style 2',
  light3: 'Light Style 3',
  medium1: 'Medium Style 1',
  medium2: 'Medium Style 2',
  medium3: 'Medium Style 3',
  medium4: 'Medium Style 4',
  dark1: 'Dark Style 1',
  dark2: 'Dark Style 2',
}

export interface BuiltinTableStyle {
  id: string
  /** Gallery name as PowerPoint shows it ("Medium Style 2 - Accent 1") */
  name: string
  family: TableStyleFamily
  accent?: string
}

function builtinName(family: TableStyleFamily, accent?: string): string {
  if (!accent) {
    if (family === 'themed1') return 'No Style, No Grid'
    if (family === 'themed2') return 'No Style, Table Grid'
    return FAMILY_LABEL[family]
  }
  const n = accent.slice('accent'.length)
  // Dark Style 2 pairs two accents per definition (official gallery labels)
  if (family === 'dark2') return `${FAMILY_LABEL[family]} - Accent ${n}/Accent ${Number(n) + 1}`
  return `${FAMILY_LABEL[family]} - Accent ${n}`
}

/** The 74 PowerPoint built-in table styles, gallery order. */
export const BUILTIN_TABLE_STYLES: readonly BuiltinTableStyle[] = Object.entries(BUILTIN).map(
  ([id, def]) => ({
    id,
    name: builtinName(def.family, def.accent),
    family: def.family,
    ...(def.accent ? { accent: def.accent } : {}),
  }),
)

/** Gallery name of a built-in style id, or undefined for custom/unknown ids. */
export function builtinTableStyleName(styleId: string | undefined): string | undefined {
  if (!styleId) return undefined
  const def = BUILTIN[styleId]
  return def ? builtinName(def.family, def.accent) : undefined
}

/**
 * GUID for a built-in style given its GUID or gallery name (case-insensitive,
 * "Dark Style 2 - Accent 2" resolves to the Accent 1/Accent 2 definition).
 */
export function resolveBuiltinTableStyleId(nameOrId: string): string | undefined {
  const key = nameOrId.trim()
  if (/^\{[0-9A-Fa-f-]{36}\}$/.test(key)) {
    const upper = key.toUpperCase()
    return BUILTIN[upper] ? upper : undefined
  }
  const norm = key.toLowerCase().replace(/\s+/g, ' ')
  for (const s of BUILTIN_TABLE_STYLES) {
    if (s.name.toLowerCase() === norm) return s.id
    if (s.family === 'dark2' && s.accent) {
      const n = Number(s.accent.slice('accent'.length))
      for (const alt of [n, n + 1]) {
        if (norm === `dark style 2 - accent ${alt}`) return s.id
      }
    }
  }
  return undefined
}

/** Compatibility: the made-up "no style" GUID this app used to write (not in the official table). */
export const LEGACY_NO_STYLE = '{2D5ABB26-0587-4C30-8999-92F81FD0307D}'

const solid = (color: string): Fill => ({ type: 'solid', color })
const line = (color: string, width = 12700): Stroke => ({ fill: solid(color), width })

/** The definition of a built-in style as PowerPoint writes it into tableStyles.xml, else undefined. */
export function builtinTableStyleDefinition(styleId: string): string | undefined {
  const known = BUILTIN[styleId]
  return (
    known &&
    builtinTableStyleXml(
      styleId,
      builtinName(known.family, known.accent),
      known.family,
      known.accent,
    )
  )
}

/**
 * styleId → style definition. Prefers explicit definitions in tableStyles.xml, falling
 * back to the built-in table.
 */
export function resolveTableStyle(
  styleId: string | undefined,
  tableStylesXml: string | undefined,
  theme: Theme | undefined,
): TableStyleDef | undefined {
  if (!styleId) return undefined
  if (tableStylesXml && tableStylesXml.includes(styleId)) {
    const def = parseTableStylesXml(tableStylesXml, styleId, theme)
    if (def) return def
  }
  // The built-in gallery backs an undefined id even when the part defines other styles
  // (prod deck: Light Style 1 - Accent 3 banding drawn next to a one-entry part). The
  // earlier "transparent with a populated part" reading came from decks whose cells
  // carried an explicit <a:noFill/>, which hides any style fill anyway.
  const builtin = builtinTableStyleDefinition(styleId)
  if (builtin)
    return parseTableStylesXml(`<a:tblStyleLst>${builtin}</a:tblStyleLst>`, styleId, theme)
  if (styleId === LEGACY_NO_STYLE) return {}
  return undefined
}

/** The cells of a region: rows r0 to r1, columns c0 to c1 */
interface Extent {
  r0: number
  r1: number
  c0: number
  c1: number
}

/** The regions cell (r, c) is in with these flags, the overriding ones last. */
function regionsOf(
  flags: TableStyleFlags,
  r: number,
  c: number,
  nRows: number,
  nCols: number,
): Array<[TableRegion, Extent]> {
  const head = flags.firstRow && r === 0
  const foot = flags.lastRow && r === nRows - 1
  const start = flags.firstCol && c === 0
  const end = flags.lastCol && c === nCols - 1
  const row = { r0: r, r1: r, c0: 0, c1: nCols - 1 }
  const column = { r0: 0, r1: nRows - 1, c0: c, c1: c }
  const cell = { r0: r, r1: r, c0: c, c1: c }
  const out: Array<[TableRegion, Extent]> = [
    ['wholeTbl', { r0: 0, r1: nRows - 1, c0: 0, c1: nCols - 1 }],
  ]
  if (flags.bandRow && !head && !foot)
    out.push([(r - (flags.firstRow ? 1 : 0)) % 2 === 0 ? 'band1H' : 'band2H', row])
  if (flags.bandCol && !start && !end)
    out.push([(c - (flags.firstCol ? 1 : 0)) % 2 === 0 ? 'band1V' : 'band2V', column])
  if (end) out.push(['lastCol', column])
  if (start) out.push(['firstCol', column])
  if (foot) out.push(['lastRow', row])
  if (head) out.push(['firstRow', row])
  if (foot && end) out.push(['seCell', cell])
  if (foot && start) out.push(['swCell', cell])
  if (head && end) out.push(['neCell', cell])
  if (head && start) out.push(['nwCell', cell])
  return out
}

/** The lines of a table: `h[i][c]` above row i (one more than rows) in column c, `v[r][i]` left of column i in row r */
export interface TableLines {
  h: Array<Array<Stroke | undefined>>
  v: Array<Array<Stroke | undefined>>
}

/**
 * The lines the style draws, between all the cells and around them. On a line two cells share,
 * the region that overrides the other one has the word, and it may be that there is none.
 */
export function tableStyleLines(
  def: TableStyleDef,
  flags: TableStyleFlags,
  nRows: number,
  nCols: number,
): TableLines {
  const lines: TableLines = {
    h: Array.from({ length: nRows + 1 }, () => Array<Stroke | undefined>(nCols).fill(undefined)),
    v: Array.from({ length: nRows }, () => Array<Stroke | undefined>(nCols + 1).fill(undefined)),
  }
  const ranks = {
    h: lines.h.map((row) => row.map(() => -1)),
    v: lines.v.map((row) => row.map(() => -1)),
  }
  const put = (axis: 'h' | 'v', i: number, k: number, rank: number, to?: Stroke | null) => {
    if (to === undefined || rank < ranks[axis][i]![k]!) return
    ranks[axis][i]![k] = rank
    lines[axis][i]![k] = to ?? undefined
  }
  for (let r = 0; r < nRows; r++) {
    for (let c = 0; c < nCols; c++) {
      for (const [region, { r0, r1, c0, c1 }] of regionsOf(flags, r, c, nRows, nCols)) {
        const own = def[region]?.lines
        if (!own) continue
        const rank = REGIONS.indexOf(region)
        put('h', r, c, rank, r === r0 ? own.t : own.insideH)
        put('h', r + 1, c, rank, r === r1 ? own.b : own.insideH)
        put('v', r, c, rank, c === c0 ? own.l : own.insideV)
        put('v', r, c + 1, rank, c === c1 ? own.r : own.insideV)
      }
    }
  }
  return lines
}

// ── tableStyles.xml parsing ─────────────────────────────────────────

const tsParser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  isArray: (name) => name === 'a:tblStyle',
})

/** The two colors a table is not read without, for a deck that has no theme to name them */
const WITHOUT_THEME: Record<string, string> = {
  dk1: '#000000',
  tx1: '#000000',
  lt1: '#FFFFFF',
  bg1: '#FFFFFF',
}

function readColor(node: unknown, theme: Theme | undefined): string | undefined {
  if (!node || typeof node !== 'object') return undefined
  const n = asXmlNode(node)
  // tint/shade/alpha via the canonical linear-gamma modifier path (PPT computes
  // table-style tints in linear space: accent tint 20% renders ≈(244,231,231),
  // not the straight-sRGB (242,204,204) — prod_043 pixel-verified); alpha lands
  // as an #RRGGBBAA suffix so banded fills composite over <a:tblBg>
  if (n['a:srgbClr']) {
    const srgb = asXmlNode(n['a:srgbClr'])
    const base = srgbHexValue(srgb['@_val'])
    return base ? applyColorMods(base, srgb) : undefined
  }
  if (n['a:schemeClr']) {
    const scheme = asXmlNode(n['a:schemeClr'])
    const name = String(scheme['@_val'])
    const base = resolveSchemeColor(name, theme) ?? WITHOUT_THEME[name]
    if (!base) return undefined
    return applyColorMods(base, scheme)
  }
  const prst = asXmlNode(n['a:prstClr'])['@_val']
  if (prst === 'black') return '#000000'
  if (prst === 'white') return '#FFFFFF'
  return undefined
}

function readRef(node: unknown, theme: Theme | undefined): TablePartStyle['fillRef'] {
  if (!node) return undefined
  const ref = asXmlNode(node)
  const idx = parseInt(String(ref['@_idx'] ?? '0'), 10) || 0
  return idx > 0 ? { idx, phClr: readColor(ref, theme) } : undefined
}

const SIDES = {
  l: 'a:left',
  r: 'a:right',
  t: 'a:top',
  b: 'a:bottom',
  insideH: 'a:insideH',
  insideV: 'a:insideV',
} as const

function readPart(part: unknown, theme: Theme | undefined): TablePartStyle | undefined {
  if (!part || typeof part !== 'object') return undefined
  const p = asXmlNode(part)
  const out: TablePartStyle = {}
  const style = asXmlNode(p['a:tcStyle'])
  const fill = asXmlNode(style['a:fill'])
  const fillColor = readColor(fill['a:solidFill'], theme)
  if (fillColor) out.fill = solid(fillColor)
  else if ('a:noFill' in fill) out.fill = { type: 'none' }
  const fillRef = readRef(style['a:fillRef'], theme)
  if (fillRef) out.fillRef = fillRef
  const edges = asXmlNode(style['a:tcBdr'])
  const lines: NonNullable<TablePartStyle['lines']> = {}
  for (const side of Object.keys(SIDES) as Array<keyof typeof SIDES>) {
    const read = readLine(edges[SIDES[side]], theme)
    if (read !== undefined) lines[side] = read
  }
  if (Object.keys(lines).length) out.lines = lines
  if (p['a:tcTxStyle']) {
    const tx = asXmlNode(p['a:tcTxStyle'])
    if (tx['@_b'] === 'on') out.bold = true
    const refIdx = asXmlNode(tx['a:fontRef'])['@_idx']
    if (refIdx === 'minor' || refIdx === 'major') out.fontRef = refIdx
    if (tx['a:font']) {
      const f = asXmlNode(tx['a:font'])
      const face = (tag: string) => asXmlNode(f[tag])['@_typeface'] as string | undefined
      out.font = { latin: face('a:latin'), ea: face('a:ea'), cs: face('a:cs') }
    }
    const c = readColor(tx, theme)
    if (c) out.textColor = c
  }
  return Object.keys(out).length ? out : undefined
}

/** One line of a region: null where it says there is none, undefined where it says nothing. */
function readLine(edge: unknown, theme: Theme | undefined): Stroke | null | undefined {
  const lnRaw = asXmlNode(edge)['a:ln']
  if (lnRaw) {
    const ln = asXmlNode(lnRaw)
    if ('a:noFill' in ln) return null
    const c = readColor(ln['a:solidFill'], theme)
    if (!c) return undefined
    const compound = ln['@_cmpd']
    return {
      ...line(c, parseInt(String(ln['@_w']), 10) || 12700),
      ...(compound === 'dbl' ||
      compound === 'thickThin' ||
      compound === 'thinThick' ||
      compound === 'tri'
        ? { compound }
        : {}),
    }
  }
  // <a:lnRef idx>: theme lnStyleLst template; the ref's child color substitutes phClr
  const refRaw = asXmlNode(edge)['a:lnRef']
  if (refRaw) {
    const ref = asXmlNode(refRaw)
    const c = readColor(ref, theme)
    if (!c) return undefined
    const idx = parseInt(String(ref['@_idx'] ?? '0'), 10) || 0
    const tplLn = asXmlNode(asXmlNode(theme?.lnStyles?.[idx - 1])['a:ln'])
    return line(c, parseInt(String(tplLn['@_w']), 10) || 12700)
  }
  return undefined
}

function parseTableStylesXml(
  xml: string,
  styleId: string,
  theme: Theme | undefined,
): TableStyleDef | undefined {
  let doc: XmlNode
  try {
    doc = asXmlNode(tsParser.parse(xml))
  } catch {
    return undefined
  }
  const list = asXmlNode(doc['a:tblStyleLst'])['a:tblStyle'] ?? []
  const style = xmlArray(list).find((s) => s['@_styleId'] === styleId)
  if (!style) return undefined
  const def: TableStyleDef = {}
  const tblBgRaw = style['a:tblBg']
  if (tblBgRaw) {
    const bg = asXmlNode(tblBgRaw)
    const direct = readColor(asXmlNode(bg['a:fill'])['a:solidFill'], theme)
    if (direct) def.tblBg = solid(direct)
    const ref = readRef(bg['a:fillRef'], theme)
    if (ref) def.tblBgRef = ref
    const effect = readRef(bg['a:effectRef'], theme)
    if (effect) def.effectRef = effect
  }
  for (const key of REGIONS) {
    const p = readPart(style['a:' + key], theme)
    if (p) def[key] = p
  }
  return Object.keys(def).length ? def : undefined
}

/** The style's fill and text for cell (r, c): each region overrides what those under it say. */
export function cellPartStyle(
  def: TableStyleDef,
  flags: TableStyleFlags,
  r: number,
  c: number,
  nRows: number,
  nCols: number,
): TablePartStyle {
  const out: TablePartStyle = {}
  for (const [region] of regionsOf(flags, r, c, nRows, nCols)) {
    const { lines: _lines, ...part } = def[region] ?? {}
    // one fill at a time: a colour hides a theme fill under it, and the other way round
    if (part.fill) delete out.fillRef
    if (part.fillRef) delete out.fill
    Object.assign(out, part)
  }
  return out
}
