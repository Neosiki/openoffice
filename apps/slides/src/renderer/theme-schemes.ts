/** Design > Colors: sets of theme colors the deck can take, its fonts and layouts staying as they are. */
import { THEME_PRESETS } from './themes'

export interface ThemeScheme {
  name: string
  /** dk1/lt1/dk2/lt2/accent1..6/hlink/folHlink -> RRGGBB */
  colors: Record<string, string>
}

export const SCHEME_SLOTS = [
  'dk1',
  'lt1',
  'dk2',
  'lt2',
  'accent1',
  'accent2',
  'accent3',
  'accent4',
  'accent5',
  'accent6',
  'hlink',
  'folHlink',
] as const
export type SchemeSlot = (typeof SCHEME_SLOTS)[number]

const scheme = (name: string, ...hex: string[]): ThemeScheme => ({
  name,
  colors: Object.fromEntries(SCHEME_SLOTS.map((slot, i) => [slot, hex[i]!])),
})

const OFFICE: readonly ThemeScheme[] = [
  // prettier-ignore
  scheme('Office 2007-2010', '000000', 'FFFFFF', '1F497D', 'EEECE1', '4F81BD', 'C0504D', '9BBB59', '8064A2', '4BACC6', 'F79646', '0000FF', '800080'),
  // prettier-ignore
  scheme('Grayscale', '000000', 'FFFFFF', '000000', 'F8F8F8', 'DDDDDD', 'B2B2B2', '969696', '808080', '5F5F5F', '4D4D4D', '5F5F5F', '919191'),
]

/** The sets that come with the app: the colors of its themes, and two more of Office's */
export const BUILTIN_SCHEMES: readonly ThemeScheme[] = [
  ...THEME_PRESETS.map(({ name, colors }) => ({ name, colors })),
  ...OFFICE,
]

export const sameColors = (a: ThemeScheme, b: ThemeScheme): boolean =>
  SCHEME_SLOTS.every((k) => a.colors[k]?.toUpperCase() === b.colors[k]?.toUpperCase())

const KEY = 'slides-theme-colors'
const MAX_OWN = 24

const isScheme = (value: unknown): value is ThemeScheme => {
  const { name, colors } = (value ?? {}) as Partial<ThemeScheme>
  return (
    typeof name === 'string' &&
    !!colors &&
    SCHEME_SLOTS.every((slot) => /^[0-9A-F]{6}$/i.test(String(colors[slot])))
  )
}

/** The sets the user made, the newest first; kept with the app, not in the deck */
export function ownSchemes(): ThemeScheme[] {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    return Array.isArray(kept) ? kept.filter(isScheme) : []
  } catch {
    return []
  }
}

/** Keeps a set, in the place of the one with its name. */
export function keepScheme(made: ThemeScheme): void {
  const others = ownSchemes().filter(({ name }) => name !== made.name)
  localStorage.setItem(KEY, JSON.stringify([made, ...others].slice(0, MAX_OWN)))
}

export function forgetScheme(name: string): void {
  localStorage.setItem(KEY, JSON.stringify(ownSchemes().filter((s) => s.name !== name)))
}
