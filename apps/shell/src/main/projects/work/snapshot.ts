import type {
  PlannedDocument,
  WorkCounts,
  WorkDocument,
  WorkPlan,
  WorkSettings,
  WorkSnapshot,
  WorkState,
} from '@genoffice/project-store/work-api'
import { waitsFor, type Held, type Kept, type WaitsFor } from './line'
import type { StoredJob, StoredOrder, StoredPlan, WorkRecord } from './records'

export type WritingStep = Omit<Extract<WorkState, { kind: 'writing' }>, 'kind'>

/** What the record does not say about the documents */
export interface LiveWork {
  held: Held
  /** What keeps documents that exist */
  kept: Kept
  /** What each document that is written is at, by its id */
  steps: ReadonlyMap<string, WritingStep>
  /** One document at a time, by choice or because the connection allows no more */
  oneByOne: boolean
  dropped: number
  settings: WorkSettings
}

export const isOrderOver = ({ jobs }: StoredOrder) =>
  jobs.every(({ state }) => state.kind === 'done')

const isUnseen = ({ state }: StoredJob) => state.kind === 'done' && !state.seen

function stateOf(
  job: StoredJob,
  waits: ReadonlyMap<string, WaitsFor>,
  steps: LiveWork['steps'],
): WorkState {
  const { state } = job
  switch (state.kind) {
    case 'waiting': {
      const reason = waits.get(job.id)
      return { kind: 'waiting', ...(reason && { for: reason }) }
    }
    case 'writing':
      return { kind: 'writing', step: 'thinking', ...steps.get(job.id) }
    case 'asking':
      return { kind: 'asking', count: job.question?.inputs.length ?? 0 }
    case 'stopped': {
      const ready = job.ready && { ready: true as const }
      return { kind: 'stopped', stop: state.stop, started: job.begun, ...ready }
    }
    case 'done':
      return { ...state }
  }
}

/** Without what is not for a screen, and without the needed documents that are not there */
function planned(document: PlannedDocument, all: ReadonlySet<string>): PlannedDocument {
  const { id, name, format, from, after, how, base, summary } = document
  return {
    ...{ id, name, format, from: [...from], after: after.filter((needed) => all.has(needed)) },
    ...(base !== undefined && { how, base, summary }),
  }
}

function planOf(plan: StoredPlan): WorkPlan {
  const isOff = ({ id }: PlannedDocument) => plan.off.includes(id)
  const on = plan.documents.filter((document) => !isOff(document))
  const there = new Set(on.map(({ id }) => id))
  const cannot = plan.cannot?.map(({ document: _document, ...entry }) => entry)
  return {
    id: plan.id,
    ...(cannot?.length && { cannot }),
    documents: on.map((document) => planned(document, there)),
    left: plan.documents.filter(isOff).map((document) => planned(document, there)),
    values: plan.values.map(({ raw: _raw, ...value }) => value),
    answersAfter: plan.answer !== undefined,
    alwaysAsks: plan.alwaysAsks,
    oneAtATime: plan.oneAtATime,
  }
}

function progressOf(jobs: readonly StoredJob[]): WorkSnapshot['progress'] {
  if (jobs.length === 0) return null
  const progress = { total: jobs.length, done: 0, writing: 0, waiting: 0, asking: 0, stopped: 0 }
  for (const { state } of jobs) progress[state.kind] += 1
  return progress
}

export function snapshotOf(record: WorkRecord, live: LiveWork): WorkSnapshot {
  const waits = waitsFor(record.orders, live.held, live.oneByOne, live.kept)
  const document = (job: StoredJob, all: ReadonlySet<string>): WorkDocument => ({
    ...planned(job, all),
    state: stateOf(job, waits, live.steps),
  })
  const documentsOf = (order: StoredOrder, jobs: StoredJob[]) => {
    const there = new Set(order.jobs.map(({ id }) => id))
    return jobs.map((job) => document(job, there))
  }
  const open = record.orders.filter((order) => !isOrderOver(order))
  const over = record.orders.filter(isOrderOver)
  return {
    plan: record.plan && planOf(record.plan),
    documents: [
      ...open.flatMap((order) => documentsOf(order, order.jobs)),
      ...over.flatMap((order) => documentsOf(order, order.jobs.filter(isUnseen))),
    ],
    progress: progressOf(open.flatMap(({ jobs }) => jobs)),
    dropped: live.dropped,
    settings: live.settings,
  }
}

export function countsOf({ orders }: WorkRecord): WorkCounts {
  const jobs = orders.flatMap((order) => order.jobs)
  const count = (kind: StoredJob['state']['kind']) =>
    jobs.filter(({ state }) => state.kind === kind).length
  return {
    asking: count('asking'),
    stopped: count('stopped'),
    writing: count('writing'),
    made: jobs.filter((job) => isUnseen(job) && job.how !== 'edit').length,
  }
}
