/**
 * Bold text in a family that has no bold face.
 *
 * PowerPoint for Windows thickens the letters it has, and their steps change with them. Measured
 * at 1000pt, to the font unit, on every such family of a PC (265) and on 26 more that decks
 * carried along:
 *   - a face of weight 600 or more is bold enough as it is;
 *   - CFF outlines gain 27 units a letter, however many the em has;
 *   - a TrueType face whose letters need not widen in proportion to their size (head.flags bit 2
 *     or 4, and no LTSH table to say from which size on they do) is set in 98% of the em, rounded
 *     up, and gains one unit: 18.5 thousandths narrower at an em. Most Korean faces are of these;
 *   - any other TrueType face gains one unit.
 * A letter's step matters where it adds up: 30 letters of 20pt are 11pt shorter in bold Batang,
 * and 17pt longer in a bold OTF.
 */
import { sfntTables } from './sfnt'

const BOLD_ENOUGH = 600
const CFF_GAIN = 27
/** "Instructions may depend on point size" and "Instructions may alter advance width" */
const UNEVEN = 0b10100

/** What a face's advances (font units) become when it has to be made bold; `letters` = how many
 *  of them `units` is the sum of. */
export type BoldStep = (units: number, letters?: number) => number

const hasCff = (tables: ReadonlyMap<string, number>): boolean =>
  tables.has('CFF ') || tables.has('CFF2')

/** `face` = where the table directory of the face is in the font file. Undefined for a face that is
 *  bold enough, or that cannot be read. */
export function boldStep(file: DataView, face = 0): BoldStep | undefined {
  try {
    const tables = sfntTables(file, face)
    const os2 = tables.get('OS/2')
    const head = tables.get('head')
    if (os2 === undefined || head === undefined) return undefined
    if (file.getUint16(os2 + 4) >= BOLD_ENOUGH) return undefined
    if (hasCff(tables)) return (units, letters = 1) => units + CFF_GAIN * letters
    const flags = file.getUint16(head + 16)
    const em = file.getUint16(head + 18)
    if (!(flags & UNEVEN) || tables.has('LTSH')) return (units, letters = 1) => units + letters
    const smaller = (Math.floor(0.98 * em) + 1) / em
    return (units, letters = 1) => Math.round(units * smaller) + letters
  } catch {
    return undefined
  }
}

const THIN = 200
/** OS/2 fsSelection: the face says it is the regular one */
const REGULAR = 1 << 6

/**
 * Whether plain text in the face is thickened as well. PowerPoint does that to thin CFF faces that
 * do not say they are regular: S-Core Dream 4 has weight 200, and every letter gains the 27 units.
 */
export function thickensPlain(file: DataView, face = 0): boolean {
  try {
    const tables = sfntTables(file, face)
    const os2 = tables.get('OS/2')
    return (
      os2 !== undefined &&
      hasCff(tables) &&
      file.getUint16(os2 + 4) <= THIN &&
      !(file.getUint16(os2 + 62) & REGULAR)
    )
  } catch {
    return false
  }
}
