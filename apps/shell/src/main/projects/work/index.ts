import { randomBytes } from 'node:crypto'
import { join } from 'node:path'
import type { AiTurnCaller } from '../../../../../docs/src/main/ai-turn'
import type { Lang } from '@genoffice/i18n'
import type { ProjectChatRef, ProjectId } from '@genoffice/project-store'
import type { WorkFormat } from '@genoffice/project-store/work-api'
import { settingsWith } from '../../../shared/project-ai-pick'
import { projectsSettingsReader } from '../../app-settings'
import type { atomicWriteFile } from '../../atomic-write'
import type { ScopeOwner } from '../../knowledge-base'
import type { BundleService } from '../bundle/service'
import type { ProjectChatStore } from '../chat-store'
import type { HandedDocument } from '../overview'
import type { CloudOnlyResolver, VisibleFileLister } from '../project-files'
import type { ProjectGuide } from '../project-guide'
import type { ProjectFolderTools } from '../project-tools'
import type { NewDocumentPlacer } from '../new-documents'
import { connectionOf, lostTo, type AiNow } from './ai'
import { WorkBoard } from './board'
import { createClosing } from './closing'
import { WorkConversation } from './conversation'
import { DriveMarks } from './drive-marks'
import type { WorkEvent } from './events'
import { GoneDocuments } from './gone'
import { WorkHappenings } from './happenings'
import { createLanding } from './landing'
import { createOpenReading } from './open-reading'
import { WorkQueue, type QueueDeps } from './queue'
import { WorkRecords } from './records'
import { createProjectRules, type ProjectRules } from './rules'
import { createRunner } from './runner'
import { WorkService } from './service'
import { WorkSettingsStore } from './settings'
import { WorkTasks } from './tasks'
import { createWorkTransport } from './transport'
import type { CreateWriter, DocumentJob, MakeDeps, RunTurn } from './types'
import { WorkValues } from './values'
import { settingsOfRun, type WorkAiDeps } from './work-loop'
import { BuildFailed } from './writers/build-failed'

/** All parts of the work put together (decision 0287, stage 2). No Electron here */

export interface ProjectWorkDeps {
  /** The app's data folder */
  userData: string
  settingsPath: string
  platform: NodeJS.Platform
  writeFile: typeof atomicWriteFile
  guide: ProjectGuide
  chats: ProjectChatStore
  tools: ProjectFolderTools
  bundles(): BundleService
  placer: Pick<NewDocumentPlacer, 'write'>
  listFiles: VisibleFileLister
  resolveCloudOnly: CloudOnlyResolver
  runTurn: RunTurn
  texts: AiTurnCaller['texts']
  ai(): AiNow
  /** Those that are missing are not offered */
  writers: Partial<Record<WorkFormat, CreateWriter>>
  make: MakeDeps
  memory(): { freeMB: number; totalMB: number }
  language(): Lang
  isAnswering(ref: ProjectChatRef): boolean
  /** The list of a project's chats changed */
  chatsChanged(projectId: ProjectId): void
  /** The person took sentences into the instructions of a project */
  instructionsChanged(projectId: ProjectId): void
  /** What a screen shows of the work may be another than before */
  changed(projectId: ProjectId): void
  /** A file was written into a project: the recent files, the index and the lists follow */
  documentWritten(path: string): void
  /** A file that is a copy of one in Google Drive */
  isDriveCopy(path: string): boolean
  windowHoldsDrive(window: number): boolean
  /** The window was given Drive content */
  markWindow(window: number): void
  /** Told once, after it is on disk */
  happened?(event: WorkEvent): void
  clock?: QueueDeps['clock']
  log(message: string, error?: unknown): void
}

const CLOCK: QueueDeps['clock'] = {
  now: Date.now,
  after(ms, call) {
    const timer = setTimeout(call, ms)
    timer.unref?.()
    return () => clearTimeout(timer)
  },
}

const newId = () => randomBytes(12).toString('base64url')

export class ProjectWork {
  readonly service: WorkService
  readonly rules: ProjectRules
  private readonly board: WorkBoard
  private readonly queue: WorkQueue
  private readonly conversation: WorkConversation
  private readonly marks: DriveMarks
  private readonly tasks: WorkTasks
  private readonly gone: GoneDocuments
  private loading: Promise<void> | null = null

