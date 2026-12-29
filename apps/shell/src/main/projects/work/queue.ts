import type { QuestionCardAnswer } from '@genoffice/agent-core'
import type { ProjectId } from '@genoffice/project-store'
import type {
  WorkAi,
  WorkSettings,
  WorkSnapshot,
  WorkStop,
} from '@genoffice/project-store/work-api'
import type { WorkEntry } from './board'
import { WorkErrands, type Errand } from './errands'
import type { WorkEvent } from './events'
import { WorkPlaces, type HoldReason } from './places'
import type { AskedWork, StoredJob } from './records'
import { WorkRuns, type Connection, type RunsDeps, type Where } from './runs'

/**
 * Decides what is written when. A change holds at once and is told about after it is on disk.
 * Nothing starts here that a person did not start: not when the app starts, and not when a
 * limit is over.
 */

/** The program is gone for good: a run of it that waits for an answer ends too, the question stays */
const PROGRAM_LOST: ReadonlySet<string> = new Set([
  'off-in-app',
  'signed-out',
  'not-installed',
  'not-connected',
  'metered-not-accepted',
])

/** How long memory that is short is left alone before it is looked at again */
export const MEMORY_LOOK_MS = 15_000

export interface QueueDeps extends Omit<RunsDeps, 'now'> {
  /** null: it cannot be used, and what waits for it stops */
  connectionOf(ai: WorkAi | null): Connection | null
  /** Why nothing may go on with it, as a run error's kind; null: it may, or nobody can say now */
  lostTo(ai: WorkAi | null): string | null
  memory(): { freeMB: number; totalMB: number }
  settings(projectId: ProjectId): WorkSettings
  clock: {
    now(): number
    /** Calls back once; the result calls it off. It keeps no app open */
    after(ms: number, call: () => void): () => void
  }
}

export interface StartOptions {
  /** Values of this work the AI may know, one line each */
  values: string[]
  ai: WorkAi | null
}

const isAlive = ({ state }: StoredJob) => state.kind === 'writing' || state.kind === 'waiting'

export class WorkQueue {
  private readonly runs: WorkRuns
  private readonly places: WorkPlaces
  private readonly errands: WorkErrands
  private held: ReadonlyMap<string, HoldReason> = new Map()
  private turn = 0
  private callOff: (() => void) | null = null
  private isClosed = false

  constructor(private readonly deps: QueueDeps) {
    const { board, memory, settings, clock } = deps
    const now = () => clock.now()
    this.runs = new WorkRuns(
      { ...deps, now },
      {
        stop: (stop, where) => this.stop(stop, where),
        look: () => this.look(),
        nextTurn: () => ++this.turn,
      },
    )
    this.places = new WorkPlaces({
      ...{ board, runs: this.runs, memory, settings, now },
      connectionOf: ({ ai }) => deps.connectionOf(ai),
    })
    this.errands = new WorkErrands({
      ...{ runs: this.runs, now },
      connectionOf: (ai) => deps.connectionOf(ai),
      isLost: (ai) => deps.lostTo(ai) !== null,
      look: () => this.look(),
    })
  }

  /** Once, before anything else: nothing starts, but files that were written count as made */
  async load(): Promise<void> {
    const { board } = this.deps
    await board.load()
    for (const entry of board.entries()) {
      if (entry.job.state.kind === 'stopped') await this.runs.recover(entry)
    }
  }

  /** Starts work; with `planId` it was the project's plan */
  async start(
    projectId: ProjectId,
    work: AskedWork,
    options: StartOptions & { planId?: string },
  ): Promise<void> {
    const { chatId, documents } = work
    if (documents.length === 0) return
    this.deps.board.begin(projectId, work, options)
    await this.keepAndLook(projectId, {
      kind: 'started',
      ...{ projectId, chatId, count: documents.length },
    })
  }

  /** false when the plan is not there any more, or has no document left */
  async startPlan(projectId: ProjectId, planId: string, options: StartOptions): Promise<boolean> {
    const { plan } = this.deps.board.record(projectId)
    const documents = plan?.documents.filter(({ id }) => !plan.off.includes(id)) ?? []
    if (plan?.id !== planId || documents.length === 0) return false
    await this.start(projectId, { ...plan, documents }, { ...options, planId })
    return true
  }

