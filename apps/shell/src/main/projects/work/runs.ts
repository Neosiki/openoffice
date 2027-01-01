import { createHash } from 'node:crypto'
import type { QuestionCardAnswer } from '@genoffice/agent-core'
import type { ProjectId } from '@genoffice/project-store'
import type { ChangedCount, WaitsForDocument, WorkStop } from '@genoffice/project-store/work-api'
import { jobOf, type WorkBoard, type WorkEntry } from './board'
import type { WorkEvent } from './events'
import type { JobEvent } from './job-state'
import { FileRefused } from './landing'
import type { Landing, StoredJob } from './records'
import type { WritingStep } from './snapshot'
import { failedStop } from './stops'
import type {
  Applied,
  ApplyChanges,
  DocumentJob,
  MadeFile,
  RunDocument,
  RunOutcome,
  RunReport,
} from './types'

/** Carries each document from the start of its run to its file in the project */

export interface Connection {
  /** The same for every document that shares its limit */
  key: string
  /** Writes one document at a time in the whole app */
  single: boolean
  /** What one more run takes */
  estimateMB: number
}

/** Which documents; every part that is given has to fit */
export interface Where {
  projectId?: ProjectId
  id?: string
  /** `Connection.key` */
  key?: string
}

export interface RunsDeps {
  board: WorkBoard
  run: RunDocument
  /**
   * Writes the file into the project under `job.name`, or beside a file that has the name.
   * Resolves with where it is, folder-relative. `FileRefused` says that only this file cannot
   * be written, any other rejection that the folder cannot
   */
  land(job: DocumentJob, file: MadeFile): Promise<{ path: string }>
  /** Where a file `land` wrote for this document is, by its hash; null when there is none */
  landed(job: DocumentJob, file: { name: string; hash: string }): Promise<string | null>
  /** Puts the changes of an `edit` into its document */
  apply: ApplyChanges
  now(): number
  log(message: string, error?: unknown): void
}

/** What the queue does when a run says so */
export interface RunsOwner {
  stop(stop: WorkStop, where: Where): Promise<void>
  /** A place may be free */
  look(): void
  nextTurn(): number
  /** How often the app said that a document may be free */
  news(): number
  /** The changes of the document wait until it is free. `since`: `news` before that was found out */
  keepWaiting(entry: WorkEntry, reason: WaitsForDocument, since: number): void
}

/** What a document whose changes only have to get into its file has instead of one */
const NO_CONNECTION: Connection = { key: '', single: false, estimateMB: 0 }

/** With the changes made nothing is asked of a model any more: these do not stop the document */
const STOPS_ONLY_MODELS: ReadonlySet<WorkStop['why']> = new Set(['ai-off', 'limit', 'connection'])
export const stopsReady = ({ why }: WorkStop): boolean => !STOPS_ONLY_MODELS.has(why)

/** One run that goes on, or waits for an answer */
export interface Live {
  readonly projectId: ProjectId
  readonly id: string
  readonly connection: Connection
  readonly since: number
  readonly abort: AbortController
  question: { resolve(answer: QuestionCardAnswer): void; reject(error: Error): void } | null
  /** It asked something, so the answer can have come too late for it */
  hasAsked: boolean
  /** Its file is being written: once that is done it ends as made, whoever stops it now */
  isLanding: boolean
  /** Why somebody stopped it meanwhile: nothing may follow from its end */
  halted: WorkStop | null
  ended: Promise<void>
}

const NOT_KEPT: WorkStop = {
  why: 'failed',
  reason: 'build',
  detail: 'the record could not be written',
}

const notWritten = () => new Error('the document is not being written')

export class WorkRuns {
  /** The run of each document that has one, by document id */
  private readonly lives = new Map<string, Live>()
  /** Runs that were stopped and whose programs may still be ending: they hold their places */
  private readonly ending = new Set<Live>()
  readonly steps = new Map<string, WritingStep>()

  constructor(
    private readonly deps: RunsDeps,
    private readonly owner: RunsOwner,
  ) {}

