/**
 * What PowerPoint for Windows sets text in when no family of the PC has the name of its font.
 * Measured on some 900 names, by the steps of their letters and pictures of their Hangul:
 *   - A family with a style after its name ("Georgia Italic", "Cambria Regular") is that family.
 *     The style counts where the whole is the full name of a face: "Arial Bold" is a bold face,
 *     "굴림 Bold" plain Gulim, for Gulim has no other. Nothing is read after a dash, a comma or a
 *     bracket ("Georgia-Bold", "HY견고딕,Bold", "Calibri (본문)").
 *   - Some names stand for a font of Windows by how they begin.
 *   - Any other goes by the character set the file gives along with the name: Calibri for none,
 *     Malgun Gothic for a Korean one. What the name says of its weight ("Futura Black"), its
 *     PANOSE, its pitch and the language of the text have no part in it.
 */
import type { RunStyle } from '@genoffice/pptx-render'

type CharacterSet = NonNullable<RunStyle['substScript']>

/** The family a name begins with, when a style or a dash, comma or bracket comes after it. */
export function familyBeforeStyle(name: string): string | undefined {
  return /^(.+?)(?:\s+(?:bold italic|bold|italic|regular)|\s*[-,(].*)$/i.exec(name.trim())?.[1]
}

/** Read in order, on names in lower case and full-width letters made plain. */
type Beginnings = ReadonlyArray<readonly [RegExp, string]>

/** These hold whatever the character set. The first four are Windows' own substitutions. */
const SAME: Beginnings = [
  [/^(?:arial|helvetica$)/, 'Arial'],
  [/^times(?:$| new roman)/, 'Times New Roman'],
  [/^courier/, 'Courier New'],
  [/^ms (?:sans serif|shell dlg)/, 'Microsoft Sans Serif'],
  [/^(?:メイリオ|游|ms p?(?:ゴシック|明朝)|hg.*ゴシック)/, 'Yu Gothic'],
  [/^(?:黑体|楷体|仿宋|等线|华文)/, 'Microsoft YaHei'],
  [/^新?細明體/, 'Microsoft JhengHei'],
]

/** These give way to a character set. */
const LIKE: Beginnings = [
  [/^(?:helv|geneva|liberation sans|roboto)/, 'Arial'],
  [/^(?:times|tms rmn|cg times|new york|liberation serif)/, 'Times New Roman'],
  [/^(?:proxima nova|segoe condensed)/, 'Tahoma'],
  [/^(?:segoe|lucida grande|myriad pro|droid sans|open sans|lato|poppins|나눔고딕)/, 'Segoe UI'],
  [/^futura/, 'Century Gothic'],
  [/^(?:palatino|adobe caslon pro)/, 'Palatino Linotype'],
  [
    /^(?:맑은|나눔(?:명조|바른|손글씨|스퀘어)|함초롬|휴먼(?:명조|고딕|굵은샘체)|hy(?:견고딕|헤드라인m|그래픽)|바탕|바른바탕체)/,
    'Malgun Gothic',
  ],
  [/^(?:dejavu sans|skia)/, 'Verdana'],
  [/^american typewriter/, 'Courier New'],
  [/^baskerville/, 'Baskerville Old Face'],
  [/^adobe garamond/, 'Garamond'],
  [/^cg omega/, 'Candara'],
  [/^avenir book/, 'Tw Cen MT'],
  [/^chalkduster/, 'Comic Sans MS'],
]

/** The font of Windows a name stands for. `same` = PowerPoint takes the two for one font. */
export function windowsNamesake(
  name: string,
  charset?: CharacterSet,
): { family: string; same: boolean } | undefined {
  const key = name.normalize('NFKC').toLowerCase().trim()
  const of = (list: Beginnings): string | undefined =>
    list.find(([begins]) => begins.test(key))?.[1]
  const same = of(SAME)
  if (same) return { family: same, same: true }
  const like = charset ? undefined : of(LIKE)
  return like ? { family: like, same: false } : undefined
}

/** What a character set stands for, in the order of what the PC may have. */
export const WINDOWS_FACES: Record<CharacterSet, string[]> = {
  ko: ['Malgun Gothic', 'Gulim'],
  ja: ['Yu Gothic', 'Meiryo', 'MS Gothic'],
  sc: ['Microsoft YaHei', 'DengXian', 'SimSun'],
  tc: ['Microsoft JhengHei', 'PMingLiU'],
}
