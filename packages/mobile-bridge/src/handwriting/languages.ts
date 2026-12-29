import type { Lang } from '@genoffice/i18n'

/** What ML Kit calls each language of the app. It has a model for all of them. Korean first. */
export const ML_KIT_TAGS: Record<Lang, string> = {
  ko: 'ko',
  en: 'en-US',
  ja: 'ja',
  zh: 'zh-Hani-CN',
  'zh-TW': 'zh-Hani-TW',
  vi: 'vi',
  th: 'th',
  id: 'id',
  ms: 'ms',
  hi: 'hi',
  fr: 'fr',
  de: 'de',
  es: 'es',
  pt: 'pt',
  it: 'it',
  nl: 'nl-NL',
  pl: 'pl',
  cs: 'cs',
  tr: 'tr-TR',
  ru: 'ru',
  ar: 'ar',
  he: 'he',
}

/**
 * Vision's name for a language of the app, out of those that this version of iOS reads. They are
 * like `ko-KR`, and the two kinds of Chinese go by their script.
 */
export function visionTag(lang: Lang, known: readonly string[]): string | undefined {
  const name = lang === 'zh' ? 'zh-Hans' : lang === 'zh-TW' ? 'zh-Hant' : lang
  return known.find((tag) => tag === name || tag.startsWith(`${name}-`))
}
