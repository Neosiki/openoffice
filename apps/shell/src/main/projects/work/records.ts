import { mkdir, readdir, readFile, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import type { QuestionSurfaceView } from '@genoffice/agent-core'
import { isValidProjectId, type ProjectId } from '@genoffice/project-store'
import type {
  CannotChange,
  ChangedCount,
  PlannedDocument,
  WaitsForDocument,
  WorkAi,
  WorkFormat,
  WorkStop,
  WorkValue,
} from '@genoffice/project-store/work-api'
import type { atomicWriteFile } from '../../atomic-write'
import { isOfNewerApp, readRecord } from './record-shape'
import type { AnsweredQuestion, SourceChange } from './types'

/**
 * What this PC keeps of the work of each project: one file per project in the app's data
 * folder. It holds what the person asked for and drafts of documents, so nothing of it goes
 * to the project's folder, which other PCs may share.
 */

/** Raise it when an older app must not read the file; what it cannot read is no work */
export const RECORD_VERSION = 1

/** Another program may hold a file for a moment when the app starts (tunable) */
const LOAD_TRIES = 5
const LOAD_AGAIN_MS = 400

export interface AskedDocument extends PlannedDocument {
  /** What the AI that split the work asks for */
  what: string
  /** Of an `edit` that only brings in what became different in these */
  sourceChanges?: SourceChange[]
}

/** What one message of the person asked for */
export interface AskedWork {
  chatId: string
  /** The person's own message */
  said: string
  documents: AskedDocument[]
  /** What the AI answers once the last document is done */
  answer?: string
  /** The conversation held Drive content */
  drive?: true
}

export interface StoredValue extends WorkValue {
  /** The value to take over as the AI or the person wrote it */
  raw?: string
}

/** A document that was asked for and cannot be changed or copied */
export interface StoredCannot {
  id: string
  /** Folder-relative */
  path: string
  how: 'edit' | 'copy'
  why: CannotChange
  /** What goes into the plan once it can be; absent for a kind of file the app cannot change */
  document?: AskedDocument
}

export interface StoredPlan extends AskedWork {
  id: string
  at: number
  cannot?: StoredCannot[]
  values: StoredValue[]
  /** Documents the person took off, by id */
  off: string[]
  alwaysAsks: boolean
  oneAtATime: boolean
}

export type StoredState =
  /** `first`: its question was answered, the lowest goes first */
  | { kind: 'waiting'; first?: number }
  | { kind: 'writing' }
  | { kind: 'asking' }
  | { kind: 'stopped'; stop: WorkStop; at: number }
  | { kind: 'done'; path: string; seen: boolean; changed?: ChangedCount }

/** The file a document is about to become, kept before it is written into the project */
export interface Landing {
  name: string
  format: WorkFormat
  /** SHA-256 of its bytes */
  hash: string
  /** The AI's last words about it */
  said: string
}

export interface StoredJob extends AskedDocument {
  /** Its place in the plan */
  place: number
  ai: WorkAi | null
  state: StoredState
  /** It was being written at least once */
  begun: boolean
  answered: AnsweredQuestion[]
  /** Open until it is answered, also while the document is stopped */
  question?: QuestionSurfaceView
  draft?: unknown
  /** Files its runs read, folder-relative */
  read: string[]
  /** A run of it read Drive content */
  drive?: true
  landing?: Landing
  /** The changes of an `edit` are all in `draft` and only have to get into the document */
  ready?: {
    /** The AI's last words about it */
    said: string
  }
  /** Its start made the document one the person makes; nobody had decided about it before */
  takenUp?: true
  /** What the conversation was told that it waits for */
  waited?: WaitsForDocument[]
  madeAt?: number
}

export interface StoredOrder extends Omit<AskedWork, 'documents'> {
  id: string
  at: number
  /** Values of this work the AI may know, one line each */
  values: string[]
  /** In the order of the plan */
  jobs: StoredJob[]
  /** The closing answer was due once: it never is again */
  closed?: true
}

export interface WorkRecord {
  plan: StoredPlan | null
  /** Oldest first */
  orders: StoredOrder[]
}

export interface RecordsDeps {
  /** `<app data>/project-work` */
  dir: string
  /** The shell's own: a write that fails leaves the file as it was */
  writeFile: typeof atomicWriteFile
  readFile?(path: string): Promise<string>
  wait?(ms: number): Promise<unknown>
  log(message: string, error?: unknown): void
}

interface Slot {
  running: Promise<void>
  /** The write that has not begun: it takes every change made until then along */
  next: Promise<void> | null
}

export class WorkRecords {
  private readonly slots = new Map<ProjectId, Slot>()
  private readonly unread = new Set<ProjectId>()
  /** Nobody could say which files there are */
  private isDirUnread = false

  constructor(private readonly deps: RecordsDeps) {}

  /**
   * There is a file that a newer app wrote or nobody could read. It is never written over, so
   * the project takes no work until the app starts again
   */
  isUnread(projectId: ProjectId): boolean {
    return this.isDirUnread || this.unread.has(projectId)
  }

  /** The projects there is a file of */
  async ids(): Promise<ProjectId[]> {
    let names: string[]
    try {
      names = (await this.patiently(() => readdir(this.deps.dir))) ?? []
    } catch (error) {
      this.isDirUnread = true
      this.deps.log('[work] the records of the projects could not be looked for', error)
      return []
    }
    // what a write left when the app ended in the middle of it
    const left = names.filter((name) => name.endsWith('.tmp'))
    await Promise.all(left.map((name) => unlink(join(this.deps.dir, name)).catch(() => {})))
    return names
      .filter((name) => name.endsWith('.json'))
      .map((name) => name.slice(0, -'.json'.length))
      .filter(isValidProjectId)
  }

  /** null when there is none, or when it is not a record of this project; see `isUnread` */
  async load(projectId: ProjectId): Promise<WorkRecord | null> {
    const { log, readFile: read = (path) => readFile(path, 'utf8') } = this.deps
    let text: string | null
    try {
      const path = this.pathOf(projectId)
      text = await this.patiently(() => read(path))
    } catch (error) {
      this.unread.add(projectId)
      log('[work] the record of a project could not be read', error)
      return null
    }
    if (text === null) return null
    try {
      const raw: unknown = JSON.parse(text)
      if (isOfNewerApp(raw)) {
        this.unread.add(projectId)
        log('[work] the record of a project is one of a newer app')
      }
      return readRecord(raw, projectId)
    } catch (error) {
      log('[work] the record of a project is broken', error)
      return null
    }
  }

  /** null: it is not there */
  private async patiently<T>(read: () => Promise<T>): Promise<T | null> {
    const { wait = sleep } = this.deps
    for (let tries = 1; ; tries += 1) {
      try {
        return await read()
      } catch (error) {
        const { code } = error as NodeJS.ErrnoException
        if (code === 'ENOENT') return null
        if (code === 'EISDIR' || tries >= LOAD_TRIES) throw error
      }
      await wait(LOAD_AGAIN_MS)
    }
  }

  /**
   * Writes the record as `current` gives it when the write begins; null removes the file.
   * Resolves once everything that was true at the call is on disk, rejects when it is not.
   */
  save(projectId: ProjectId, current: () => WorkRecord | null): Promise<void> {
    const slot = this.slots.get(projectId) ?? { running: Promise.resolve(), next: null }
    this.slots.set(projectId, slot)
    if (slot.next) return slot.next
    const next = slot.running.then(async () => {
      slot.next = null
      const written = this.write(projectId, current())
      slot.running = written.catch(() => {})
      await written
    })
    slot.next = next
    return next
  }

  /** Resolves when no write is under way or waits for its turn, whether it went well or not */
  async idle(): Promise<void> {
    await Promise.allSettled([...this.slots.values()].map(({ running, next }) => next ?? running))
  }

  private async write(projectId: ProjectId, record: WorkRecord | null): Promise<void> {
    const path = this.pathOf(projectId)
    if (!record) {
      await unlink(path).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== 'ENOENT') throw error
      })
      this.unread.delete(projectId)
      return
    }
    if (this.isUnread(projectId)) throw new Error('there is a record that was not read')
    const text = JSON.stringify({ version: RECORD_VERSION, projectId, ...record })
    await mkdir(this.deps.dir, { recursive: true })
    await this.deps.writeFile(path, Buffer.from(text, 'utf8'))
  }

  private pathOf(projectId: ProjectId): string {
    if (!isValidProjectId(projectId)) throw new Error('not a project id')
    return join(this.deps.dir, `${projectId}.json`)
  }
}
