import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import {
  createI18n,
  htmlDir,
  htmlLang,
  type Lang,
  type LangDicts,
  type Params,
} from '@genoffice/i18n'
import { strings as en } from './strings-en'
import { strings as ko } from './strings-ko'

// Voice notes are on trial: the other languages read English until the last texts are in.
const translate = createI18n({ en, ko, zh: en } as unknown as LangDicts<typeof en>)

export type StringKey = keyof typeof en
export type TFunc = (key: StringKey, params?: Params) => string

const LocaleContext = createContext<Lang>('en')
let current: Lang = 'en'

/** For code outside of components, in the language shown now. */
export const t: TFunc = (key, params) => translate(current, key, params)

export function LocaleProvider({ initial, children }: { initial: Lang; children: ReactNode }) {
  const [lang, setLang] = useState<Lang>(initial)
  current = lang
  useEffect(
    () =>
      window.voiceApi.onLanguageChanged((next) => {
        document.documentElement.lang = htmlLang(next)
        document.documentElement.dir = htmlDir(next)
        setLang(next)
      }),
    [],
  )
  return <LocaleContext.Provider value={lang}>{children}</LocaleContext.Provider>
}

/** `t` is a new function on every render: never put it in a hook dependency array. */
export function useI18n(): { lang: Lang; t: TFunc } {
  const lang = useContext(LocaleContext)
  return { lang, t: (key, params) => translate(lang, key, params) }
}
