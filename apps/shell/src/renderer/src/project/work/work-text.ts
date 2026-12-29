import { useCallback } from 'react'
import type { Lang, Params } from '@genoffice/i18n'
import { projectTabText, type ProjectTabTextOf } from '../../i18n/project-tab'
import type { ProjectTabKeys } from '../../i18n/project-tab/types'
import { useI18n } from '../../locale'
import { nameOf } from '../document-path'
import { withParticles } from '../particles'

export type WorkText = ProjectTabTextOf<'work'>
/** The same work in the AI panel, in the settings, and the draft of the instructions */
export type PanelText = ProjectTabTextOf<'workPanel'>

const spoken = (lang: Lang, text: string): string => (lang === 'ko' ? withParticles(text) : text)

export const workText = (lang: Lang, key: ProjectTabKeys['work'], params?: Params): string =>
  spoken(lang, projectTabText(lang, 'work', key, params))

export const panelText = (lang: Lang, key: ProjectTabKeys['workPanel'], params?: Params): string =>
  spoken(lang, projectTabText(lang, 'workPanel', key, params))

export function useWorkText(): WorkText {
  const { lang } = useI18n()
  return useCallback((key, params) => workText(lang, key, params), [lang])
}

export function usePanelText(): PanelText {
  const { lang } = useI18n()
  return useCallback((key, params) => panelText(lang, key, params), [lang])
}

/** What a file is called in a sentence: its name without folder and extension */
export const titleOf = (path: string): string => nameOf(path).replace(/(?<=.)\.[^.\s]{1,8}$/, '')

/** "A and B" */
export function joined(lang: Lang, names: readonly string[]): string {
  if (lang === 'ko' && names.length > 1) {
    return `${names.slice(0, -1).join(', ')}과(와) ${names.at(-1)}`
  }
  return new Intl.ListFormat(lang, { type: 'conjunction' }).format(names)
}

/** Materials named in a sentence; the rest are counted */
const NAMED = 2

/** What a document is written from, before (`written`) or after (`made`) it is there */
export function fromText(
  tx: WorkText,
  how: 'written' | 'made',
  from: readonly string[],
): string | null {
  if (from.length === 0) return how === 'written' ? tx('writtenNew') : null
  const names = from.slice(0, NAMED).map(titleOf).join(', ')
  const more = from.length - NAMED
  return more > 0 ? tx(`${how}FromMore`, { names, count: more }) : tx(`${how}From`, { names })
}
