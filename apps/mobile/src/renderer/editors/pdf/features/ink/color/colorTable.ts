// The colors behind [+] of every color row (pens, highlighters, text boxes, the lasso): one table
// of 36, what a color is called, and the ones picked last. No React.
import { hsvToRgb, rgbToHsv } from '../../../../../../../../pdf/src/renderer/color-presets'
import type { MobileStringKey } from '../../../../../i18n/strings'
import type { Params } from '@genoffice/i18n'
import type { Rgb } from '../../draw/drawGeometry'

/** Columns and rows of the table. */
export const MORE_COLORS_COLUMNS = 6

const GRAYS = [
  [27, 28, 31],
  [75, 77, 82],
  [123, 126, 133],
  [169, 172, 179],
  [213, 215, 220],
  [255, 255, 255],
] as const
/** Red, orange, yellow, green, blue, purple. */
const HUES = [4, 26, 46, 140, 218, 272]
/** HSL lightness of each row under the grays, dark to light. */
const LIGHTNESS = [0.26, 0.38, 0.5, 0.66, 0.82]

const fromHsl = (h: number, s: number, l: number): [number, number, number] => {
  const v = l + s * Math.min(l, 1 - l)
  return hsvToRgb(h, v === 0 ? 0 : 2 * (1 - l / v), v)
}

/** Document colors. One column a hue, one row a tone; the grays on top. */
export const MORE_COLORS: readonly Rgb[] = [
  ...GRAYS,
  ...LIGHTNESS.flatMap((l) => HUES.map((h) => fromHsl(h, l > 0.6 ? 0.82 : 0.72, l))),
].map(([r, g, b]) => [r / 255, g / 255, b / 255])

/** The same color once it is written in 8 bits a channel. */
export const sameInk = (a: readonly number[], b: readonly number[]): boolean =>
  a.length === b.length && a.every((v, i) => Math.round(v * 255) === Math.round(b[i]! * 255))

// ── names ───────────────────────────────────────────────────────────────────

const HUE_NAMES: readonly { readonly upTo: number; readonly key: MobileStringKey }[] = [
  { upTo: 15, key: 'pdfDrawColorRed' },
  { upTo: 38, key: 'pdfPensColorOrange' },
  { upTo: 68, key: 'pdfDrawColorYellow' },
  { upTo: 172, key: 'pdfDrawColorGreen' },
  { upTo: 245, key: 'pdfDrawColorBlue' },
  { upTo: 315, key: 'pdfPensColorPurple' },
  { upTo: 360, key: 'pdfDrawColorRed' },
]

const TONES: readonly { readonly upTo: number; readonly key: MobileStringKey | null }[] = [
  { upTo: 0.32, key: 'pdfPensToneDarkest' },
  { upTo: 0.44, key: 'pdfPensToneDark' },
  { upTo: 0.6, key: null },
  { upTo: 0.74, key: 'pdfPensToneLight' },
  { upTo: 1, key: 'pdfPensToneLightest' },
]

type T = (key: MobileStringKey, params?: Params) => string

/** What a color is called: its hue, and how dark or light it is ("Dark blue"). */
export function colorName(t: T, color: readonly number[]): string {
  const [r, g, b] = color.map((v) => v * 255) as [number, number, number]
  const [hue, saturation] = rgbToHsv(r, g, b)
  const lightness = (Math.max(r, g, b) + Math.min(r, g, b)) / 510
  const gray = saturation < 0.15
  if (gray && lightness < 0.18) return t('pdfDrawColorBlack')
  if (gray && lightness > 0.95) return t('pdfPensColorWhite')
  const name = t(gray ? 'pdfPensColorGray' : HUE_NAMES.find((h) => hue <= h.upTo)!.key)
  const tone = TONES.find((step) => lightness <= step.upTo)!.key
  return tone ? t(tone, { color: name.toLowerCase() }) : name
}

// ── the ones picked last ────────────────────────────────────────────────────

/** localStorage key of the colors picked last (device only). */
export const RECENT_COLORS_KEY = 'ieum-mobile-pdf-recent-colors'
/** As many as one row of the table. */
export const RECENT_COLORS_MAX = MORE_COLORS_COLUMNS

const isRgb = (v: unknown): v is Rgb =>
  Array.isArray(v) && v.length === 3 && v.every((n) => typeof n === 'number' && n >= 0 && n <= 1)

export function loadRecentColors(): Rgb[] {
  try {
    const stored: unknown = JSON.parse(window.localStorage.getItem(RECENT_COLORS_KEY) ?? '[]')
    return Array.isArray(stored) ? stored.filter(isRgb).slice(0, RECENT_COLORS_MAX) : []
  } catch {
    return []
  }
}

/** Puts `color` first among the ones picked last. */
export function rememberColor(color: Rgb): void {
  const rest = loadRecentColors().filter((c) => !sameInk(c, color))
  try {
    window.localStorage.setItem(
      RECENT_COLORS_KEY,
      JSON.stringify([color, ...rest].slice(0, RECENT_COLORS_MAX)),
    )
  } catch {
    // not remembered: the table still has every color
  }
}
