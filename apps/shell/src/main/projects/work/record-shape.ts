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
const texts = listOf(isText)
const asked = {
  id: isText,
  name: isText,
  format: isFormat,
  from: texts,
  after: texts,
  what: isText,
}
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
  documents: listOf(shape(asked)),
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
        'drive',
        'limit',
        'connection',
        'failed',
      ),
    }),
  }),
  done: shape({ path: isText, seen: isFlag }),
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
})

const isOrder = shape({
  ...work,
  id: isText,
  at: isNumber,
  values: texts,
  jobs: listOf((job) => isJobShape(job) && hasItsQuestion(job)),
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