  constructor(private readonly deps: ProjectWorkDeps) {
    const { chats, guide, language, log, platform, tools, writeFile } = deps
    const clock = deps.clock ?? CLOCK
    const settings = new WorkSettingsStore(
      deps.settingsPath,
      projectsSettingsReader(deps.settingsPath),
    )
    this.marks = new DriveMarks({
      path: join(deps.userData, 'project-drive-marks.json'),
      ...{ platform, writeFile, log },
    })
    this.conversation = new WorkConversation({
      ...{ chats, language, log },
      isAnswering: deps.isAnswering,
      listChanged: ({ projectId }) => deps.chatsChanged(projectId),
    })
    const happenings = new WorkHappenings({
      ...{ guide, newId, log },
      conversation: this.conversation,
      marks: this.marks,
      tasks: {
        open: (...args) => this.tasks.open(...args),
        close: (id) => this.tasks.close(id),
        holdsDrive: (id) => this.tasks.holdsDrive(id),
      },
      queue: () => this.queue,
      closing: (...args) => closing(...args),
    })
    this.board = new WorkBoard({
      records: new WorkRecords({ dir: join(deps.userData, 'project-work'), writeFile, log }),
      ...{ platform, newId, log },
      now: () => clock.now(),
      changed: deps.changed,
      happened: (event) => {
        happenings.happened(event)
        deps.happened?.(event)
      },
    })
    this.tasks = new WorkTasks(this.board)
    this.gone = new GoneDocuments({
      ...{ board: this.board, guide, log },
      after: (ms, call) => clock.after(ms, call),
    })

    const ai: WorkAiDeps = {
      runTurn: deps.runTurn,
      texts: deps.texts,
      settings: (picked) => settingsWith(deps.ai().settings, picked),
    }
    const openReading = createOpenReading({ guide, tools, language })
    const closing = createClosing({ ...ai, openReading })
    this.queue = new WorkQueue({
      board: this.board,
      run: createRunner({
        ...ai,
        openReading,
        siblings: (job) => this.siblingsOf(job),
        writers: withAll(deps.writers),
        make: deps.make,
      }),
      ...createLanding({
        guide,
        placer: deps.placer,
        landed: (job, path) => this.landed(job, path),
      }),
      connectionOf: (picked) => connectionOf(deps.ai(), picked),
      lostTo: (picked) => lostTo(deps.ai(), picked),
      memory: deps.memory,
      settings: (projectId) => settings.of(projectId),
      ...{ clock, log },
    })
    this.rules = createProjectRules({
      ...{ guide, newId },
      state: deps.bundles().state,
      listFiles: deps.listFiles,
      resolveCloudOnly: deps.resolveCloudOnly,
      read: (projectId, relPath) => tools.readPath(`draft:${projectId}`, projectId, relPath, 0),
      noteRead: ({ taskId, projectId }, relPath) => {
        const root = guide.projectRoot(projectId)
        const path = root === null ? null : join(root, ...relPath.split('/'))
        this.tasks.open(taskId, path === null || this.isDriveFile(path))
      },
      transport: ({ taskId, projectId }) => {
        this.tasks.open(taskId, false)
        return createWorkTransport({
          ...{ runTurn: deps.runTurn, texts: deps.texts, taskId },
          settings: settingsOfRun(ai, this.service.draftAi(projectId)),
        })
      },
      changed: deps.changed,
      instructionsChanged: deps.instructionsChanged,
    })
    this.service = new WorkService({
      ...{ guide, settings },
      board: this.board,
      queue: this.queue,
      conversation: this.conversation,
      marks: this.marks,
      rules: this.rules,
      values: new WorkValues({
        bundles: deps.bundles(),
        isTrusted: (projectId) => guide.trustState(projectId) === 'use',
        ...{ language, newId },
      }),
      request: {
        formats: new Set(Object.keys(deps.writers) as WorkFormat[]),
        ...{ newId, platform },
      },
      ai: deps.ai,
      windowHoldsDrive: deps.windowHoldsDrive,
      log,
    })
  }

  /** What this PC kept of the work. Nothing starts from it; every request waits for it */
  load(): Promise<void> {
    return (this.loading ??= Promise.all([this.marks.load(), this.queue.load()]).then(
      () => undefined,
      (error: unknown) => this.deps.log('[work] the work of before could not be read', error),
    ))
  }

  // ────────────────────────── for the project guide ──────────────────────────

  /** The documents handed over, as they stand now */
  async now(projectId: ProjectId): Promise<HandedDocument[]> {
    await this.load()
    return this.queue.snapshot(projectId).documents.map(({ name, state }) => ({ name, state }))
  }

  // ────────────────────────── Google Drive content ──────────────────────────

  /** The app wrote this document from Drive content */
  isFromDrive(path: string): boolean {
    return this.marks.hasDocument(path)
  }

  markFromDrive(path: string): Promise<void> {
    return this.marks.markDocument(path)
  }

  taskHoldsDrive(taskId: string): boolean {
    return this.tasks.holdsDrive(taskId)
  }

  /** Text of these files goes to a window or a task; when this rejects it must not */
  async noteGiven(owner: ScopeOwner, paths: readonly string[]): Promise<void> {
    if (!paths.some((path) => this.isDriveFile(path))) return
    if (typeof owner === 'number') this.deps.markWindow(owner)
    else await this.tasks.markDrive(owner)
  }

  /** A window adds a message to a chat: what the window holds, the chat holds from now on */
  async chatWritten(window: number, ref: ProjectChatRef): Promise<void> {
    if (this.deps.windowHoldsDrive(window)) await this.marks.markChat(ref)
  }

