import type { AiProviderId, AiRunErrorKind } from '@genoffice/ai-provider/browser'
import type { Lang } from '@genoffice/i18n'
import type { WorkStop } from '@genoffice/project-store/work-api'
import { aiRunErrorText } from '@genoffice/ui'
import type { ProjectTabKeys } from '../../i18n/project-tab/types'
import type { WorkText } from './work-text'

/** Why something stopped, in words */

type WorkKey = ProjectTabKeys['work']
type BlockedStop = Extract<WorkStop, { why: 'limit' | 'connection' }>

export const isBlocked = (stop: WorkStop): stop is BlockedStop =>
  stop.why === 'limit' || stop.why === 'connection'

/** Why the connection stopped, worded as in the AI panels */
export function blockedText(lang: Lang, tx: WorkText, stop: BlockedStop): string {
  const { kind, provider, resetsAt, freeCode } = stop
  const text = aiRunErrorText(lang, {
    kind: kind as AiRunErrorKind,
    provider: provider as AiProviderId | undefined,
    // a time that has passed says nothing about now
    resetsAt: resetsAt !== undefined && resetsAt > Date.now() ? resetsAt : undefined,
    freeCode,
  })
  return text ?? tx(stop.why === 'limit' ? 'limitReached' : 'connectionBlocked')
}

type StopReason = Exclude<WorkStop['why'], 'failed'>

const STOPS: Record<StopReason, WorkKey> = {
  person: 'stopPerson',
  'app-closed': 'stopClosed',
  'ai-off': 'stopAiOff',
  folder: 'stopFolder',
  drive: 'stopDrive',
  limit: 'stopLimit',
  connection: 'stopConnection',
}

const FAILURES: Record<Extract<WorkStop, { why: 'failed' }>['reason'], WorkKey> = {
  'no-document': 'stopNoDocument',
  build: 'stopBuild',
  model: 'stopModel',
}

/** Reasons that hold for the document itself, whether it was begun or not */
const OF_THE_DOCUMENT: ReadonlySet<WorkStop['why']> = new Set(['failed', 'drive', 'folder'])

export function stopText(tx: WorkText, stop: WorkStop, started: boolean): string {
  if (!started && !OF_THE_DOCUMENT.has(stop.why)) return tx('notStarted')
  return tx(stop.why === 'failed' ? FAILURES[stop.reason] : STOPS[stop.why])
}
