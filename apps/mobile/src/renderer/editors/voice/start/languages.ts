import type { Lang } from '@genoffice/i18n'
import type { HearModels } from '@genoffice/mobile-bridge/voice'
import { languageName } from '../format'

/** What there are models for (`SPEECH_LANGUAGES` in `packages/speech/src/models.ts`). */
export const VOICE_LANGUAGES: readonly string[] = [
  'ar',
  'cs',
  'de',
  'el',
  'en',
  'es',
  'fr',
  'he',
  'hi',
  'id',
  'it',
  'ja',
  'ko',
  'ms',
  'nl',
  'pl',
  'pt',
  'ru',
  'th',
  'tr',
  'vi',
  'zh',
  'zh-Hant',
]

const known = (code: string): string | undefined => {
  if (/^zh[-_](tw|hk|mo|hant)/i.test(code)) return 'zh-Hant'
  const base = code.toLowerCase().split(/[-_]/)[0]
  return VOICE_LANGUAGES.find((language) => language === base)
}

/**
 * What is spoken in a note: its language, or that of the app where the note does not say, like one
 * of an earlier version, in which the model found out by itself (`auto`).
 */
export const spokenLanguage = (code: string, app: string): string =>
  known(code) ?? known(app) ?? 'en'

/** How much must be fetched before something in this language can be written down. */
export function modelsLeft({ voices, words }: HearModels, spoken: string): number {
  const own = words.find(({ languages }) => languages.includes(spoken))
  const left = [voices, own].map((model) => (model ? model.bytes - model.have : 0))
  return Math.max(0, left[0]! + left[1]!)
}

/** With their names in the language of the app, which comes first. */
export function languageChoices(lang: Lang): { value: string; label: string }[] {
  const own = spokenLanguage(lang, lang)
  return VOICE_LANGUAGES.map((code) => ({ value: code, label: languageName(code, lang) })).sort(
    (a, b) =>
      Number(b.value === own) - Number(a.value === own) || a.label.localeCompare(b.label, lang),
  )
}
