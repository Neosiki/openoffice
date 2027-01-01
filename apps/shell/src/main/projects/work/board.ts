import type { ProjectId } from '@genoffice/project-store'
import type { WorkAi, WorkCounts, WorkSnapshot } from '@genoffice/project-store/work-api'
import type { WorkEvent } from './events'
import { pathKeys, rebased } from '../bundle/documents'
import { advance, type JobEvent } from './job-state'
import { samePath } from './line'
import { movedJobs, movedPlan } from './moves'
import type {
  AskedDocument,
  AskedWork,
  StoredJob,
  StoredOrder,
  StoredPlan,
  StoredValue,
  WorkRecord,
  WorkRecords,
} from './records'
import { countsOf, isOrderOver, snapshotOf, type LiveWork } from './snapshot'
import type { DocumentJob } from './types'

/**
 * The work of every project as it is now. Changes happen at once in memory; `keep` puts them
 * on disk and tells about them only after that. Which document starts when is the queue's.
 */

const DAY_MS = 24 * 60 * 60_000
/** Stopped for longer than this, a document is taken off when the app starts */
export const STOPPED_KEPT_MS = 60 * DAY_MS

export interface BoardDeps {
  records: WorkRecords
  platform?: NodeJS.Platform
  now(): number
  /** An id no other plan, order or document has */
  newId(): string
  /** What a screen shows of the project may be another than before */
  changed(projectId: ProjectId): void
  happened(event: WorkEvent): void
  log(message: string, error?: unknown): void
}

export interface WorkEntry {
  projectId: ProjectId
  order: StoredOrder
  job: StoredJob
  /** Taken off by [Give up], may come back */
  dropped: boolean
}

export interface BeginOptions {
  /** Values of this work the AI may know, one line each */
  values: string[]
  ai: WorkAi | null
  /** The plan it was */
  planId?: string
  /** Of the documents, by id: those that became ones the person makes with this start */
  takenUp?: ReadonlySet<string>
}

interface Dropped {
  /** As it was before, for when nothing of it is left */
  order: StoredOrder
  jobs: StoredJob[]
}

interface Project {
  record: WorkRecord
  dropped: Dropped[]
}

const newProject = (record: WorkRecord = { plan: null, orders: [] }): Project => ({
  record,
  dropped: [],
})

const isMade = ({ state }: StoredJob) => state.kind === 'done'
/** The one its time says, not its place in the plan: it may have been written with another AI */
const madeLast = ({ jobs }: StoredOrder): StoredJob | undefined =>
  jobs
    .filter(isMade)
    .sort((a, b) => (a.madeAt ?? 0) - (b.madeAt ?? 0))
    .at(-1)
const isNeeded = (order: StoredOrder) =>
  order.jobs.some(({ state }) => state.kind !== 'done' || !state.seen)

/** Nothing is being written when the app starts, and nothing starts by itself */
function afterStart({ plan, orders }: WorkRecord, now: number): WorkRecord {
  const isKept = ({ state }: StoredJob) =>
    state.kind !== 'stopped' || now - state.at <= STOPPED_KEPT_MS
  const settled = (job: StoredJob) =>
    job.state.kind === 'asking'
      ? job
      : (advance(job, { type: 'stop', stop: { why: 'app-closed' }, at: now }) ?? job)
  return {
    plan,
    orders: orders
      .map((order) => ({ ...order, jobs: order.jobs.filter(isKept).map(settled) }))
      .filter(isNeeded),
  }
}

/** What the work on a document keeps of the plan. One that is written anew forgets its base */
function asked(document: AskedDocument): AskedDocument {
  const { id, name, format, what, from, after, how, base, summary, sourceChanges } = document
  return {
    ...{ id, name, format, what, from, after },
    ...((how === 'edit' || how === 'copy') && { how, base, summary }),
    ...(sourceChanges && { sourceChanges }),
  }
}

export class WorkBoard {
  private readonly projects = new Map<ProjectId, Project>()

  constructor(private readonly deps: BoardDeps) {}

  /** Once, before anything else is asked of it */
  async load(): Promise<void> {
    const { records, now } = this.deps
    for (const projectId of await records.ids()) {
      const stored = await records.load(projectId)
      if (!stored) continue
      this.projects.set(projectId, newProject(afterStart(stored, now())))
      await this.keep(projectId)
    }
  }

  /** Puts the project's work on disk, then tells; false when it could not be written */
  async keep(projectId: ProjectId, ...events: WorkEvent[]): Promise<boolean> {
    const isKept = await this.save(projectId)
    this.tell(projectId)
    for (const event of events) this.guarded(() => this.deps.happened(event))
    return isKept
  }

