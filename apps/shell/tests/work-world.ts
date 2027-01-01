/** A PC with projects whose documents are written by runs the test settles by hand */
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DEFAULT_WORK_SETTINGS } from '@genoffice/project-store/work-api'
import type {
  WaitsForDocument,
  WorkAi,
  WorkSettings,
  WorkStop,
} from '@genoffice/project-store/work-api'
import { WorkBoard } from '../src/main/projects/work/board'
import type { WorkEvent } from '../src/main/projects/work/events'
import { WorkQueue, type QueueDeps } from '../src/main/projects/work/queue'
import { WorkRecords, type AskedWork } from '../src/main/projects/work/records'
import type { Connection } from '../src/main/projects/work/runs'
import type { DocumentJob, RunOutcome, RunReport } from '../src/main/projects/work/types'

export const QUESTIONS = {
  surfaceId: 's',
  inputs: [
    { kind: 'TextField', id: 'a', label: 'Where?', variant: 'shortText', initial: '' },
    { kind: 'TextField', id: 'b', label: 'When?', variant: 'shortText', initial: '' },
  ],
} as never
export const ANSWER = { kind: 'submit', answers: { a: 'here' }, decideForMe: [] } as const
export const LIMIT: WorkStop = { why: 'limit', kind: 'rate-limit', provider: 'codex', resetsAt: 9 }

export const asked = (names: string[], more: Partial<AskedWork> = {}): AskedWork => ({
  chatId: 'chat',
  said: 'please write them',
  documents: names.map((text) => {
    // `b<a` needs a
    const [name, ...after] = text.split('<')
    return {
      ...{ id: name!, name: `${name}.docx`, format: 'docx', what: `write ${name}` },
      ...{ from: ['old.docx'], after },
    }
  }),
  ...more,
})

/** Changes of documents that exist; `x=sub/a.docx` changes that one, `x<y=a.docx` after y */
export const edits = (texts: string[], more: Partial<AskedWork> = {}): AskedWork => {
  const parts = texts.map((text) => text.split('=') as [string, string])
  const work = asked(
    parts.map(([name]) => name),
    more,
  )
  const documents = work.documents.map((one, n) => {
    const base = parts[n]![1]
    return { ...one, how: 'edit' as const, base, name: base.split('/').at(-1)!, summary: 'other' }
  })
  return { ...work, documents }
}

export interface FakeRun {
  job: DocumentJob
  report: RunReport
  signal: AbortSignal
  end(outcome: RunOutcome): void
}

export const made = (text = 'x', format = 'docx'): RunOutcome =>
  ({ kind: 'made', file: { bytes: Buffer.from(text), format }, said: 'done' }) as RunOutcome

export const changed: RunOutcome = { kind: 'changed', said: 'changed it' }

/** Lets everything go on that waits for nothing but its turn */
export async function pause(): Promise<void> {
  for (let i = 0; i < 5; i += 1) await new Promise((done) => setImmediate(done))
}

/** How many writes of the app that runs are not on disk yet */
let writing = 0
class CountedRecords extends WorkRecords {
  override async save(...args: Parameters<WorkRecords['save']>): Promise<void> {
    writing += 1
    try {
      await super.save(...args)
    } finally {
      writing -= 1
    }
  }
}

/** Lets everything go on, what waits for the disk as well */
export async function settle(): Promise<void> {
  await pause()
  while (writing > 0) await pause()
}

export class World {
  readonly dir = mkdtempSync(join(tmpdir(), 'work-'))
  now = 1_000_000
  memory = { freeMB: 20_000, totalMB: 32_000 }
  connections: Record<string, Connection | null> = {
    app: { key: 'app', single: false, estimateMB: 200 },
  }
  /** Why nothing may go on with a connection, by the provider */
  lost: Record<string, string> = {}
  settings: Record<string, Partial<WorkSettings>> = {}
  /** The files in the project's folder: path to hash */
  files = new Map<string, string>()
  events: WorkEvent[] = []
  changed: string[] = []
  logged: string[] = []
  runs: FakeRun[] = []
  /** Aborted runs end only when the test says so */
  isSlowToEnd = false
  land: QueueDeps['land'] = async (job, file) => {
    this.files.set(job.name, createHash('sha256').update(file.bytes).digest('hex'))
    return { path: job.name }
  }
  landed: QueueDeps['landed'] = async (_job, { hash }) =>
    [...this.files].find(([, own]) => own === hash)?.[0] ?? null
  /** What keeps the documents that exist, by path, and how often that was asked */
  heldBy = new Map<string, WaitsForDocument>()
  asks: string[] = []
  isHeld: QueueDeps['heldBy'] = async (_project, path) => this.heldBy.get(path) ?? null
  /** The changes that were put in, by document */
  applied: DocumentJob[] = []
  apply: QueueDeps['apply'] = async (job) => {
    const reason = this.heldBy.get(job.base!)
    return reason
      ? { status: 'wait', for: reason }
      : { status: 'done', path: job.base!, made: 2, left: 1 }
  }
  /** Not the app's own: flushing each write to the disk makes the tests slow */
  writeFile: (path: string, data: Uint8Array) => Promise<void> = writeFile
  timers: { at: number; call: () => void }[] = []
  private ids = 0
  board!: WorkBoard
  queue!: WorkQueue

