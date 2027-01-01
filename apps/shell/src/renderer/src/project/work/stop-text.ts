import type { AiProviderId, AiRunErrorKind } from '@genoffice/ai-provider/browser'
import type { Lang } from '@genoffice/i18n'
import type { CannotChange, WorkStop } from '@genoffice/project-store/work-api'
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

type StopReason = Exclude<WorkStop['why'], 'failed' | 'cannot'>

const STOPS: Record<StopReason, WorkKey> = {
  person: 'stopPerson',
  'app-closed': 'stopClosed',
  'ai-off': 'stopAiOff',
  folder: 'stopFolder',
  gone: 'stopGone',
  drive: 'stopDrive',
  limit: 'stopLimit',
  connection: 'stopConnection',
}

const FAILURES: Record<Extract<WorkStop, { why: 'failed' }>['reason'], WorkKey> = {
  'no-document': 'stopNoDocument',
  build: 'stopBuild',
  model: 'stopModel',
}

const CANNOT: Record<CannotChange, WorkKey> = {
  reference: 'cannotReference',
  'not-made': 'cannotReference',
  tracked: 'cannotTracked',
  hides: 'cannotHides',
  password: 'cannotPassword',
  distribution: 'cannotDistribution',
  signed: 'cannotSigned',
  'read-only': 'cannotReadOnly',
  'cloud-only': 'cannotCloud',
  damaged: 'cannotDamaged',
  unsupported: 'cannotUnsupported',
  'too-large': 'cannotTooLarge',
  'linked-file': 'cannotLinked',
  'hidden-file': 'cannotUnseen',
  gone: 'stopGone',
  'no-copy': 'cannotWrite',
  'check-failed': 'cannotWrite',
  'write-failed': 'cannotWrite',
  locked: 'cannotNow',
  unsaved: 'cannotNow',
  recovery: 'cannotNow',
  detached: 'cannotNow',
  'ai-busy': 'cannotNow',
  'changed-since': 'cannotNow',
}

/** Why a document cannot be changed or copied, in the plan and where its work stopped */
export const cannotText = (tx: WorkText, why: CannotChange): string =>
  tx(CANNOT[why] ?? 'cannotNow')

/** Reasons that hold for the document itself, whether it was begun or not */
const OF_THE_DOCUMENT: ReadonlySet<WorkStop['why']> = new Set([
  ...(['failed', 'drive', 'folder', 'gone', 'cannot'] as const),
])

export function stopText(tx: WorkText, stop: WorkStop, started: boolean): string {
  if (!started && !OF_THE_DOCUMENT.has(stop.why)) return tx('notStarted')
  if (stop.why === 'cannot') return cannotText(tx, stop.cannot)
  return tx(stop.why === 'failed' ? FAILURES[stop.reason] : STOPS[stop.why])
}