  async save(projectId: ProjectId): Promise<boolean> {
    try {
      await this.deps.records.save(projectId, () => {
        const record = this.projects.get(projectId)?.record
        return record && (record.plan || record.orders.length > 0) ? record : null
      })
      return true
    } catch (error) {
      this.deps.log('[work] the work of a project could not be written', error)
      return false
    }
  }

  /** What changed until now is on disk */
  written(): Promise<void> {
    return this.deps.records.idle()
  }

  tell(projectId: ProjectId): void {
    this.guarded(() => this.deps.changed(projectId))
  }

  private guarded(tell: () => void): void {
    try {
      tell()
    } catch (error) {
      this.deps.log('[work] a listener failed', error)
    }
  }

  /** What this PC keeps of the project cannot be written now: it takes no work */
  isLocked(projectId: ProjectId): boolean {
    return this.deps.records.isUnread(projectId)
  }

  // ---- looking ----

  ids(): ProjectId[] {
    return [...this.projects.keys()]
  }

  record(projectId: ProjectId): WorkRecord {
    return this.projects.get(projectId)?.record ?? newProject().record
  }

  /** Every document of every project, those that were given up included */
  entries(): WorkEntry[] {
    return [...this.projects].flatMap(([projectId, { record, dropped }]) => [
      ...record.orders.flatMap((order) =>
        order.jobs.map((job) => ({ projectId, order, job, dropped: false })),
      ),
      ...dropped.flatMap(({ order, jobs }) =>
        jobs.map((job) => ({ projectId, order, job, dropped: true })),
      ),
    ])
  }

  /** A document that was not taken off */
  find(projectId: ProjectId, id: string): WorkEntry | null {
    for (const order of this.record(projectId).orders) {
      const job = order.jobs.find((one) => one.id === id)
      if (job) return { projectId, order, job, dropped: false }
    }
    return null
  }

  snapshot(projectId: ProjectId, live: Omit<LiveWork, 'dropped'>): WorkSnapshot {
    const dropped = this.projects.get(projectId)?.dropped ?? []
    return snapshotOf(this.record(projectId), {
      ...live,
      dropped: dropped.reduce((sum, { jobs }) => sum + jobs.length, 0),
    })
  }

  counts(): Record<ProjectId, WorkCounts> {
    return Object.fromEntries([...this.projects].map(([id, { record }]) => [id, countsOf(record)]))
  }

  /** The conversation that asked for the latest work that is not over or not looked at */
  latestChat(projectId: ProjectId): string | null {
    return this.record(projectId).orders.at(-1)?.chatId ?? null
  }

  holdsDrive({ order, job }: WorkEntry): boolean {
    return !!(order.drive || job.drive)
  }

  /** A run of the document read Drive content; false when that could not be written down */
  markDrive(projectId: ProjectId, id: string): Promise<boolean> {
    this.edit(projectId, id, (job) => ({ ...job, drive: true }))
    return this.save(projectId)
  }

  // ---- the plan ----

  /** Takes the place of the plan that was there */
  async propose(
    projectId: ProjectId,
    plan: AskedWork & Pick<StoredPlan, 'values' | 'alwaysAsks' | 'oneAtATime' | 'cannot'>,
  ): Promise<string> {
    const id = this.deps.newId()
    const project = this.projectOf(projectId)
    project.record = {
      ...project.record,
      plan: { ...plan, id, at: this.deps.now(), off: [] },
    }
    project.dropped = []
    await this.keep(projectId)
    return id
  }

  /** false when the plan or the document is not there any more */
  takeOff(projectId: ProjectId, planId: string, documentId: string): Promise<boolean> {
    return this.editPlan(projectId, planId, (plan) =>
      plan.documents.some(({ id }) => id === documentId) && !plan.off.includes(documentId)
        ? { ...plan, off: [...plan.off, documentId] }
        : null,
    )
  }

  putBack(projectId: ProjectId, planId: string): Promise<boolean> {
    return this.editPlan(projectId, planId, (plan) => ({ ...plan, off: [] }))
  }

  /** `value` takes the place of the one with its id */
  setValue(projectId: ProjectId, planId: string, value: StoredValue): Promise<boolean> {
    return this.editPlan(projectId, planId, (plan) =>
      plan.values.some(({ id }) => id === value.id)
        ? { ...plan, values: plan.values.map((old) => (old.id === value.id ? value : old)) }
        : null,
    )
  }

  /** The project or the connection is another one than when the plan was made */
  renewPlan(
    projectId: ProjectId,
    planId: string,
    change: Partial<Pick<StoredPlan, 'values' | 'alwaysAsks' | 'oneAtATime'>>,
  ): Promise<boolean> {
    return this.editPlan(projectId, planId, (plan) => {
      const next = { ...plan, ...change }
      return JSON.stringify(next) === JSON.stringify(plan) ? null : next
    })
  }

