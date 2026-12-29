import {
  FREE_PARTNER_ID,
  GEMINI_FREE_MODEL,
  activeCustomEndpoint,
  isChatOnlyProvider,
  isOpenRouterFreeModel,
  isSubscriptionProvider,
  localModelCapabilities,
  providerSelectionOf,
  selectAiProvider,
  type AiProviderId,
  type AiSettings,
  type AiSubscriptionStatuses,
} from '@genoffice/ai-provider/browser'
import type { Lang } from '@genoffice/i18n'
import type { WorkAi } from '@genoffice/project-store/work-api'
import { aiProviderDisplayName, aiSubscriptionText } from '@genoffice/ui'
import { exactAi, settingsWith } from '../../../../shared/project-ai-pick'
import type { TFunc } from '../../locale'
import {
  aiSelectionChoices,
  aiSelectionLabel,
  aiSelectionValue,
  type AiSelectionChoice,
} from '../../settings-ai'

/**
 * The AIs a project can have of its own: what the app's AI settings list, under the same names,
 * without "automatic". A pick keeps the model and the server it stands on now.
 */

/** The app's AI settings and the connections, as last read */
export interface AiState {
  settings: AiSettings
  statuses: AiSubscriptionStatuses
}

export interface AiChoice {
  value: string
  label: string
  ai: WorkAi
  /** the pick itself, although it cannot run right now */
  isUnavailable: boolean
  /** its model calls no tools, so it makes no document */
  hasNoTools: boolean
}

export const choiceValue = ({ provider, model, endpointId, server }: WorkAi): string =>
  JSON.stringify([provider, model ?? '', endpointId ?? '', server ?? ''])

const modelOf = (settings: AiSettings, provider: AiProviderId): string =>
  settings.providers[provider]?.model ?? ''

/** Paid for by use, as far as the app can tell: a Gemini key carries no mark of a free one */
function costsByUse(settings: AiSettings, provider: AiProviderId): boolean {
  if (provider === FREE_PARTNER_ID) return false
  if (provider === 'custom') return activeCustomEndpoint(settings)?.kind !== 'local'
  const model = modelOf(settings, provider)
  if (provider === 'gemini') return model !== GEMINI_FREE_MODEL
  return !(provider === 'openrouter' && isOpenRouterFreeModel(model))
}

/** A project's own pick stands on one model, so a key provider names it as a subscription does */
function labelOf(
  choice: AiSelectionChoice,
  settings: AiSettings,
  provider: AiProviderId,
  lang: Lang,
  t: TFunc,
): string {
  const label = aiSelectionLabel(choice, t, lang)
  if (choice.kind !== 'key' || choice.unavailable) return label
  return [
    label,
    modelOf(settings, provider),
    costsByUse(settings, provider) ? aiSubscriptionText(lang, 'pickerPaid') : '',
  ]
    .filter(Boolean)
    .join(' · ')
}

function choiceOf(
  state: AiState,
  ai: WorkAi,
  choice: AiSelectionChoice,
  lang: Lang,
  t: TFunc,
): AiChoice {
  const settings = settingsWith(state.settings, ai)
  return {
    value: choiceValue(ai),
    label: labelOf(choice, settings, choice.provider as AiProviderId, lang, t),
    ai,
    isUnavailable: choice.unavailable,
    hasNoTools: localModelCapabilities(settings).tools === false,
  }
}

/** What is connected now, then the pick itself when that is another one */
export function aiChoices(state: AiState, picked: WorkAi | null, lang: Lang, t: TFunc): AiChoice[] {
  const { settings, statuses } = state
  const listed = aiSelectionChoices(settings, statuses).flatMap((choice) => {
    if (choice.kind === 'auto' || choice.unavailable) return []
    const ai = exactAi(settings, choice.provider, choice.endpoint)
    return [choiceOf(state, ai, choice, lang, t)]
  })
  if (!picked || listed.some(({ value }) => value === choiceValue(picked))) return listed
  const withPick = settingsWith(settings, picked)
  const value = aiSelectionValue(withPick)
  const own = aiSelectionChoices(withPick, statuses).find((choice) => choice.value === value)
  return own ? [...listed, choiceOf(state, picked, own, lang, t)] : listed
}

/** What requests go to with one AI of the project; null: the app's own choice */
export interface AiInUse {
  /** null: nobody can say, for nothing is connected */
  provider: AiProviderId | null
  name: string
  isUsable: boolean
  /** the state of the connection is not known yet */
  isChecking: boolean
  hasNoTools: boolean
  /** the plan is always shown and one document written at a time */
  alwaysAsks: boolean
  costsByUse: boolean
  /** whose service gets what is sent; null: nobody's, it stays on this PC */
  company: string | null
}

const COMPANIES: Partial<Record<AiProviderId, string>> = {
  'claude-code': 'anthropic',
  codex: 'openai',
  chatgpt: 'openai',
  antigravity: 'google',
  gemini: 'google',
  [FREE_PARTNER_ID]: 'upstage',
}

export function aiInUse({ settings, statuses }: AiState, picked: WorkAi | null): AiInUse {
  const withPick = settingsWith(settings, picked)
  const choice = selectAiProvider(withPick, statuses)
  const selected = providerSelectionOf(withPick)
  const provider = choice.connected
    ? choice.provider
    : (choice.provider ?? (selected === 'auto' ? null : selected))
  const server = provider === 'custom' ? activeCustomEndpoint(withPick) : undefined
  return {
    provider,
    name: server?.name || (provider ? aiProviderDisplayName(provider) : ''),
    isUsable: choice.connected,
    isChecking: !choice.connected && choice.reason === 'checking',
    hasNoTools: localModelCapabilities(withPick).tools === false,
    alwaysAsks: !!provider && isChatOnlyProvider(provider),
    costsByUse:
      choice.connected &&
      (choice.metered ||
        (!!provider && !isSubscriptionProvider(provider) && costsByUse(withPick, provider))),
    company:
      !provider || server?.kind === 'local'
        ? null
        : server
          ? `custom:${server.id}`
          : (COMPANIES[provider] ?? provider),
  }
}