  of(id: string): Live | undefined {
    return this.lives.get(id)
  }

  all(): Live[] {
    return [...this.lives.values(), ...this.ending]
  }

  isEnding(id: string): boolean {
    return [...this.ending].some((live) => live.id === id)
  }

  placesTaken(): Live[] {
    const { board } = this.deps
    const isWriting = ({ projectId, id }: Live) =>
      board.find(projectId, id)?.job.state.kind === 'writing'
    return [...[...this.lives.values()].filter(isWriting), ...this.ending].filter(
      ({ connection }) => connection !== NO_CONNECTION,
    )
  }

  /** Something else is done with the connection; it holds a place until `live.ended` */
  occupy(live: Live): void {
    this.ending.add(live)
    void live.ended.then(() => this.ending.delete(live))
  }

  /** The document got a place: its run begins, or goes on with the answer it waited for */
  begin(entry: WorkEntry, connection: Connection): void {
    const { projectId, job } = entry
    const { board } = this.deps
    board.advance(entry, { type: 'begin' })
    this.steps.set(job.id, { step: 'thinking' })
    const kept = board.keep(projectId)
    const waiting = this.lives.get(job.id)
    if (waiting) {
      const answer = job.answered.at(-1)?.answer
      const { question } = waiting
      void kept.then(() => {
        if (answer && this.isCurrent(waiting)) question?.resolve(answer)
      })
      return
    }
    this.open(entry, connection, kept)
  }

  /** The changes of the document are made: puts them into it, without a model and a place */
  putIn(entry: WorkEntry): void {
    const { projectId, job } = entry
    const { board } = this.deps
    if (this.lives.has(job.id) || !board.advance(entry, { type: 'begin' })) return
    this.steps.set(job.id, { step: 'building' })
    this.open(entry, NO_CONNECTION, board.keep(projectId))
  }

  private open(
    { projectId, job: { id } }: WorkEntry,
    connection: Connection,
    kept: Promise<boolean>,
  ): void {
    const live: Live = {
      ...{ projectId, id, connection, since: this.deps.now() },
      abort: new AbortController(),
      question: null,
      hasAsked: false,
      isLanding: false,
      halted: null,
      ended: Promise.resolve(),
    }
    this.lives.set(id, live)
    live.ended = this.carry(live, kept)
  }

  /** Ends a run; it holds its place until its programs are gone */
  letGo(live: Live | undefined): void {
    if (!live || !this.isCurrent(live)) return
    this.lives.delete(live.id)
    this.ending.add(live)
    live.question?.reject(notWritten())
    live.abort.abort()
  }

  /** A document whose file an earlier run wrote without anybody noting it */
  async recover(entry: WorkEntry): Promise<void> {
    const { landing } = entry.job
    const path = landing && (await this.findLanded(entry, landing))
    if (path) await this.setMade(entry, { ...landing, path }, false)
  }

  private isCurrent(live: Live): boolean {
    return this.lives.get(live.id) === live
  }

  /** The document as it is now, as long as `live` is the run of it */
  private entryOf(live: Live): WorkEntry | null {
    return this.isCurrent(live) ? this.deps.board.find(live.projectId, live.id) : null
  }

  /** Never rejects */
  private async carry(live: Live, kept: Promise<boolean>): Promise<void> {
    try {
      const isKept = await kept
      const entry = this.entryOf(live)
      if (entry?.job.ready) return await this.apply(live, isKept)
      const landing = entry?.job.landing
      // an earlier run may have come as far as its file before the app or the folder went
      const path = entry && landing ? await this.findLanded(entry, landing) : null
      const now = this.entryOf(live)
      if (now && landing && path) await this.setMade(now, { ...landing, path }, true)
      else if (now) await this.settle(live, await this.outcomeOf(live, now))
    } catch (error) {
      this.deps.log('[work] a document could not be carried on', error)
    } finally {
      if (this.isCurrent(live)) this.lives.delete(live.id)
      this.ending.delete(live)
      this.owner.look()
    }
  }