  async discardPlan(projectId: ProjectId): Promise<void> {
    const { plan } = this.record(projectId)
    if (plan) await this.editPlan(projectId, plan.id, () => 'gone')
  }

  /** false when the plan is not there any more, or `edit` changes nothing */
  async editPlan(
    projectId: ProjectId,
    planId: string,
    edit: (plan: StoredPlan) => StoredPlan | 'gone' | null,
  ): Promise<boolean> {
    const project = this.projectOf(projectId)
    const { plan } = project.record
    const next = plan?.id === planId ? edit(plan) : null
    if (!next) return false
    project.record = { ...project.record, plan: next === 'gone' ? null : next }
    await this.keep(projectId)
    return true
  }

  // ---- the documents; the caller keeps what it changed ----

  /** Adds the work behind what is there; with `planId` the plan it was is over */
  begin(
    projectId: ProjectId,
    work: AskedWork,
    { values, ai, planId, takenUp }: BeginOptions,
  ): StoredOrder {
    const { documents, chatId, said, answer, drive } = work
    const order: StoredOrder = {
      id: this.deps.newId(),
      at: this.deps.now(),
      chatId,
      said,
      ...(answer !== undefined && { answer }),
      ...(drive && { drive }),
      values,
      jobs: documents.map((document, place) => ({
        ...{ ...asked(document), place, ai },
        state: { kind: 'waiting' },
        begun: false,
        answered: [],
        read: [],
        ...(takenUp?.has(document.id) && { takenUp: true as const }),
      })),
    }
    const project = this.projectOf(projectId)
    const { plan, orders } = project.record
    project.record = { plan: plan?.id === planId ? null : plan, orders: [...orders, order] }
    project.dropped = []
    return order
  }

  /** The document after `event`; null when that cannot happen to it now */
  advance(
    { projectId, job: { id } }: Pick<WorkEntry, 'projectId' | 'job'>,
    event: JobEvent,
  ): StoredJob | null {
    let next: StoredJob | null = null
    this.edit(projectId, id, (job) => (next = advance(job, event)) ?? job)
    return next
  }

  edit(projectId: ProjectId, id: string, change: (job: StoredJob) => StoredJob): void {
    const project = this.projects.get(projectId)
    if (!project) return
    const inside = <T extends { jobs: StoredJob[] }>(owner: T): T =>
      owner.jobs.some((job) => job.id === id)
        ? { ...owner, jobs: owner.jobs.map((job) => (job.id === id ? change(job) : job)) }
        : owner
    project.record = { ...project.record, orders: project.record.orders.map(inside) }
    project.dropped = project.dropped.map(inside)
  }

  /**
   * Tells that the last document of an order is over, when it is; what is left of an order
   * nobody needs any more goes. `mayAnswer`: a person is behind this end of it.
   */
  finish(projectId: ProjectId, orderId: string, mayAnswer: boolean): WorkEvent[] {
    const project = this.projectOf(projectId)
    const order = project.record.orders.find(({ id }) => id === orderId)
    if (!order || order.jobs.length === 0 || !isOrderOver(order)) return this.prune(project)
    const { chatId, said, answer, closed } = order
    const existed = order.jobs.filter(({ how }) => how === 'edit')
    const changed = existed.filter(({ state }) => state.kind === 'done' && state.changed?.made)
    const close = (one: StoredOrder): StoredOrder =>
      one.id === orderId ? { ...one, closed: true } : one
    project.record = { ...project.record, orders: project.record.orders.map(close) }
    project.dropped = project.dropped.map((one) => ({ ...one, order: close(one.order) }))
    this.prune(project)
    return [
      {
        kind: 'finished',
        ...{ projectId, chatId, said },
        made: order.jobs.flatMap(({ state }) => (state.kind === 'done' ? [state.path] : [])),
        ...(existed.length > 0 && { changed: changed.length }),
        drive: !!order.drive || order.jobs.some(({ drive }) => drive),
        ai: madeLast(order)?.ai ?? null,
        ...(answer !== undefined && !closed && mayAnswer && { answer }),
      },
    ]
  }

  private prune(project: Project): [] {
    project.record = { ...project.record, orders: project.record.orders.filter(isNeeded) }
    return []
  }

