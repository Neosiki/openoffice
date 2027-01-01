import type { ReactElement } from 'react'
import { Dropdown } from '@genoffice/ui'
import { languageName } from '../format'
import { useI18n } from '../i18n/locale'

/** What the person here most likely speaks, by its code among `ModelsState.languages`. */
export const ownLanguage = (lang: string): string =>
  lang === 'zh-TW' ? 'zh-Hant' : lang.split('-')[0]!

/** The language that is spoken. The one of the screen comes first, as it is the likeliest. */
export function LanguageChoice({
  value,
  languages,
  onPick,
}: {
  value: string
  languages: readonly string[]
  onPick(language: string): void
}): ReactElement {
  const { lang, t } = useI18n()
  const own = ownLanguage(lang)
  const rest = languages
    .filter((code) => code !== own)
    .map((code) => ({ value: code, label: languageName(code, lang) }))
    .sort((a, b) => a.label.localeCompare(b.label, lang))
  return (
    <div className="vn-group">
      <span className="vn-label">{t('language')}</span>
      <Dropdown
        className="vn-choice"
        value={languages.includes(value) ? value : own}
        ariaLabel={t('language')}
        options={[{ value: own, label: languageName(own, lang) }, ...rest]}
        onPick={onPick}
      />
    </div>
  )
}