  constructor() {
    this.startApp()
  }

  /** The app as it starts, with what is on disk */
  startApp(): void {
    this.runs = []
    this.timers = []
    this.events = []
    writing = 0
    const log = (message: string, error?: unknown) =>
      void this.logged.push(`${message} ${String(error)}`)
    // what an app that was killed would still do reaches nobody
    const isThis = () => this.board === board
    const board: WorkBoard = new WorkBoard({
      records: new CountedRecords({
        dir: join(this.dir, 'project-work'),
        writeFile: (path, data) =>
          isThis() ? this.writeFile(path, data) : new Promise<never>(() => {}),
        log,
      }),
      now: () => this.now,
      newId: () => `id${++this.ids}`,
      changed: (id) => void (isThis() && this.changed.push(id)),
      happened: (event) => void (isThis() && this.events.push(event)),
      log,
    })
    this.board = board
    this.queue = new WorkQueue({
      board,
      run: (job, report, signal) =>
        new Promise((end) => {
          this.runs.push({ job, report, signal, end })
          signal.addEventListener('abort', () => {
            if (!this.isSlowToEnd) end({ kind: 'stopped', stop: { why: 'person' } })
          })
        }),
      land: (job, file) => this.land(job, file),
      landed: (job, file) => this.landed(job, file),
      heldBy: (project, path) => {
        this.asks.push(path)
        return this.isHeld(project, path)
      },
      apply: (job) => {
        this.applied.push(job)
        return this.apply(job)
      },
      connectionOf: (ai: WorkAi | null) => this.connections[ai?.provider ?? 'app'] ?? null,
      lostTo: (ai) => this.lost[ai?.provider ?? 'app'] ?? null,
      memory: () => this.memory,
      settings: (id) => ({ ...DEFAULT_WORK_SETTINGS, ...this.settings[id] }),
      clock: {
        now: () => this.now,
        after: (ms, call) => {
          const timer = { at: this.now + ms, call }
          this.timers.push(timer)
          return () => void (this.timers = this.timers.filter((one) => one !== timer))
        },
      },
      log,
    })
  }

  async pass(ms: number): Promise<void> {
    this.now += ms
    const due = this.timers.filter(({ at }) => at <= this.now)
    this.timers = this.timers.filter(({ at }) => at > this.now)
    for (const { call } of due) call()
    await settle()
  }

  async start(names: string[], project = 'p', ai: string | null = null, more = {}): Promise<void> {
    await this.queue.start(project, asked(names, more), {
      values: ['Date: 1 May'],
      ai: ai === null ? null : { provider: ai },
    })
    await settle()
  }

  /** Work that changes documents that exist */
  async change(texts: string[], project = 'p', more: Partial<AskedWork> = {}): Promise<void> {
    await this.queue.start(project, edits(texts, more), { values: [], ai: null })
    await settle()
  }

  /** The app hears that a document may be free */
  async freed(path?: string): Promise<void> {
    if (path !== undefined) this.heldBy.delete(path)
    this.queue.documentFreed()
    await settle()
  }

  /** The names in the order their runs began */
  get began(): string[] {
    return this.runs.map(({ job }) => job.id)
  }

  run(id: string): FakeRun {
    const run = this.runs.filter(({ job }) => job.id === id).at(-1)
    if (!run) throw new Error(`${id} has no run; there are ${this.began}`)
    return run
  }

  async end(id: string, outcome: RunOutcome = made(id)): Promise<void> {
    this.run(id).end(outcome)
    await settle()
  }

  /** The run asks; what comes back, or why nothing does */
  async ask(id: string): Promise<{ answer?: unknown }> {
    const got: { answer?: unknown } = {}
    this.run(id)
      .report.ask(QUESTIONS)
      .then(
        (answer) => (got.answer = answer),
        (error: Error) => (got.answer = error),
      )
    await settle()
    return got
  }

  /** Each document with the word for its state */
  states(project = 'p'): Record<string, string> {
    const { documents } = this.queue.snapshot(project)
    return Object.fromEntries(
      documents.map(({ id, state }) => [
        id,
        state.kind === 'stopped' ? `stopped: ${state.stop.why}` : state.kind,
      ]),
    )
  }

  state(id: string, project = 'p') {
    return this.queue.snapshot(project).documents.find((one) => one.id === id)?.state
  }

  /** What is on disk */
  disk(project = 'p') {
    try {
      return JSON.parse(readFileSync(join(this.dir, 'project-work', `${project}.json`), 'utf8'))
    } catch {
      return null
    }
  }

  onDisk(id: string, project = 'p') {
    const orders = this.disk(project)?.orders ?? []
    return orders.flatMap(({ jobs }: any) => jobs).find((job: any) => job.id === id)
  }

  kinds(): string[] {
    return this.events.map(({ kind }) => kind)
  }

  async clear(): Promise<void> {
    for (const { end } of this.runs) end({ kind: 'parked' })
    this.isSlowToEnd = false
    await this.queue.close()
    rmSync(this.dir, { recursive: true, force: true })
  }
}