  /**
   * Takes one document off for good, or without an id every one that waits or stopped, which
   * `putIn` brings back. The ids of what was taken off.
   */
  takeOut(projectId: ProjectId, id?: string): { ids: string[]; orderIds: string[] } {
    const project = this.projectOf(projectId)
    const isOut = ({ id: own, state }: StoredJob) =>
      id === undefined
        ? state.kind === 'waiting' || state.kind === 'stopped'
        : own === id && state.kind !== 'writing' && state.kind !== 'done'
    const hit = project.record.orders
      .map((order) => ({ order, jobs: order.jobs.filter(isOut) }))
      .filter(({ jobs }) => jobs.length > 0)
    if (hit.length === 0) return { ids: [], orderIds: [] }
    if (id === undefined) project.dropped = hit
    project.record = {
      ...project.record,
      orders: project.record.orders.map((order) => ({
        ...order,
        jobs: order.jobs.filter((job) => !isOut(job)),
      })),
    }
    return {
      ids: hit.flatMap(({ jobs }) => jobs.map((job) => job.id)),
      orderIds: hit.map(({ order }) => order.id),
    }
  }

  /** Brings back what [Give up] took off; false when there is nothing */
  putIn(projectId: ProjectId): boolean {
    const project = this.projects.get(projectId)
    if (!project?.dropped.length) return false
    const orders = new Map(project.record.orders.map((order) => [order.id, order]))
    for (const { order, jobs } of project.dropped) {
      const left = orders.get(order.id) ?? { ...order, jobs: order.jobs.filter(isMade) }
      const all = [...left.jobs, ...jobs].sort((a, b) => a.place - b.place)
      orders.set(order.id, { ...left, jobs: all })
    }
    project.record = {
      ...project.record,
      orders: [...orders.values()].sort((a, b) => a.at - b.at),
    }
    project.dropped = []
    return true
  }

  /** [Undo] is over: the person left the tab */
  forgetDropped(projectId: ProjectId): void {
    const project = this.projects.get(projectId)
    if (!project?.dropped.length) return
    project.dropped = []
    this.tell(projectId)
  }

  /** The person opened a made document, in whatever window */
  async seen(projectId: ProjectId, path: string): Promise<void> {
    const project = this.projects.get(projectId)
    if (!project) return
    let isHit = false
    const look = (job: StoredJob): StoredJob => {
      if (job.state.kind !== 'done' || job.state.seen || !samePath(job.state.path, path)) return job
      isHit = true
      return { ...job, state: { ...job.state, seen: true } }
    }
    const orders = project.record.orders.map((order) => ({ ...order, jobs: order.jobs.map(look) }))
    if (!isHit) return
    project.record = { ...project.record, orders }
    this.prune(project)
    await this.keep(projectId)
  }

  /** The files of these made documents are not there any more: they leave the work for good */
  async leave(projectId: ProjectId, ids: readonly string[]): Promise<void> {
    const project = this.projects.get(projectId)
    if (!project) return
    const without = (order: StoredOrder): StoredOrder => ({
      ...order,
      jobs: order.jobs.filter((job) => !isMade(job) || !ids.includes(job.id)),
    })
    project.record = { ...project.record, orders: project.record.orders.map(without) }
    project.dropped = project.dropped.map((one) => ({ ...one, order: without(one.order) }))
    this.prune(project)
    await this.keep(projectId)
  }

  /** A document or a folder of the project has another name: made files and materials follow */
  async moved(projectId: ProjectId, from: string, to: string): Promise<void> {
    const project = this.projects.get(projectId)
    if (!project) return
    const keyOf = pathKeys(this.deps.platform ?? process.platform)
    const now = (path: string) => rebased(path, from, to, keyOf) ?? path
    const { plan, orders } = project.record
    const next: WorkRecord = {
      plan: plan && movedPlan(plan, now),
      orders: orders.map((order) => movedJobs(order, now)),
    }
    if (JSON.stringify(next) === JSON.stringify(project.record)) return
    project.record = next
    project.dropped = project.dropped.map((one) => ({
      ...movedJobs(one, now),
      order: movedJobs(one.order, now),
    }))
    await this.keep(projectId)
  }

  /** The project left the list */
  async forget(projectId: ProjectId): Promise<void> {
    this.projects.delete(projectId)
    await this.keep(projectId)
  }

  private projectOf(projectId: ProjectId): Project {
    const project = this.projects.get(projectId) ?? newProject()
    this.projects.set(projectId, project)
    return project
  }
}

/** What a run and the file's landing get to know of a document */
export function jobOf({ projectId, order, job }: WorkEntry): DocumentJob {
  const { id, name, format, what, from, ai, answered, draft } = job
  const { how, base, summary, sourceChanges } = job
  return {
    ...{ id, projectId, name, format, what, from, ai, answered },
    ...(base !== undefined && { how, base, summary }),
    ...(sourceChanges && { sourceChanges }),
    said: order.said,
    values: order.values,
    ...(draft !== undefined && { draft }),
  }
}