  private async outcomeOf(live: Live, entry: WorkEntry): Promise<RunOutcome> {
    try {
      return await this.deps.run(jobOf(entry), this.reportOf(live), live.abort.signal)
    } catch (error) {
      this.deps.log('[work] a run failed', error)
      return { kind: 'stopped', stop: { why: 'failed', reason: 'model' } }
    }
  }

  private reportOf(live: Live): RunReport {
    const { board } = this.deps
    const { projectId, id } = live
    const keep = async (change: (job: StoredJob) => StoredJob) => {
      if (!this.entryOf(live)) throw notWritten()
      board.edit(projectId, id, change)
      if (!(await board.save(projectId))) throw new Error('the record could not be written')
    }
    return {
      step: (step, file) => {
        if (this.entryOf(live)?.job.state.kind !== 'writing') return
        this.steps.set(id, { step, ...(file !== undefined && { file }) })
        board.tell(projectId)
      },
      read: (path) =>
        keep((job) => (job.read.includes(path) ? job : { ...job, read: [...job.read, path] })),
      draft: (draft) => keep((job) => ({ ...job, draft })),
      ask: async (view) => {
        const entry = this.entryOf(live)
        if (!entry || !board.advance(entry, { type: 'ask', view })) throw notWritten()
        const { order, job } = entry
        live.hasAsked = true
        const answer = new Promise<QuestionCardAnswer>((resolve, reject) => {
          live.question = { resolve, reject }
        })
        // the run may be stopped before it comes to waiting for it
        answer.catch(() => {})
        this.steps.delete(id)
        const kept = board.keep(projectId, {
          kind: 'asking',
          ...{ projectId, chatId: order.chatId, id, name: job.name, count: view.inputs.length },
        })
        this.owner.look()
        await kept
        return answer
      },
    }
  }

  private async settle(live: Live, outcome: RunOutcome): Promise<void> {
    const entry = this.entryOf(live)
    if (!entry) return
    const { projectId, id, connection } = live
    const isWriting = entry.job.state.kind === 'writing'
    const isEdit = entry.job.how === 'edit'
    if (outcome.kind === 'made' && isWriting && !isEdit) return this.land(live, entry, outcome)
    if (outcome.kind === 'changed' && isWriting && isEdit) {
      this.deps.board.advance(entry, { type: 'ready', said: outcome.said })
      this.steps.set(id, { step: 'building' })
      return this.apply(live, await this.deps.board.keep(projectId))
    }

    const stop = outcome.kind === 'stopped' ? outcome.stop : null
    const isOfConnection = stop?.why === 'limit' || stop?.why === 'connection'
    if (!isWriting && (!stop || isOfConnection || stop.why === 'failed')) {
      // its question or the answer is on disk: another run goes on from there
      this.lives.delete(id)
      if (stop && isOfConnection) await this.owner.stop(stop, { key: connection.key })
      return
    }
    if (stop) {
      if (isOfConnection) return this.owner.stop(stop, { key: connection.key })
      if (stop.why === 'ai-off') return this.owner.stop(stop, {})
      return this.owner.stop(stop, stop.why === 'folder' ? { projectId } : { id })
    }
    // let go for a question whose answer came in the same moment
    const again = { type: 'again', turn: this.owner.nextTurn() } as const
    if (outcome.kind === 'parked' && live.hasAsked && this.deps.board.advance(entry, again)) {
      this.lives.delete(id)
      await this.deps.board.keep(projectId)
      return
    }
    await this.owner.stop({ why: 'failed', reason: 'no-document' }, { id })
  }

