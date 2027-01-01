import { isValidProjectId, type ProjectId } from '@genoffice/project-store'
import { RECORD_VERSION, type WorkRecord } from './records'

/**
 * Whether what a file holds is a record this app wrote. One entry that is not what it should
 * be makes the whole file no record: half of an order would start documents without the ones
 * they need.
 */

type Raw = Record<string, unknown>
type Fits = (value: unknown) => boolean

const isObject = (value: unknown): value is Raw =>
  !!value && typeof value === 'object' && !Array.isArray(value)
const isText: Fits = (value) => typeof value === 'string'
const isNumber: Fits = (value) => typeof value === 'number' && Number.isFinite(value)
const isFlag: Fits = (value) => typeof value === 'boolean'
const isAnything: Fits = () => true
const isTrue: Fits = (value) => value === true
const oneOf =
  (...values: string[]): Fits =>
  (value) =>
    values.includes(value as string)
const maybe =
  (fits: Fits): Fits =>
  (value) =>
    value === undefined || fits(value)
const orNull =
  (fits: Fits): Fits =>
  (value) =>
    value === null || fits(value)
const listOf =
  (fits: Fits): Fits =>
  (value) =>
    Array.isArray(value) && value.every(fits)
const shape =
  (fields: Record<string, Fits>): Fits =>
  (value) =>
    isObject(value) && Object.entries(fields).every(([key, fits]) => fits(value[key]))

const isFormat = oneOf('hwpx', 'hwp', 'docx', 'xlsx', 'pptx', 'md')
const isWait = oneOf('unsaved', 'held', 'detached', 'ai-busy', 'recovery', 'same-document')
const texts = listOf(isText)
const asked = {
  id: isText,
  name: isText,
  format: isFormat,
  from: texts,
  after: texts,
  what: isText,
  how: maybe(oneOf('new', 'edit', 'copy')),
  base: maybe(isText),
  summary: maybe(isText),
  sourceChanges: maybe(
    listOf(
      shape({
        ...{ path: isText, difference: isText },
        now: maybe(shape({ hash: isText, version: shape({ mtimeMs: isNumber, size: isNumber }) })),
      }),
    ),
  ),
}
/** One to change or to copy is nothing without the document it is made from */
const hasItsBase: Fits = (value) =>
  isObject(value) && (value.how === undefined || value.how === 'new' || value.base !== undefined)
const isAsked: Fits = (value) => shape(asked)(value) && hasItsBase(value)
const work = { chatId: isText, said: isText, answer: maybe(isText), drive: maybe(isTrue) }

const isValue = shape({
  id: isText,
  name: isText,
  kind: oneOf('date', 'time', 'amount', 'text'),
  sharedId: maybe(isText),
  now: maybe(isText),
  to: maybe(isText),
  raw: maybe(isText),
  currency: maybe(isText),
  short: maybe(isText),
  keptFromAi: maybe(isTrue),
})

const isPlan = shape({
  ...work,
  id: isText,
  at: isNumber,
  documents: listOf(isAsked),
  cannot: maybe(
    listOf(
      shape({
        ...{ id: isText, path: isText, how: oneOf('edit', 'copy'), why: isText },
        document: maybe(isAsked),
      }),
    ),
  ),
  values: listOf(isValue),
  off: texts,
  alwaysAsks: isFlag,
  oneAtATime: isFlag,
})

const STATES: Record<string, Fits> = {
  waiting: shape({ first: maybe(isNumber) }),
  writing: isAnything,
  asking: isAnything,
  stopped: shape({
    at: isNumber,
    stop: shape({
      why: oneOf(
        'person',
        'app-closed',
        'ai-off',
        'folder',
        'gone',
        'cannot',
        'drive',
        'limit',
        'connection',
        'failed',
      ),
      cannot: maybe(isText),
    }),
  }),
  done: shape({
    ...{ path: isText, seen: isFlag },
    changed: maybe(shape({ made: isNumber, left: isNumber })),
  }),
}
const isState: Fits = (value) =>
  isObject(value) &&
  typeof value.kind === 'string' &&
  Object.hasOwn(STATES, value.kind) &&
  STATES[value.kind]!(value)

const isQuestion = shape({ inputs: listOf(isObject) })

const hasItsQuestion: Fits = (job) =>
  isObject(job) && ((job.state as Raw).kind !== 'asking' || job.question !== undefined)

const isJobShape = shape({
  ...asked,
  place: isNumber,
  ai: orNull(
    shape({
      ...{ provider: isText, model: maybe(isText) },
      ...{ endpointId: maybe(isText), server: maybe(isText) },
    }),
  ),
  state: isState,
  begun: isFlag,
  answered: listOf(shape({ view: isQuestion, answer: isObject })),
  question: maybe(isQuestion),
  read: texts,
  drive: maybe(isTrue),
  madeAt: maybe(isNumber),
  landing: maybe(shape({ name: isText, format: isFormat, hash: isText, said: isText })),
  ready: maybe(shape({ said: isText })),
  takenUp: maybe(isTrue),
  waited: maybe(listOf(isWait)),
})

const isJob: Fits = (job) => isJobShape(job) && hasItsBase(job) && hasItsQuestion(job)

const isOrder = shape({
  ...work,
  id: isText,
  at: isNumber,
  values: texts,
  jobs: listOf(isJob),
  closed: maybe(isTrue),
})

/** What it holds is not for this app to judge */
export const isOfNewerApp: Fits = (raw) =>
  isObject(raw) && isNumber(raw.version) && (raw.version as number) > RECORD_VERSION

export function readRecord(raw: unknown, projectId: ProjectId): WorkRecord | null {
  if (!isValidProjectId(projectId) || !isObject(raw)) return null
  if (raw.version !== RECORD_VERSION || raw.projectId !== projectId) return null
  if (!orNull(isPlan)(raw.plan) || !listOf(isOrder)(raw.orders)) return null
  return { plan: raw.plan, orders: raw.orders } as WorkRecord
}
