import type { ChatMessage, ToolActivity } from '@genoffice/project-store'
import { WORK_NOTE_TOOL, type WorkNote, type WorkStop } from '@genoffice/project-store/work-api'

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

/** A reason this app has words for */
function isStop(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false
  const { reason, kind, provider, resetsAt } = value as Record<string, unknown>
  const isRun = () =>
    isText(kind) &&
    (provider === undefined || isText(provider)) &&
    (resetsAt === undefined || Math.abs(Number(resetsAt)) <= LAST_MOMENT)
  const fits: Record<WorkStop['why'], () => boolean> = {
    person: () => true,
    'app-closed': () => true,
    'ai-off': () => true,
    folder: () => true,
    drive: () => true,
    limit: isRun,
    connection: isRun,
    failed: () => reason === 'no-document' || reason === 'build' || reason === 'model',
  }
  const { why } = value as { why?: unknown }
  return typeof why === 'string' && Object.hasOwn(fits, why) && fits[why as WorkStop['why']]()
}

/** The chat file lies in the person's folder: another app, or a newer one, may have written it */
function noteOf(raw: unknown): WorkNote | null {
  if (!raw || typeof raw !== 'object') return null
  const { note, id, name, path, count, stop } = raw as Record<string, unknown>
  const counted = Number.isSafeInteger(count) && (count as number) >= 0
  const fits: Record<WorkNote['note'], boolean> = {
    started: counted,
    made: isText(id) && isText(path),
    asking: isText(id) && isText(name) && counted,
    stopped: counted && isStop(stop),
    'all-made': counted,
    'answer-failed': true,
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
