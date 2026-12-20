/** Texts the main process shows for voice notes. */
import { createI18n, getUiLang, type LangDicts, type Params } from '@genoffice/i18n'
import { en } from './i18n/en'
import { ko } from './i18n/ko'

// The other languages come with the last texts of the page; until then they read English.
const translate = createI18n({ en, ko, zh: en } as unknown as LangDicts<typeof en>)

export type MainText = keyof typeof en

export function tm(key: MainText, params?: Params): string {
  return translate(getUiLang(), key, params)
}
