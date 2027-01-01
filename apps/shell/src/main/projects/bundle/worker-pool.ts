/**
 * The worker threads documents are read in. A document always goes to the same one, which
 * keeps its text. A worker that dies, runs out of memory or does not answer in time takes
 * only the request it was at with it: that one is tried once more in a new worker.
 */
import { Worker } from 'node:worker_threads'
import type { Work, WorkAnswers, WorkKind } from './document-work'
import type { WorkerAnswer, WorkerQuestion } from './worker'

/** Why there is no answer. `memory`: the document does not fit into a worker */
export type FailedBecause = 'crashed' | 'late' | 'memory' | 'failed' | 'closed'

export class WorkFailed extends Error {
  constructor(
    readonly why: FailedBecause,
    detail = '',
  ) {
    super(detail ? `${why}: ${detail}` : why)
    this.name = 'WorkFailed'
  }
}

export interface RunOptions {
  /** Requests about one document share it; without one any worker will do */
  path?: string
  /** Size of the file */
  size?: number
}

/** Runs a request somewhere; rejects with `WorkFailed` only */
export interface WorkRunner {
  run<K extends WorkKind>(
    work: Extract<Work, { kind: K }>,
    options?: RunOptions,
  ): Promise<WorkAnswers[K]>
  close(): void
}

export interface WorkerPoolOptions {
  /** A worker without work for this long is ended */
  idleMs?: number
  heapLimitMb?: number
  timeLimits?: { read: number; rewrite: number }
}

const WORKERS = 2
const TRIES = 2
const IDLE_MS = 60_000
/** A workbook of a million cells takes a few seconds here, and a slow PC several times that */
const TIME_LIMITS = { read: 120_000, rewrite: 300_000 }
/**
 * All threads of Electron's process share 4 GB for their heaps, and running out of those
 * ends the app: two of these, the search index's worker and the app itself stay below it.
 */
export const HEAP_LIMIT_MB = 1280
/** Of the files from this size on only one is worked on at a time, so that memory suffices */
const LARGE_FILE_BYTES = 2 * 1024 * 1024

interface Job {
  id: number
  work: Work
  isLarge: boolean
  tries: number
  resolve(answer: unknown): void
  reject(error: WorkFailed): void
}

interface Slot {
  worker: Worker | null
  running: Job | null
  waiting: Job[]
  /** the time limit of the running job, or the end of the worker without one */
  timer: NodeJS.Timeout | null
}

export class WorkerPool implements WorkRunner {
  private readonly slots: Slot[] = Array.from({ length: WORKERS }, () => ({
    worker: null,
    running: null,
    waiting: [],
    timer: null,
  }))
  private readonly homes = new Map<string, Slot>()
  private lastId = 0
  private isClosed = false

  constructor(
    private readonly workerPath: string,
    private readonly options: WorkerPoolOptions = {},
  ) {}

  run<K extends WorkKind>(
    work: Extract<Work, { kind: K }>,
    { path, size = 0 }: RunOptions = {},
  ): Promise<WorkAnswers[K]> {
    return new Promise((resolve, reject) => {
      if (this.isClosed) {
        reject(new WorkFailed('closed'))
        return
      }
      const slot = this.slotFor(path)
      slot.waiting.push({
        id: ++this.lastId,
        work,
        isLarge: size >= LARGE_FILE_BYTES,
        tries: 0,
        resolve: resolve as (answer: unknown) => void,
        reject,
      })
      this.next(slot)
    })
  }

  close(): void {
    this.isClosed = true
    for (const slot of this.slots) {
      const jobs = [...(slot.running ? [slot.running] : []), ...slot.waiting]
      slot.running = null
      slot.waiting = []
      this.endWorker(slot)
      for (const job of jobs) job.reject(new WorkFailed('closed'))
    }
    this.homes.clear()
  }

  private slotFor(path: string | undefined): Slot {
    const home = path === undefined ? undefined : this.homes.get(path)
    if (home) return home
    const load = ({ running, waiting }: Slot) => waiting.length + (running ? 1 : 0)
    const slot = this.slots.reduce((least, other) => (load(other) < load(least) ? other : least))
    if (path !== undefined) this.homes.set(path, slot)
    return slot
  }

  private next(slot: Slot): void {
    if (slot.running) return
    const [job] = slot.waiting
    if (!job) {
      if (slot.worker && !slot.timer) {
        this.setTimer(slot, this.options.idleMs ?? IDLE_MS, () => this.rest(slot))
      }
      return
    }
    if (job.isLarge && this.slots.some(({ running }) => running?.isLarge)) return
    slot.waiting.shift()
    slot.running = job
    job.tries++
    const limits = this.options.timeLimits ?? TIME_LIMITS
    const isWriting = job.work.kind === 'rewrite' || job.work.kind === 'revise'
    this.setTimer(slot, isWriting ? limits.rewrite : limits.read, () =>
      this.lose(slot, new WorkFailed('late')),
    )
    try {
      slot.worker ??= this.startWorker(slot)
      slot.worker.postMessage({ id: job.id, work: job.work } satisfies WorkerQuestion)
    } catch (error) {
      this.lose(slot, new WorkFailed('crashed', String(error)))
    }
  }

  private startWorker(slot: Slot): Worker {
    const worker = new Worker(this.workerPath, {
      resourceLimits: { maxOldGenerationSizeMb: this.options.heapLimitMb ?? HEAP_LIMIT_MB },
      // the reading of other formats must not start a helper program that nobody ends
      env: { ...process.env, GENOFFICE_PARSE_SIDECAR: '0' },
    })
    const lost = (why: FailedBecause, detail: string) => {
      if (slot.worker !== worker) return
      slot.worker = null
      if (slot.running) this.lose(slot, new WorkFailed(why, detail))
    }
    worker.on('message', (message: WorkerAnswer) => {
      const job = slot.running
      if (slot.worker !== worker || message.id !== job?.id) return
      slot.running = null
      this.stopTimer(slot)
      if ('failed' in message) job.reject(new WorkFailed('failed', message.failed))
      else job.resolve(message.answer)
      this.goOn()
    })
    worker.on('error', (error: NodeJS.ErrnoException) =>
      lost(error.code === 'ERR_WORKER_OUT_OF_MEMORY' ? 'memory' : 'crashed', String(error)),
    )
    worker.on('exit', (code) => lost('crashed', `exit code ${code}`))
    return worker
  }

  /** The running job got no answer */
  private lose(slot: Slot, why: WorkFailed): void {
    const job = slot.running
    slot.running = null
    this.endWorker(slot)
    if (job && job.tries < TRIES) slot.waiting.unshift(job)
    else job?.reject(why)
    this.goOn()
  }

  /** A large file may have been waiting for the other worker's */
  private goOn(): void {
    for (const slot of this.slots) this.next(slot)
  }

  private rest(slot: Slot): void {
    this.endWorker(slot)
    for (const [path, home] of this.homes) if (home === slot) this.homes.delete(path)
  }

  private endWorker(slot: Slot): void {
    this.stopTimer(slot)
    const { worker } = slot
    slot.worker = null
    worker?.terminate().catch(() => {})
  }

  private setTimer(slot: Slot, ms: number, then: () => void): void {
    this.stopTimer(slot)
    slot.timer = setTimeout(then, ms)
  }

  private stopTimer(slot: Slot): void {
    if (slot.timer) clearTimeout(slot.timer)
    slot.timer = null
  }
}
