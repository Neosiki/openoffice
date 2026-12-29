/** Review > Language: marks the document, the slide or the selected objects as text of a language. */
import { useState } from 'react'
import { useI18n } from '../i18n/locale'
import { PROOFING_LANGUAGES, languageName } from '../proofing-languages'
import type { LanguageScope, ScopeLanguages } from '../text-language'
import { useModalDialog } from './modal-dialog'

const SCOPES = [
  ['document', 'appLangScopeDocument'],
  ['slide', 'appLangScopeSlide'],
  ['selected', 'appLangScopeSelected'],
] as const

export function LanguageDialog({
  initial,
  onApply,
  onClose,
}: {
  initial: ScopeLanguages
  onApply: (scope: LanguageScope, lang: string) => void
  onClose: () => void
}) {
  const { titleId, dialogProps } = useModalDialog(onClose)
  const { t, lang: uiLang } = useI18n()
  const [scope, setScope] = useState<LanguageScope>(initial.selected ? 'selected' : 'document')
  // picked by hand; until then the list shows what the scope is, or most likely should be
  const [picked, setPicked] = useState<string | null>(null)
  const now = initial[scope] ?? initial.document
  const known: readonly string[] = PROOFING_LANGUAGES
  const guess =
    (now.hangul ? 'ko-KR' : known.find((tag) => tag.split('-')[0] === uiLang.split('-')[0])) ??
    'en-US'
  const lang = picked ?? (now.lang || guess)
  const tags = known.includes(lang) ? known : [lang, ...known]

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" {...dialogProps} onClick={(e) => e.stopPropagation()}>
        <h2 id={titleId}>{t('appLangTitle')}</h2>
        <div className="dlg-radio-row" role="radiogroup" aria-label={t('appLangTitle')}>
          {SCOPES.filter(([value]) => value !== 'selected' || initial.selected).map(
            ([value, label]) => (
              <label key={value} className="dlg-radio">
                <input
                  type="radio"
                  name="language-scope"
                  checked={scope === value}
                  onChange={() => setScope(value)}
                />
                {t(label)}
              </label>
            ),
          )}
        </div>
        <select
          autoFocus
          aria-label={t('appLangTitle')}
          value={lang}
          onChange={(e) => setPicked(e.target.value)}
        >
          {tags.map((tag) => (
            <option key={tag} value={tag}>
              {languageName(tag, uiLang)}
            </option>
          ))}
        </select>
        <p className="dlg-help">{t('appLangNote')}</p>
        <div className="modal-actions">
          <button onClick={onClose}>{t('ribbonCancel')}</button>
          <button className="primary" onClick={() => onApply(scope, lang)}>
            {t('ribbonOk')}
          </button>
        </div>
      </div>
    </div>
  )
}