  chatShown(window: number, ref: ProjectChatRef): void {
    if (this.marks.hasChat(ref)) this.deps.markWindow(window)
  }

  private isDriveFile(path: string): boolean {
    return this.deps.isDriveCopy(path) || this.marks.hasDocument(path)
  }

  // ────────────────────────── what happens in the app ──────────────────────────

  /** These documents are open in some window */
  async shown(paths: readonly string[]): Promise<void> {
    await this.load()
    if (paths.length === 0) return
    const { board, deps } = this
    for (const { projectId, job } of board.entries()) {
      if (job.state.kind !== 'done' || job.state.seen) continue
      const { path } = job.state
      const isOpen = paths.some(
        (open) =>
          deps.guide.documentRelativePath(projectId, open)?.toLowerCase() === path.toLowerCase(),
      )
      if (isOpen) await board.seen(projectId, path)
    }
  }

  /** A document or a folder has another path: once for a folder */
  async moved(oldPath: string, newPath: string): Promise<void> {
    await this.load()
    const { guide } = this.deps
    await this.marks.moved(oldPath, newPath)
    for (const projectId of this.board.ids()) {
      const [from, to] = [oldPath, newPath].map((path) =>
        guide.documentRelativePath(projectId, path),
      )
      if (from && to) await this.board.moved(projectId, from, to)
    }
  }

  /** Files may have been deleted, renamed or moved outside the app */
  async filesChanged(): Promise<void> {
    await this.load()
    this.gone.look()
  }

  /** An AI run in a window ended */
  runEnded(): void {
    this.conversation.runEnded()
  }

  /** The AI settings or the state of a connection changed */
  connectionsChanged(): void {
    this.queue.look()
    this.service.dropTurnedOffDrafts()
    for (const projectId of this.board.ids()) void this.service.renewPlan(projectId)
  }

  /** The shared content of the project changed */
  sharedChanged(projectId: ProjectId): void {
    void this.service.renewPlan(projectId)
  }

  /** The person turned the AI features off. Its runs are stopped as every AI job is */
  aiOff(): Promise<void> {
    return this.queue.stop({ why: 'ai-off' })
  }

  /** No tab shows the project any more */
  left(projectId: ProjectId): void {
    this.board.forgetDropped(projectId)
  }

  /** The person took the project off the list */
  async removed(projectId: ProjectId): Promise<void> {
    await this.load()
    await Promise.all([this.rules.dropDraft(projectId), this.queue.forget(projectId)])
  }

  /** null: the document is not there any more */
  documentName(projectId: ProjectId, id: string): string | null {
    return this.board.find(projectId, id)?.job.name ?? null
  }

  /** The projects in which a document is being written */
  writing(): ProjectId[] {
    const counts = Object.entries(this.board.counts())
    return counts.flatMap(([projectId, { writing }]) => (writing > 0 ? [projectId] : []))
  }

  /** How many documents closing the app would stop */
  remaining(): number {
    return this.queue.remaining()
  }

  /** The last window closes, and the app may stay: resolves when nothing runs any more */
  async stopForClosing(): Promise<void> {
    await Promise.all([this.queue.stopForClosing(), this.rules.close()])
  }

  /** The app ends. Every program is told to end before this returns */
  close(): Promise<void> {
    this.conversation.close()
    return Promise.all([this.queue.close(), this.rules.close()]).then(() => undefined)
  }

  // ────────────────────────── a document ──────────────────────────

  private siblingsOf({ projectId, id }: DocumentJob) {
    const order = this.board.find(projectId, id)?.order
    const others = new Set(order?.jobs.filter((job) => job.id !== id).map((job) => job.id))
    return this.queue.snapshot(projectId).documents.filter((document) => others.has(document.id))
  }

  /** Its file is there. The mark comes first: without it the file could go where it must not */
  private async landed(job: DocumentJob, path: string): Promise<void> {
    const { deps } = this
    const entry = this.board.find(job.projectId, job.id)
    if (entry && this.board.holdsDrive(entry)) {
      await this.marks.markDocument(path)
    }
    try {
      deps.documentWritten(path)
      const root = deps.guide.projectRoot(job.projectId)
      const sources = [...new Set([...job.from, ...(entry?.job.read ?? [])])]
      if (root === null) return
      const files = sources.map((source) => join(root, ...source.split('/')))
      await deps.bundles().documentMade(path, files, true)
    } catch (error) {
      deps.log('[work] the project did not take a new document in', error)
    }
  }
}

/** A request for a format without a writer is refused; a record of a newer app may still hold one */
function withAll(
  writers: Partial<Record<WorkFormat, CreateWriter>>,
): Record<WorkFormat, CreateWriter> {
  const none: CreateWriter = () => {
    throw new BuildFailed('this format cannot be made')
  }
  return { ...{ hwpx: none, hwp: none, docx: none, xlsx: none, pptx: none, md: none }, ...writers }
}
