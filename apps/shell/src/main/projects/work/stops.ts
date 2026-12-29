import type { IpcStreamErrorCause } from '@genoffice/agent-core'
import type { WorkStop } from '@genoffice/project-store/work-api'

/** The allowance of the connection is used up: it comes back by itself or with a payment */
const LIMITS: ReadonlySet<string> = new Set([
  'rate-limit',
  'free-limit',
  'credits',
  'headless-limit',
])
const FREE_AI_LIMITS: ReadonlySet<string> = new Set([
  'daily_limit',
  'address_daily_limit',
  'budget_exhausted',
  'install_limit',
])
/** The free AI turned this request down; another document may well go through */
const FREE_AI_REFUSED_REQUEST: ReadonlySet<string> = new Set([
  'request_too_large',
  'upstream_rejected',
  'app_error',
  'off_topic',
])

/** The status of the answer, which the key providers' protocols put in front of its text */
const REFUSED_STATUS = /^(?:\w+ )?HTTP (?:401|403):/
/** Google answers a wrong key with 400 and names the reason in the body */
const REFUSED_KEY_REASON = /^(?:\w+ )?HTTP 400:[^]*"API_KEY_INVALID"/
/** OpenRouter's moderation refuses one text with 403, and only then names it */
const REFUSED_TEXT = /"flagged_input"/

const isKeyRefused = (message: string): boolean =>
  REFUSED_KEY_REASON.test(message) || (REFUSED_STATUS.test(message) && !REFUSED_TEXT.test(message))

const DETAIL_CHARS = 300

export function failedStop(
  reason: Extract<WorkStop, { why: 'failed' }>['reason'],
  detail?: string,
): WorkStop {
  const text = detail?.replace(/\s+/g, ' ').trim().slice(0, DETAIL_CHARS)
  return { why: 'failed', reason, ...(text ? { detail: text } : {}) }
}

export interface FailedTurn {
  message: string
  /** absent: the failure has no machine-readable cause */
  cause?: IpcStreamErrorCause | undefined
  /** the shell's check that refused the turn (ai-run-guard) */
  refusedBy?: string | undefined
  /** the provider the turn was sent to, for an error that names none */
  provider?: string | undefined
}

/**
 * What a failed model turn means for the work: the connection (every document written with
 * it stops), its limit, a refusal of the app, or this document only.
 */
export function stopOfTurn({ message, cause, refusedBy, provider }: FailedTurn): WorkStop {
  if (refusedBy === 'drive' || refusedBy === 'ai-off') return { why: refusedBy }
  // every document written with this key would be refused, one by one
  if (!cause && isKeyRefused(message)) {
    return { why: 'connection', kind: 'not-connected', ...(provider ? { provider } : {}) }
  }
  if (!cause || cause.kind === 'context-limit') return failedStop('model', message)
  const { kind, resetsAt, freeCode } = cause
  if (kind === 'free-ai' && FREE_AI_REFUSED_REQUEST.has(freeCode ?? ''))
    return failedStop('model', message)
  const named = cause.provider ?? provider
  return {
    why:
      LIMITS.has(kind) || (kind === 'free-ai' && FREE_AI_LIMITS.has(freeCode ?? ''))
        ? 'limit'
        : 'connection',
    kind,
    ...(named ? { provider: named } : {}),
    ...(resetsAt !== undefined ? { resetsAt } : {}),
    ...(freeCode ? { freeCode } : {}),
  }
}
