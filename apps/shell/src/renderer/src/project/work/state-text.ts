import type {
  WaitsForDocument,
  WorkDocument,
  WorkState,
  WorkStop,
} from '@genoffice/project-store/work-api'
import type { ProjectTabKeys } from '../../i18n/project-tab/types'
import { nameOf } from '../document-path'
import { stopText } from './stop-text'
import { fromText, titleOf, type EditText, type WorkText } from './work-text'

/** What the line of a document says while the AI works on it */

type EditKey = ProjectTabKeys['workEdit']
type Waiting = Extract<WorkState, { kind: 'waiting' }>
type Step = Extract<WorkState, { kind: 'writing' }>['step']

const STEPS = {
  thinking: 'stepThinking',
  reading: 'stepReadingAny',
  writing: 'stepWriting',
  building: 'stepBuilding',
} as const satisfies Record<Step, ProjectTabKeys['work']>

/** Before its changes are made, and once they only have to go in */
const FOR_DOCUMENT: Record<WaitsForDocument, { start: EditKey; put: EditKey }> = {
  unsaved: { start: 'startUnsaved', put: 'putUnsaved' },
  held: { start: 'startHeld', put: 'putHeld' },
  detached: { start: 'startDetached', put: 'putDetached' },
  'ai-busy': { start: 'startAiBusy', put: 'putAiBusy' },
  recovery: { start: 'startRecovery', put: 'putRecovery' },
  'same-document': { start: 'startSameDocument', put: 'putSameDocument' },
}

/** The person ends these waits in the document itself */
const ENDS_THERE: ReadonlySet<string> = new Set<WaitsForDocument>([
  ...(['unsaved', 'detached', 'recovery', 'ai-busy'] as const),
])

/** What keeps a waiting document that exists; null: it waits for its turn, or does not wait */
export function heldFor({ state }: WorkDocument): { how: WaitsForDocument; ready: boolean } | null {
  const reason = state.kind === 'waiting' ? state.for : undefined
  return reason && 'ready' in reason ? reason : null
}

/** Opening the document is the way on */
export const waitsInDocument = (work: WorkDocument): boolean =>
  ENDS_THERE.has(heldFor(work)?.how ?? '')

/** Its changes are made: from here on nothing of it needs an AI */
export const isReady = (work: WorkDocument): boolean =>
  work.state.kind === 'stopped' ? work.state.ready === true : heldFor(work)?.ready === true

/** It changes a text that is there, in the document or in a copy of it */
export const isChanging = ({ how }: Pick<WorkDocument, 'how'>): boolean =>
  how === 'edit' || how === 'copy'

function waitText(tx: WorkText, reason: Exclude<Waiting['for'], { ready: boolean }>): string {
  if (!reason) return tx('waitsSoon')
  if (!('name' in reason)) return tx(reason.how === 'memory' ? 'waitsMemory' : 'waitsConnection')
  return tx(reason.how === 'turn' ? 'waitsTurn' : 'waitsAfter', { name: titleOf(reason.name) })
}

function changingStopped(tx: WorkText, edit: EditText, stop: WorkStop): string | null {
  if (stop.why === 'person') return edit('stopPerson')
  if (stop.why === 'app-closed') return edit('stopClosed')
  if (stop.why !== 'failed') return null
  if (stop.reason === 'no-document') return edit('stopNoDocument')
  return stop.reason === 'build' ? tx('cannotWrite') : null
}

/** The second line of a document whose file has nothing to say yet */
export function stateText(
  tx: WorkText,
  edit: EditText,
  work: WorkDocument,
  aiOn: boolean,
): string | null {
  const { base, from, how, state } = work
  if (state.kind === 'done') {
    return how === 'copy' && base
      ? edit('madeCopied', { name: titleOf(base) })
      : fromText(tx, 'made', from)
  }
  const held = heldFor(work)
  if (!aiOn && !isReady(work)) return tx('aiIsOff')
  if (held) return edit(FOR_DOCUMENT[held.how][held.ready ? 'put' : 'start'])
  if (state.kind === 'waiting') {
    return waitText(tx, state.for as Exclude<Waiting['for'], { ready: boolean }>)
  }
  if (state.kind === 'asking') return tx('asks')
  if (state.kind === 'stopped') {
    const own = isChanging(work) && state.started ? changingStopped(tx, edit, state.stop) : null
    return own ?? stopText(tx, state.stop, state.started)
  }
  if (state.step === 'reading') {
    return state.file ? tx('stepReading', { file: nameOf(state.file) }) : tx('stepReadingAny')
  }
  // a copy ends as a new file
  if (!isChanging(work) || (how === 'copy' && state.step === 'building'))
    return tx(STEPS[state.step])
  return edit(STEPS[state.step] as 'stepThinking' | 'stepWriting' | 'stepBuilding')
}
