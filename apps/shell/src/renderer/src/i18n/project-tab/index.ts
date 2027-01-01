import { useCallback } from 'react'
import {
  brandText,
  format,
  htmlLang,
  platformShortcuts,
  type Lang,
  type Params,
} from '@genoffice/i18n'
import { useI18n } from '../../locale'
import { ai } from './ai'
import { align } from './align'
import { changes } from './changes'
import { documents } from './documents'
import { notice } from './notice'
import { proposal } from './proposal'
import { settings } from './settings'
import { shared } from './shared'
import { shell } from './shell'
import { suggest } from './suggest'
import { work } from './work'
import { workEdit } from './workEdit'
import { workPanel } from './workPanel'
import { workSigns } from './workSigns'
import type { ProjectTabGroup, ProjectTabKeys, ProjectTabStrings } from './types'

export const projectTabStrings: ProjectTabStrings = {
  ai,
  align,
  changes,
  documents,
  notice,
  proposal,
  settings,
  shared,
  shell,
  suggest,
  work,
  workEdit,
  workPanel,
  workSigns,
}

const pluralRules = new Map<Lang, Intl.PluralRules>()

function pluralCategory(lang: Lang, count: number): Intl.LDMLPluralRule {
  let rules = pluralRules.get(lang)
  if (!rules) pluralRules.set(lang, (rules = new Intl.PluralRules(htmlLang(lang))))
  return rules.select(count)
}

/** `{count, plural, one {# place} few {# places} other {# places}}`, the categories of CLDR */
const PLURAL = /\{(\w+), plural,((?:\s*\w+\s*\{[^{}]*\})+)\s*\}/g

function withPlurals(text: string, lang: Lang, params: Params): string {
  return text.replace(PLURAL, (whole, name: string, forms: string) => {
    const count = Number(params[name])
    if (!Number.isFinite(count)) return whole
    const said = new Map(
      [...forms.matchAll(/(\w+)\s*\{([^{}]*)\}/g)].map(([, category, form]) => [category, form]),
    )
    const form = said.get(pluralCategory(lang, count)) ?? said.get('other')
    return form === undefined ? whole : form.replaceAll('#', String(count))
  })
}

export function projectTabText<G extends ProjectTabGroup>(
  lang: Lang,
  group: G,
  key: ProjectTabKeys[G],
  params: Params = {},
): string {
  const written = withPlurals(projectTabStrings[group][lang][key], lang, params)
  return format(brandText(platformShortcuts(written), lang), params)
}

export type ProjectTabTextOf<G extends ProjectTabGroup> = (
  key: ProjectTabKeys[G],
  params?: Params,
) => string

/** The strings of one group in the language of the screen */
export function useProjectTabText<G extends ProjectTabGroup>(group: G): ProjectTabTextOf<G> {
  const { lang } = useI18n()
  return useCallback((key, params) => projectTabText(lang, group, key, params), [lang, group])
}