  /**
   * Stops documents, at once for the screen. A limit or a connection that stopped leaves an
   * open question open, and so does the end of the app.
   */
  async stop(stop: WorkStop, where: Where = {}): Promise<void> {
    const keyOf = ({ job }: WorkEntry) =>
      (this.runs.of(job.id)?.connection ?? this.deps.connectionOf(job.ai))?.key
    if (where.id === undefined) this.errands.stop(stop, where)
    const stopped = this.halt(
      stop,
      (entry) =>
        (where.projectId === undefined || where.projectId === entry.projectId) &&
        (where.id === undefined || where.id === entry.job.id) &&
        (where.key === undefined || where.key === keyOf(entry)),
    )
    this.look()
    await stopped
  }

  /**
   * Goes on with one stopped document, or with all of the project; with `ai` they are written
   * with that one from now on. false when none is stopped
   */
  async resume(projectId: ProjectId, id?: string, ai?: WorkAi | null): Promise<boolean> {
    const { board } = this.deps
    const stopped = board
      .record(projectId)
      .orders.flatMap(({ jobs }) => jobs)
      .filter((job) => job.state.kind === 'stopped' && (id === undefined || id === job.id))
    if (stopped.length === 0) return false
    for (const job of stopped) {
      board.advance({ projectId, job }, { type: 'resume' })
      if (ai !== undefined) board.edit(projectId, job.id, (one) => ({ ...one, ai }))
    }
    await this.keepAndLook(projectId)
    return true
  }

  /**
   * Whether a run waits for the answer to its question and may have it. One whose connection
   * cannot be used any more ends here: the answer begins another run
   */
  mayAnswer(id: string): boolean {
    const live = this.runs.of(id)
    const job = live && this.deps.board.find(live.projectId, id)?.job
    if (job && this.deps.connectionOf(job.ai)) return true
    this.runs.letGo(live)
    return false
  }

  /**
   * Something that is no document but is asked of the same connections: it waits for a place
   * with one that takes a single request, and ends with the work of its project. false when it
   * could not begin
   */
  beside(errand: Errand): Promise<boolean> {
    if (this.isClosed) return Promise.resolve(false)
    return this.errands.add(errand)
  }

  /** `ai` counts when a new run has to begin; one that waited for the answer goes on as it is */
  async answer(
    projectId: ProjectId,
    id: string,
    answer: QuestionCardAnswer,
    ai?: WorkAi | null,
  ): Promise<boolean> {
    const { board } = this.deps
    const entry = board.find(projectId, id)
    if (!entry || !board.advance(entry, { type: 'answer', answer, turn: ++this.turn })) return false
    if (ai !== undefined && !this.runs.of(id)) {
      board.edit(projectId, id, (job) => ({ ...job, ai }))
    }
    await this.keepAndLook(projectId)
    return true
  }

  /**
   * Takes one document off for good, or every one that waits or stopped until `undoRemove`.
   * One that is written has to be stopped first. false when there is nothing to take off
   */
  async remove(projectId: ProjectId, id?: string): Promise<boolean> {
    const { board } = this.deps
    const { ids, orderIds } = board.takeOut(projectId, id)
    if (ids.length === 0) return false
    for (const one of ids) this.runs.letGo(this.runs.of(one))
    const events = orderIds.flatMap((orderId) => board.finish(projectId, orderId, true))
    await this.keepAndLook(projectId, ...events)
    return true
  }

  async undoRemove(projectId: ProjectId): Promise<void> {
    if (this.deps.board.putIn(projectId)) await this.keepAndLook(projectId)
  }

  /** The project left the list: ends its runs and forgets its work */
  async forget(projectId: ProjectId): Promise<void> {
    const runs = this.runs.all().filter((live) => live.projectId === projectId)
    for (const live of runs) this.runs.letGo(live)
    this.errands.stop({ why: 'person' }, { projectId })
    const forgotten = this.deps.board.forget(projectId)
    this.look()
    await Promise.all([forgotten, ...runs.map(({ ended }) => ended)])
  }

  /** Stops everything because the last window closes; resolves when no program is left */
  async stopForClosing(): Promise<void> {
    const runs = this.runs.all()
    await this.stop({ why: 'app-closed' })
    await Promise.all(runs.map(({ ended }) => ended))
    // a question asked a moment ago has to be there when the app starts again
    await this.deps.board.written()
  }

  /** The app ends: nothing starts any more */
  async close(): Promise<void> {
    this.isClosed = true
    this.callOff?.()
    this.callOff = null
    await this.stopForClosing()
  }

