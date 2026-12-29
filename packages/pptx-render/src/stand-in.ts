/**
 * The fonts PowerPoint for Windows takes characters from that a run's font has no glyph for.
 *
 * It never looks in the run's other font: the character decides, and for text whether the font
 * is a sans serif. The language of the run plays no part. Measured on a Korean PC with some 5,500
 * characters set in two fonts that have few of them, and with the faces Korean decks use; where
 * two fonts give a character the same width, by the shape drawn.
 */

const EMOJI = /\p{Emoji_Presentation}|\ufe0f/u
/** What Arial has of the old DOS symbols: ← ↑ → ↓ ↔ ↕ ─ ■ □ ▪ ▫ ▲ ► ▼ ◄ ◊ ○ ● ◘ ◙ ◦ */
const SHAPES =
  /[\u2016\u2190-\u2195\u2500\u25a0\u25a1\u25aa\u25ab\u25b2\u25ba\u25bc\u25c4\u25ca\u25cb\u25cf\u25d8\u25d9\u25e6]/
/** ⅰ and the numbers beyond ten: the Korean font has them at another width, or not at all */
const MS_GOTHIC = /[\u216a-\u2182\u2483-\u249b\u24b6-\u24c1]/
const EAST_ASIAN =
  /[\u1100-\u11ff\u203b\u2047-\u2049\u2160-\u2169\u2474-\u2482\u249c-\u24b5\u2501-\u254b\u260e\u260f\u2e80-\u301f\u3021-\u302f\u3031-\u303c\u303e-\u3243\u3248-\u3296\u3298\u329a-\u9fff\uac00-\ud7a3\uf900-\ufaff\uff00-\uffef]|[\u{20000}-\u{3ffff}]/u
const PUNCTUATION = /[\u2010-\u205e\u20a0-\u20c0\u2100-\u2115]/
const SYMBOLS =
  /[\u2023-\u2025\u2031\u203f-\u2043\u204a-\u205d\u232b-\u2358\u235a-\u2361\u2363-\u236a\u236c-\u236f\u23d0-\u23ff\u2440-\u244a\u24c2-\u24ff\u254c-\u259f\u25ac\u25ff-\u27bf\u2800-\u291e\u2b00-\u2b05\u2b08-\u2bff\u3020\u3030\u303d\u3244-\u3247\u3297\u3299]|[\u{1f000}-\u{1faff}]/u

/** Codes a font gives its own meaning to (Wingdings): no other font has the character */
const PRIVATE = /[\ue000-\uf8ff]/

/** The fonts to look in, first choice first. `sans` = the run's font is a sans serif by its PANOSE. */
export function standInFaces(char: string, sans: boolean): readonly string[] {
  if (PRIVATE.test(char)) return []
  if (EMOJI.test(char)) return ['Segoe UI Emoji', 'Segoe UI Symbol']
  if (SHAPES.test(char)) return ['Arial', 'Cambria Math']
  if (MS_GOTHIC.test(char)) return ['MS Gothic', 'Malgun Gothic']
  if (EAST_ASIAN.test(char)) return sans ? ['Malgun Gothic', 'MS Gothic'] : ['Batang', 'MS Gothic']
  if (!sans && PUNCTUATION.test(char)) return ['Times New Roman', 'Cambria Math']
  if (SYMBOLS.test(char)) return ['Segoe UI Symbol', 'Cambria Math']
  return ['Cambria Math', 'Segoe UI Symbol']
}

/** Whether a font's PANOSE (OS/2, ten numbers) calls it a sans serif. */
export function panoseSans(panose: ArrayLike<number> | undefined): boolean {
  return panose?.[0] === 2 && panose[1]! >= 11
}