  private async land(
    live: Live,
    entry: WorkEntry,
    { file, said }: Extract<RunOutcome, { kind: 'made' }>,
  ): Promise<void> {
    const { board } = this.deps
    const { projectId, id } = live
    const { format } = file
    const landing: Landing = {
      name: `${entry.job.name.replace(/\.[^.]*$/, '')}.${format}`,
      ...{ format, said },
      hash: createHash('sha256').update(file.bytes).digest('hex'),
    }
    this.steps.set(id, { step: 'building' })
    board.edit(projectId, id, (job) => ({ ...job, landing }))
    const isKept = await board.keep(projectId)
    // stopped while it was written down: the stop came first, and there is no file
    if (!this.isCurrent(live)) return
    if (!isKept) return this.owner.stop(NOT_KEPT, { id })
    live.isLanding = true
    let path: string
    try {
      path = (await this.deps.land({ ...jobOf(entry), name: landing.name }, file)).path
    } catch (error) {
      this.deps.log('[work] a file could not be written into the project', error)
      live.isLanding = false
      return error instanceof FileRefused
        ? this.owner.stop(failedStop('build', error.message), { id })
        : this.owner.stop({ why: 'folder' }, { projectId })
    }
    const now = this.entryOf(live)
    if (now) await this.setMade(now, { ...landing, path }, !live.halted)
  }

  /** Puts the changes of an `edit` into its document, or leaves them for when it is free */
  private async apply(live: Live, isKept: boolean): Promise<void> {
    const { board } = this.deps
    const { projectId, id } = live
    const entry = this.entryOf(live)
    // stopped while it was written down
    if (!entry) return
    if (!isKept) return this.owner.stop(NOT_KEPT, { id })
    const since = this.owner.news()
    live.isLanding = true
    let applied: Applied
    try {
      applied = await this.deps.apply(jobOf(entry))
    } catch (error) {
      this.deps.log('[work] the changes of a document could not be put into it', error)
      applied = { status: 'stop', stop: failedStop('build') }
    }
    live.isLanding = false
    const now = this.entryOf(live)
    if (!now) return
    if (applied.status === 'done') {
      const { path, made, left, reopen } = applied
      const { format, ready } = now.job
      const changed = { made, left }
      const document = { path, format, said: ready?.said ?? '', changed, ...(reopen && { reopen }) }
      return this.setMade(now, document, !live.halted)
    }
    const halted = live.halted && stopsReady(live.halted) ? live.halted : null
    // the end of the app ends the command, too: that is no failure of the document
    const isCutShort = halted && applied.status === 'stop' && applied.stop.why === 'failed'
    const stop = applied.status === 'stop' && !isCutShort ? applied.stop : halted
    if (stop) return this.owner.stop(stop, stop.why === 'folder' ? { projectId } : { id })
    if (applied.status !== 'wait' || !board.advance(now, { type: 'hold' })) return
    this.steps.delete(id)
    this.lives.delete(id)
    // at once: until it is known what the document waits for, every look would try again
    this.owner.keepWaiting(now, applied.for, since)
    await board.keep(projectId)
  }

  /** `mayAnswer`: the closing answer may follow when it is the last one */
  private async setMade(
    entry: WorkEntry,
    document: Pick<Landing, 'format' | 'said'> & {
      path: string
      changed?: ChangedCount
      reopen?: 'stuck'
    },
    mayAnswer: boolean,
  ): Promise<void> {
    const { board } = this.deps
    const { projectId, order, job } = entry
    const { path, format, said, changed, reopen } = document
    const event: JobEvent = {
      ...{ type: 'made' as const, path, format, at: this.deps.now() },
      ...(changed && { changed }),
    }
    if (!board.advance(entry, event)) return
    this.steps.delete(job.id)
    const made: WorkEvent = {
      kind: 'made',
      ...{ projectId, chatId: order.chatId, job: jobOf(entry), path, said, read: job.read },
      drive: board.holdsDrive(entry),
      ...(job.format === 'hwp' && format === 'hwpx' && { asHwpx: true as const }),
      ...(changed && { changed }),
      ...(reopen && { reopen }),
    }
    await board.keep(projectId, made, ...board.finish(projectId, order.id, mayAnswer))
  }

  private async findLanded(entry: WorkEntry, { name, hash }: Landing): Promise<string | null> {
    try {
      return await this.deps.landed({ ...jobOf(entry), name }, { name, hash })
    } catch (error) {
      this.deps.log('[work] nobody can say whether a file was written', error)
      return null
    }
  }
}
