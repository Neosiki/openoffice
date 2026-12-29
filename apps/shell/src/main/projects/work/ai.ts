import {
  activeCustomEndpoint,
  AI_PROVIDERS,
  FREE_PARTNER_ID,
  isChatOnlyProvider,
  isSubscriptionProvider,
  localModelCapabilities,
  selectAiProvider,
  subscriptionOffIn,
  type AiProviderId,
  type AiRunErrorKind,
  type AiSettings,
  type AiSubscriptionStatuses,
} from '@genoffice/ai-provider'
import type { WorkAi, WorkSettings, WorkStart } from '@genoffice/project-store/work-api'
import { aiSendGate } from '@genoffice/ui/ai-send-gate'
import { exactAi, settingsWith } from '../../../shared/project-ai-pick'
import { isFreeAi } from '../../drive/drive-consent'
import type { Connection } from './runs'

/**
 * Which AI the work goes to, and whether it may now. A pick names a provider, its model and its
 * server; one that cannot be used is reported and never replaced.
 */

/** What one more document takes until it is done: a program of its own, or a request (tunable) */
export const PROGRAM_MB = 200
export const REQUEST_MB = 50

/** The app's AI settings and the connections as they are now */
export interface AiNow {
  settings: AiSettings
  statuses: AiSubscriptionStatuses
  /** AI features are on */
  isOn: boolean
}

const providerOf = ({ provider }: WorkAi): AiProviderId | null =>
  AI_PROVIDERS.find(({ id }) => id === provider)?.id ?? null

/** Exactly what these settings run on now; null when that is nothing */
export function chosenNow({ settings, statuses }: AiNow): WorkAi | null {
  const choice = selectAiProvider(settings, statuses)
  if (!choice.connected) return null
  return exactAi(settings, choice.provider)
}

export const talkAiOf = ({ talkAi }: WorkSettings): WorkAi | null => talkAi
export const writeAiOf = ({ talkAi, writeAi }: WorkSettings): WorkAi | null => writeAi ?? talkAi

export type AiGate =
  { status: 'ok'; ai: WorkAi } | { status: Extract<WorkStart['status'], AiGateStatus> }
type AiGateStatus = 'checking' | 'not-connected' | 'notice-due' | 'no-tools' | 'ai-off'

/** The gate in front of every AI panel, then what only work needs; `ai` is what it would go to */
export function aiGate(now: AiNow, picked: WorkAi | null): AiGate {
  if (!now.isOn) return { status: 'ai-off' }
  const settings = settingsWith(now.settings, picked)
  const { kind } = aiSendGate(settings, now.statuses)
  if (kind === 'checking') return { status: 'checking' }
  const ai = kind === 'connect' ? null : chosenNow({ ...now, settings })
  if (!ai) return { status: 'not-connected' }
  if (kind === 'notice') return { status: 'notice-due' }
  if (localModelCapabilities(settings).tools === false) return { status: 'no-tools' }
  return { status: 'ok', ai }
}

/** Written only from a plan the person saw, one at a time (decisions 0192, 0267) */
export const alwaysAsks = (ai: WorkAi | null): boolean => {
  const provider = ai && providerOf(ai)
  return !!provider && isChatOnlyProvider(provider)
}

function isSingle(provider: AiProviderId, settings: AiSettings): boolean {
  if (isChatOnlyProvider(provider) || provider === FREE_PARTNER_ID) return true
  if (provider === 'custom') return activeCustomEndpoint(settings)?.kind === 'local'
  return isFreeAi(provider, settings.providers[provider]?.model)
}

/** What shares its limit with this one: the free models of a key have one of their own */
function keyOf(provider: AiProviderId, settings: AiSettings): string {
  if (provider === 'custom') return `custom:${settings.customEndpoint ?? ''}`
  const isFree = isFreeAi(provider, settings.providers[provider]?.model)
  return provider === 'openrouter' && isFree ? 'openrouter:free' : provider
}

/** The ChatGPT sign-in of the app itself starts none (decision 0081) */
const isProgram = (provider: AiProviderId): boolean =>
  isSubscriptionProvider(provider) && provider !== 'chatgpt'

/** null: it cannot be used. One that is only being checked still can */
export function connectionOf(now: AiNow, ai: WorkAi | null): Connection | null {
  const settings = settingsWith(now.settings, ai)
  const choice = selectAiProvider(settings, now.statuses)
  if (!choice.connected && aiSendGate(settings, now.statuses).kind !== 'checking') return null
  const provider = choice.provider
  // the app's own choice while nobody can say yet which one that is
  if (!provider) return { key: 'auto', single: false, estimateMB: PROGRAM_MB }
  return {
    key: keyOf(provider, settings),
    single: isSingle(provider, settings),
    estimateMB: isProgram(provider) ? PROGRAM_MB : REQUEST_MB,
  }
}

/**
 * Why the subscription of this AI may not go on, not even with what runs: it was turned off,
 * signed out or taken away. null: it may, or nobody can say now, and then a run that works is
 * not cut off. A key or an address that changed is met by the next turn
 */
export function lostTo(now: AiNow, ai: WorkAi | null): AiRunErrorKind | null {
  if (!isSubscriptionProvider(ai?.provider) || connectionOf(now, ai)) return null
  const choice = selectAiProvider(settingsWith(now.settings, ai), now.statuses)
  return choice.connected || choice.reason === 'error' ? null : choice.errorKind
}

/** The person turned the program of this AI off in the app (decision 0114) */
export function isTurnedOff({ settings }: AiNow, { provider }: WorkAi): boolean {
  return isSubscriptionProvider(provider) && subscriptionOffIn(settings, provider)
}
