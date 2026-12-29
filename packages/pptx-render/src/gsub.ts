/**
 * The part of a font's GSUB table that puts one glyph in the place of another, one for one.
 * opentype.js leaves these out, and cannot read the table of some Korean faces at all.
 */
const SINGLE_SUBSTITUTION = 1
const EXTENSION = 7

/** Glyphs of a coverage table, in its order. */
function coveredGlyphs(view: DataView, at: number): number[] {
  const count = view.getUint16(at + 2)
  const out: number[] = []
  for (let i = 0; i < count; i++) {
    if (view.getUint16(at) === 1) out.push(view.getUint16(at + 4 + 2 * i))
    else {
      const last = view.getUint16(at + 6 + 6 * i)
      for (let g = view.getUint16(at + 4 + 6 * i); g <= last; g++) out.push(g)
    }
  }
  return out
}

/**
 * Glyph -> the one the chosen features put in its place. `chosen` gets the tag of a feature and its
 * index in the table (see languageFeatures).
 */
export function replacedGlyphs(
  view: DataView,
  gsub: number,
  chosen: (tag: number, index: number) => boolean,
): Map<number, number> {
  const u16 = (at: number): number => view.getUint16(at)
  const features = gsub + u16(gsub + 6)
  const lookups = gsub + u16(gsub + 8)
  const used = new Set<number>()
  for (let i = 0; i < u16(features); i++) {
    const record = features + 2 + 6 * i
    if (!chosen(view.getUint32(record), i)) continue
    const feature = features + u16(record + 4)
    for (let k = 0; k < u16(feature + 2); k++) used.add(u16(feature + 4 + 2 * k))
  }
  const out = new Map<number, number>()
  for (const index of used) {
    const lookup = lookups + u16(lookups + 2 + 2 * index)
    for (let i = 0; i < u16(lookup + 4); i++) {
      let table = lookup + u16(lookup + 6 + 2 * i)
      let type = u16(lookup)
      if (type === EXTENSION) {
        type = u16(table + 2)
        table += view.getUint32(table + 4)
      }
      if (type !== SINGLE_SUBSTITUTION) continue
      const byDelta = u16(table) === 1
      coveredGlyphs(view, table + u16(table + 2)).forEach((glyph, n) => {
        const to = byDelta ? (glyph + u16(table + 4)) & 0xffff : u16(table + 6 + 2 * n)
        if (!out.has(glyph)) out.set(glyph, to)
      })
    }
  }
  return out
}

/** Indices of the features the table has for a language of a script; none without that language. */
export function languageFeatures(
  view: DataView,
  gsub: number,
  script: number,
  language: number,
): Set<number> {
  const u16 = (at: number): number => view.getUint16(at)
  /** Where the entry of a tag is, in a list of six bytes each: the tag and an offset */
  const entry = (list: number, count: number, tag: number): number | undefined => {
    for (let i = 0; i < count; i++)
      if (view.getUint32(list + 6 * i) === tag) return u16(list + 6 * i + 4)
    return undefined
  }
  const out = new Set<number>()
  const scripts = gsub + u16(gsub + 4)
  const scriptAt = entry(scripts + 2, u16(scripts), script)
  if (scriptAt === undefined) return out
  const table = scripts + scriptAt
  const languageAt = entry(table + 4, u16(table + 2), language)
  if (languageAt === undefined) return out
  const system = table + languageAt
  for (let i = 0; i < u16(system + 4); i++) out.add(u16(system + 6 + 2 * i))
  return out
}
