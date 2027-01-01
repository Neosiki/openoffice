import type { ChatMessage, ToolActivity } from '@genoffice/project-store'
import {
  WORK_NOTE_TOOL,
  type CannotChange,
  type WaitsForDocument,
  type WorkNote,
  type WorkStop,
} from '@genoffice/project-store/work-api'

/**
 * Lines the app wrote into a project's chat (`WorkNote`): how far the documents are that the
 * person handed over. They are for the person; no model gets one, readable or not.
 */

const isNote = (tool: Pick<ToolActivity, 'name'>): boolean => tool.name === WORK_NOTE_TOOL

/** The app wrote this message, not a person and not an AI */
export function isAppLine(message: Pick<ChatMessage, 'tools'>): boolean {
  return message.tools?.some(isNote) ?? false
}

const isText = (value: unknown): boolean => typeof value === 'string' && value !== ''

/** The furthest moment a date can hold, in milliseconds */
const LAST_MOMENT = 8.64e15

const CANNOT: Record<CannotChange, true> = {
  reference: true,
  tracked: true,
  hides: true,
  password: true,
  distribution: true,
  signed: true,
  'read-only': true,
  locked: true,
  'cloud-only': true,
  damaged: true,
  unsupported: true,
  'too-large': true,
  'linked-file': true,
  unsaved: true,
  recovery: true,
  detached: true,
  'ai-busy': true,
  'changed-since': true,
  'no-copy': true,
  'check-failed': true,
  'write-failed': true,
  'not-made': true,
  'hidden-file': true,
  gone: true,
}

/** A reason this app has words for */
function isStop(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false
  const { cannot, reason, kind, provider, resetsAt } = value as Record<string, unknown>
  const isRun = () =>
    isText(kind) &&
    (provider === undefined || isText(provider)) &&
    (resetsAt === undefined || Math.abs(Number(resetsAt)) <= LAST_MOMENT)
  const fits: Record<WorkStop['why'], () => boolean> = {
    person: () => true,
    'app-closed': () => true,
    'ai-off': () => true,
    folder: () => true,
    gone: () => true,
    cannot: () => typeof cannot === 'string' && Object.hasOwn(CANNOT, cannot),
    drive: () => true,
    limit: isRun,
    connection: isRun,
    failed: () => reason === 'no-document' || reason === 'build' || reason === 'model',
  }
  const { why } = value as { why?: unknown }
  return typeof why === 'string' && Object.hasOwn(fits, why) && fits[why as WorkStop['why']]()
}

const WAITS: ReadonlySet<unknown> = new Set<WaitsForDocument>([
  'unsaved',
  'held',
  'detached',
  'ai-busy',
  'recovery',
  'same-document',
])

/** The chat file lies in the person's folder: another app, or a newer one, may have written it */
function noteOf(raw: unknown): WorkNote | null {
  if (!raw || typeof raw !== 'object') return null
  const { note, id, name, path, count, stop, made, left, changed, ...rest } = raw as Record<
    string,
    unknown
  >
  const isCount = (value: unknown) => Number.isSafeInteger(value) && (value as number) >= 0
  const counted = isCount(count)
  const isTotal = counted && (changed === undefined || isCount(changed))
  const fits: Record<WorkNote['note'], boolean> = {
    started: isTotal,
    made: isText(id) && isText(path),
    asking: isText(id) && isText(name) && counted,
    stopped: counted && isStop(stop),
    'all-made': isTotal,
    'answer-failed': true,
    changed: isText(id) && isText(path) && isCount(made) && isCount(left),
    waits: isText(id) && isText(name) && WAITS.has(rest.for),
  }
  return typeof note === 'string' && Object.hasOwn(fits, note) && fits[note as WorkNote['note']]
    ? (raw as WorkNote)
    : null
}

/** What the app's line says; null for any other message and for a line this app cannot read */
export function workNoteOf(tools: readonly ToolActivity[] | undefined): WorkNote | null {
  const record = tools?.find(isNote)
  if (!record?.output) return null
  try {
    return noteOf(JSON.parse(record.output))
  } catch {
    return null
  }
}
