import { languageFeatures, replacedGlyphs } from './gsub'
import type { OpentypeFontLike } from './metrics'
import { sfntTables, tagOf } from './sfnt'

const HANG = tagOf('hang')
const KOREAN = tagOf('KOR ')
const LOCAL_FORMS = tagOf('locl')

/**
 * The space some Korean faces have for Korean text (font units): Noto Sans KR has one of 0.28em
 * beside its plain one of 0.224em, Noto Serif KR 0.31 beside 0.256.
 *
 * Measured on PowerPoint for Windows: it sets the Korean one where a single space stands right
 * between two Hangul syllables of the same formatting, whatever language the text is marked with,
 * and the plain one anywhere else (beside a mark, a digit, a Chinese character, another space). In a
 * face with CFF outlines (Noto Serif CJK KR) every space is the plain one. Nine words in ten of a
 * Korean line have such a space after them: 20 of them at 20pt make 22pt.
 *
 * `face` = where the table directory of the face is in the font file. Undefined for a face without
 * such a space.
 */
export function hangulSpace(
  file: DataView,
  face: number,
  font: Pick<OpentypeFontLike, 'charToGlyphIndex'>,
): number | undefined {
  try {
    const tables = sfntTables(file, face)
    const [glyf, gsub, hhea, hmtx] = ['glyf', 'GSUB', 'hhea', 'hmtx'].map((t) => tables.get(t))
    const space = font.charToGlyphIndex?.(' ')
    if (!glyf || !gsub || !hhea || !hmtx || !space) return undefined
    const korean = languageFeatures(file, gsub, HANG, KOREAN)
    if (!korean.size) return undefined
    const glyph = replacedGlyphs(
      file,
      gsub,
      (tag, index) => tag === LOCAL_FORMS && korean.has(index),
    ).get(space)
    if (glyph === undefined) return undefined
    // The last advance holds for every glyph after it
    return file.getUint16(hmtx + 4 * Math.min(glyph, file.getUint16(hhea + 34) - 1))
  } catch {
    return undefined
  }
}
