import { createI18n, defineStrings, type Lang, type Params } from '@genoffice/i18n'
import { zh } from './agent-connect/zh'
import { en } from './agent-connect/en'
import { ja } from './agent-connect/ja'
import { ko } from './agent-connect/ko'
import { fr } from './agent-connect/fr'
import { de } from './agent-connect/de'
import { es } from './agent-connect/es'
import { th } from './agent-connect/th'
import { id } from './agent-connect/id'
import { ru } from './agent-connect/ru'
import { ar } from './agent-connect/ar'
import { pt } from './agent-connect/pt'
import { it } from './agent-connect/it'
import { pl } from './agent-connect/pl'
import { cs } from './agent-connect/cs'
import { nl } from './agent-connect/nl'
import { ms } from './agent-connect/ms'
import { he } from './agent-connect/he'
import { hi } from './agent-connect/hi'
import { zhTW } from './agent-connect/zh-TW'
import { vi } from './agent-connect/vi'
import { tr } from './agent-connect/tr'

/**
 * Settings → Integrations, "use GenOffice from other AI apps". Sharded per
 * language; `zh` defines the key set.
 */
export const agentConnectUiStrings = defineStrings({
  zh,
  en,
  ja,
  ko,
  fr,
  de,
  es,
  th,
  id,
  ru,
  ar,
  pt,
  it,
  pl,
  cs,
  nl,
  ms,
  he,
  hi,
  'zh-TW': zhTW,
  vi,
  tr,
})

export type AgentConnectStringKey = keyof typeof zh

const translate = createI18n(agentConnectUiStrings)

export function agentConnectText(lang: Lang, key: AgentConnectStringKey, params?: Params): string {
  return translate(lang, key, params)
}
