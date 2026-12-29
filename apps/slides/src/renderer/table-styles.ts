/** The built-in table styles as the gallery groups and names them. */
import type { TFunc } from './i18n/locale'

/** PowerPoint's sections: which of its styles, counted from the first, each one starts with */
export const TABLE_STYLE_SECTIONS = [
  ['ribbonTsBest', 0, 14],
  ['ribbonTsLight', 14, 35],
  ['ribbonTsMedium', 35, 63],
  ['ribbonTsDark', 63, 74],
] as const

/** "No Style, No Grid": what is left of a style that is taken away */
export const NO_TABLE_STYLE = '{2D5ABB26-0587-4C30-8999-92F81FD0307C}'

const FAMILIES = {
  Themed: 'ribbonTsThemedN',
  Light: 'ribbonTsLightN',
  Medium: 'ribbonTsMediumN',
  Dark: 'ribbonTsDarkN',
} as const

/** The name of a style in the language of the app, from PowerPoint's English one */
export function tableStyleLabel(t: TFunc, name: string): string {
  if (name === 'No Style, No Grid') return t('ribbonTsNoGrid')
  if (name === 'No Style, Table Grid') return t('ribbonTsGrid')
  const [, family, n, accent, other] =
    /^(Themed|Light|Medium|Dark) Style (\d)(?: - Accent (\d)(?:\/Accent (\d))?)?$/.exec(name) ?? []
  if (!family) return name
  const style = t(FAMILIES[family as keyof typeof FAMILIES], { n: n! })
  return accent ? t('ribbonTsAccent', { style, n: other ? `${accent}/${other}` : accent }) : style
}