  snapshot(projectId: ProjectId): WorkSnapshot {
    const { board, connectionOf } = this.deps
    const settings = this.deps.settings(projectId)
    const waiting = board
      .record(projectId)
      .orders.flatMap(({ jobs }) => jobs.filter(({ state }) => state.kind === 'waiting'))
    return board.snapshot(projectId, {
      held: this.held,
      steps: this.runs.steps,
      oneByOne: settings.mode === 'turn' || waiting.every(({ ai }) => connectionOf(ai)?.single),
      settings,
    })
  }

  /** How many documents are written or wait: what closing the app would stop */
  remaining(): number {
    const isLeft = ({ job, dropped }: WorkEntry) => !dropped && isAlive(job)
    return this.deps.board.entries().filter(isLeft).length
  }

  /** Starts what may start now. Also to be called when a setting or a connection changed */
  look(): void {
    if (this.isClosed) return
    this.stopUnconnected()
    this.errands.begin()
    const before = this.held
    this.held = this.places.fill((entry, connection) => this.runs.begin(entry, connection))
    this.tellHeld(before)

    if (![...this.held.values()].includes('memory')) {
      this.callOff?.()
      this.callOff = null
      return
    }
    this.callOff ??= this.deps.clock.after(MEMORY_LOOK_MS, () => {
      this.callOff = null
      this.look()
    })
  }

  private tellHeld(before: ReadonlyMap<string, HoldReason>): void {
    const { board } = this.deps
    const others = board
      .entries()
      .filter(({ job }) => before.get(job.id) !== this.held.get(job.id))
      .map(({ projectId }) => projectId)
    for (const projectId of new Set(others)) board.tell(projectId)
  }

  private async keepAndLook(projectId: ProjectId, ...events: WorkEvent[]): Promise<void> {
    const kept = this.deps.board.keep(projectId, ...events)
    this.look()
    await kept
  }

  /**
   * A connection that cannot be used stops what waits for it, and one that is lost what runs
   * with it as well: no other one is taken
   */
  private stopUnconnected(): void {
    const { board, connectionOf, lostTo } = this.deps
    const lost = new Map<string, { stop: WorkStop; ids: Set<string> }>()
    for (const { job, dropped } of board.entries()) {
      const { ai, id, state } = job
      const hasRun = this.runs.of(id) !== undefined
      if (!hasRun && (dropped || state.kind !== 'waiting')) continue
      const kind = lostTo(ai) ?? (hasRun || connectionOf(ai) ? null : 'not-connected')
      if (kind === null) continue
      const key = JSON.stringify([ai?.provider, kind])
      const provider = ai?.provider
      const stop: WorkStop = {
        ...{ why: 'connection', kind },
        ...(provider !== undefined && { provider }),
      }
      const group = lost.get(key) ?? { stop, ids: new Set() }
      group.ids.add(id)
      lost.set(key, group)
    }
    for (const { stop, ids } of lost.values()) {
      void this.halt(stop, ({ job }) => ids.has(job.id))
    }
  }

  /** Stops what `isHit`; what was given up as well, so that it comes back stopped */
  private async halt(stop: WorkStop, isHit: (entry: WorkEntry) => boolean): Promise<void> {
    const { board, clock } = this.deps
    const isClosing = stop.why === 'app-closed'
    const isQuestionLeft = isClosing || stop.why === 'limit' || stop.why === 'connection'
    const isRunOver = isClosing || (stop.why === 'connection' && PROGRAM_LOST.has(stop.kind))
    const events = new Map<string, Extract<WorkEvent, { kind: 'stopped' }>>()
    for (const entry of board.entries().filter(isHit)) {
      const { projectId, order, job, dropped } = entry
      const live = this.runs.of(job.id)
      if (live?.isLanding) {
        live.wasHalted = true
        continue
      }
      if (job.state.kind === 'asking' && isQuestionLeft) {
        if (isRunOver) this.runs.letGo(live)
        continue
      }
      if (!board.advance(entry, { type: 'stop', stop, at: clock.now() })) continue
      this.runs.steps.delete(job.id)
      this.runs.letGo(live)
      if (dropped) continue
      const { chatId } = order
      const key = JSON.stringify([projectId, chatId])
      const event = events.get(key) ?? { kind: 'stopped', projectId, chatId, stop, ids: [] }
      event.ids.push(job.id)
      events.set(key, event)
    }
    const all = [...events.values()]
    await Promise.all(
      [...new Set(all.map(({ projectId }) => projectId))].map((projectId) =>
        board.keep(projectId, ...all.filter((event) => event.projectId === projectId)),
      ),
    )
  }
}
