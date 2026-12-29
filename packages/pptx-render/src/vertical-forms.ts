import { replacedGlyphs } from './gsub'
import type { OpentypeFontLike } from './metrics'
import { sfntTables, tagOf } from './sfnt'

/**
 * What a character of a TrueType face takes and looks like in vertical text (font units), read
 * from the tables opentype.js leaves out. Measured on PowerPoint for Windows with ten faces:
 *   - A letter steps by its `vmtx` advance, its ink one top bearing below the start of the step.
 *     A face without that table steps by its typographic height, the baseline at sTypoAscender.
 *   - Brackets, commas and other marks with a glyph of their own for vertical text (GSUB `vert`)
 *     take the step and the place of that glyph.
 */
export interface VerticalForm {
  advance: number
  /** Where the character's level glyph covers its vertical form: its origin, down from the start
   *  of the step and right from the left edge of the em box */
  down: number
  across: number
  /** The glyph lies on its side there, as brackets do */
  turned?: true
}

const VERT = tagOf('vert')
const VRT2 = tagOf('vrt2')
/** Up to this ratio of its sides an ink box counts as square */
const SQUARE = 1.25

interface Ink {
  left: number
  bottom: number
  right: number
  top: number
}

/** Reads the vertical forms of a face, given the bytes of that face alone. */
export function verticalReader(
  sfnt: ArrayBuffer,
  font: Pick<OpentypeFontLike, 'charToGlyphIndex'>,
): NonNullable<OpentypeFontLike['vertical']> {
  const view = new DataView(sfnt)
  const u16 = (at: number): number => view.getUint16(at)
  const i16 = (at: number): number => view.getInt16(at)
  const table = sfntTables(view, 0)
  const [glyf, loca, head, os2] = ['glyf', 'loca', 'head', 'OS/2'].map((t) => table.get(t))
  if (!glyf || !loca || !head || !os2 || !font.charToGlyphIndex) return () => null
  const typoAscent = i16(os2 + 68)
  const typoHeight = typoAscent - i16(os2 + 70)
  const vhea = table.get('vhea')
  const vmtx = table.get('vmtx')
  // The last advance holds for every glyph after it; those carry their top bearing alone
  const longs = vhea && vmtx ? u16(vhea + 34) : 0
  const gsub = table.get('GSUB')
  const forms = gsub
    ? replacedGlyphs(view, gsub, (tag) => tag === VERT || tag === VRT2)
    : new Map<number, number>()

  const longLoca = u16(head + 50) === 1
  const offset = (glyph: number): number =>
    longLoca ? view.getUint32(loca + 4 * glyph) : 2 * u16(loca + 2 * glyph)
  const inkOf = (glyph: number): Ink | undefined => {
    const at = offset(glyph)
    if (offset(glyph + 1) <= at) return undefined
    const [left, bottom, right, top] = [2, 4, 6, 8].map((n) => i16(glyf + at + n)) as [
      number,
      number,
      number,
      number,
    ]
    return { left, bottom, right, top }
  }
  /** A bracket is long one way and its vertical glyph the other; a comma is about as wide as high */
  const lies = (own: Ink, form: Ink): boolean => {
    const long = (own.right - own.left) / (own.top - own.bottom)
    const formLong = (form.right - form.left) / (form.top - form.bottom)
    return long > SQUARE ? formLong < 1 : long < 1 / SQUARE && formLong > 1
  }

  return (char) => {
    const glyph = font.charToGlyphIndex!(char)
    if (!glyph) return null
    const form = forms.get(glyph) ?? glyph
    const own = inkOf(glyph)
    const ink = form === glyph ? own : inkOf(form)
    const advance = longs ? u16(vmtx! + 4 * Math.min(form, longs - 1)) : typoHeight
    if (!own || !ink) return { advance, down: typoAscent, across: 0 }
    const above = !longs
      ? typoAscent - ink.top
      : i16(vmtx! + (form < longs ? 4 * form + 2 : 4 * longs + 2 * (form - longs)))
    if (form === glyph) return { advance, down: above + own.top, across: 0 }
    // The level glyph goes where its middle is the middle of the vertical one
    const midX = (ink.left + ink.right) / 2
    const midY = above + (ink.top - ink.bottom) / 2
    const ownX = (own.left + own.right) / 2
    const ownY = (own.bottom + own.top) / 2
    return lies(own, ink)
      ? { advance, down: midY - ownX, across: midX - ownY, turned: true }
      : { advance, down: midY + ownY, across: midX - ownX }
  }
}
