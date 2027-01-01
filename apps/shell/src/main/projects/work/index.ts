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
import type { Reviser } from '../bundle/revise/reviser'
import type { BundleService, ReadFolder } from '../bundle/service'
import type { ProjectChatStore } from '../chat-store'
import type { HandedDocument } from '../overview'
import type { CloudOnlyResolver, VisibleFileLister } from '../project-files'
import type { ProjectGuide } from '../project-guide'
import type { ProjectFolderTools } from '../project-tools'
import type { NewDocumentPlacer } from '../new-documents'
import { connectionOf, lostTo, type AiNow } from './ai'
import { createApply } from './apply'
import { Bases } from './bases'
import { WorkBoard } from './board'
import { createClosing } from './closing'
import { WorkConversation } from './conversation'
import { DriveMarks } from './drive-marks'
import type { WorkEvent } from './events'
import { GoneDocuments } from './gone'
import { WorkHappenings } from './happenings'
import { createLanding } from './landing'
import { WorkNotices, type OpenTab } from './notices'
import { createOpenReading } from './open-reading'
import { WorkQueue, type QueueDeps } from './queue'
import { WorkRecords, type StoredJob } from './records'
import { reflectionOf } from './reflect'
import { createProjectRules, type ProjectRules } from './rules'
import { createRunner } from './runner'
import { WorkService } from './service'
import { WorkSettingsStore } from './settings'
import { SourceChanges } from './source-changes'
import { SourceTexts } from './source-texts'
import { Sources, type SourceReader } from './sources'
import { TakenUp } from './taken-up'
import { WorkTasks } from './tasks'
import { withSources } from './told-sources'
import { createWorkTransport } from './transport'
import type { CreateWriter, DocumentJob, MakeDeps, RunTurn } from './types'
import { WorkValues } from './values'
import { settingsOfRun, type WorkAiDeps } from './work-loop'
import { BuildFailed } from './writers/build-failed'
import { WrittenDocuments } from './written'

/** All parts of the work put together (decisions 0287 and 0301). No Electron here */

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
  reviser: Reviser
  sourceReader: SourceReader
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
  /** Tabs that show a document now, without windows of their own */
  openTabs(): readonly OpenTab[]
  /** Shows the changed places of a document in the project's tab */
  showChanges(projectId: ProjectId, path: string): void
  /** The lines above the open documents are other ones now */
  noticesChanged(): void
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
  /** The lines above open documents the work changes */
  readonly notices: WorkNotices
  private readonly board: WorkBoard
  private readonly queue: WorkQueue
  private readonly conversation: WorkConversation
  private readonly marks: DriveMarks
  private readonly tasks: WorkTasks
  private readonly gone: GoneDocuments
  private readonly bases: Bases
  private readonly sources: Sources
  private loading: Promise<void> | null = null

  constructor(private readonly deps: ProjectWorkDeps) {
    const { bundles, chats, guide, language, log, platform, tools, writeFile } = deps
    const clock = deps.clock ?? CLOCK
    const after = (ms: number, call: () => void) => clock.after(ms, call)
    const rootOf = (projectId: ProjectId) => guide.projectRoot(projectId)
    const dir = join(deps.userData, 'project-work')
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
      records: new WorkRecords({ dir, writeFile, log }),
      ...{ platform, newId, log },
      now: () => clock.now(),
      changed: (projectId) => {
        this.tidy(projectId)
        this.tabsChanged()
        deps.changed(projectId)
      },
      happened: (event) => {
        this.notices.happened(event)
        this.tabsChanged()
        happenings.happened(event)
        deps.happened?.(event)
      },
    })
    this.tasks = new WorkTasks(this.board)
    this.gone = new GoneDocuments({
      ...{ board: this.board, guide, log, after },
      stop: (projectId, id) => this.queue.stop({ why: 'gone' }, { projectId, id }),
    })
    this.notices = new WorkNotices({
      ...{ board: this.board, guide },
      tabs: deps.openTabs,
      keptBy: (id) => this.queue.keptBy(id),
      stop: (projectId, id) => this.queue.stop({ why: 'person' }, { projectId, id }),
      check: deps.showChanges,
    })
    const texts = new SourceTexts({ dir, writeFile, log })
    const reader = deps.sourceReader
    this.sources = new Sources({
      ...{ texts, reader },
      ...{ platform, rootOf, after, log },
      isDriveFile: (path) => this.isDriveFile(path),
      changed: deps.changed,
    })
    const isVisible = async (projectId: ProjectId, path: string) =>
      (await guide.aiVisibility(projectId))?.isVisible(path) ?? false
    const changes = new SourceChanges({
      ...{ sources: this.sources, texts, reader, rootOf, isVisible },
    })
    const mayChange = (root: string, path: string, how: 'edit' | 'copy') =>
      bundles().revisions.mayChange(root, path, how)
    // `job` is as it was when its run began; a rename since is on the board
    const pathNow = ({ projectId, id, base }: DocumentJob) =>
      this.board.find(projectId, id)?.job.base ?? base
    this.bases = new Bases({
      ...{ dir, writeFile, rootOf, mayChange, isVisible, pathNow, after, log },
      reviser: deps.reviser,
    })
    const written = new WrittenDocuments({
      ...{ board: this.board, marks: this.marks, sources: this.sources, guide, bundles, log },
      documentWritten: deps.documentWritten,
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
      run: withSources(
        createRunner({
          ...ai,
          openReading,
          siblings: (job) => this.siblingsOf(job),
          writers: withAll(deps.writers),
          make: deps.make,
          baseOf: this.bases.baseOf,
          stillMay: this.bases.stillMay,
          reviser: deps.reviser,
        }),
        {
          ...{ sources: this.sources, changes, rootOf, log },
          noteGiven: (id, paths) => this.noteGiven(id, paths),
          markDrive: (id) => this.tasks.markDrive(id),
        },
      ),
      ...createLanding({
        guide,
        placer: deps.placer,
        landed: (job, path) => written.made(job, path),
      }),
      heldBy: (projectId, path) => bundles().revisions.heldBy(projectId, path),
      apply: createApply({
        revisions: () => bundles().revisions,
        baseOf: (job) => this.bases.kept(job),
        pathNow: ({ projectId, id }) => this.board.find(projectId, id)?.job.base ?? null,
        after,
        holdsDrive: (job) => written.holdsDrive(job),
        markDrive: (projectId, path) =>
          this.marks.markDocument(join(rootOf(projectId)!, ...path.split('/'))),
        landed: (job, path, isWritten) => written.changed(job, path, isWritten),
      }),
      connectionOf: (picked) => connectionOf(deps.ai(), picked),
      lostTo: (picked) => lostTo(deps.ai(), picked),
      memory: deps.memory,
      settings: (projectId) => settings.of(projectId),
      ...{ clock, log },
    })
    this.rules = createProjectRules({
      ...{ guide, newId },
      state: bundles().state,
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
        bundles: bundles(),
        isTrusted: (projectId) => guide.trustState(projectId) === 'use',
        ...{ language, newId },
      }),
      request: {
        formats: new Set(Object.keys(deps.writers) as WorkFormat[]),
        ...{ mayChange, newId, platform },
      },
      sources: this.sources,
      reflection: (...about) => reflectionOf({ changes, newId, language }, ...about),
      takenUp: new TakenUp({ board: this.board, bundles, log }),
      toMade: (projectId, path) => bundles().setRoles(projectId, [{ path, role: 'made' }]),
      ai: deps.ai,
      windowHoldsDrive: deps.windowHoldsDrive,
      log,
    })
  }

  /** What this PC kept of the work. Nothing starts from it; every request waits for it */
  load(): Promise<void> {
    return (this.loading ??= Promise.all([this.marks.load(), this.queue.load()]).then(
      () => void this.sweep(),
      (error: unknown) => this.deps.log('[work] the work of before could not be read', error),
    ))
  }

  /** What an earlier run of the app left of work that is over by now */
  private async sweep(): Promise<void> {
    for (const projectId of await this.bases.projects()) {
      // nobody can say what a record that was not read still needs
      if (this.board.isLocked(projectId)) continue
      const isOpen = (id: string) => this.isOpen(projectId, id)
      await this.bases.sweep(projectId, isOpen)
      await this.sources.sweep(projectId, isOpen)
    }
  }

  /** What was kept for work that is over or was taken off goes */
  private tidy(projectId: ProjectId): void {
    const isOpen = (id: string) => this.isOpen(projectId, id)
    void this.bases.tidy(projectId, isOpen)
    // nobody can say what a record that was not read still needs
    if (!this.board.isLocked(projectId)) void this.sources.sweep(projectId, isOpen)
  }

  /** The work is not over, and was not taken off for good */
  private isOpen(projectId: ProjectId, id: string): boolean {
    return this.board
      .entries()
      .some((one) => one.projectId === projectId && one.job.id === id && !isDone(one.job))
  }

  // ────────────────────────── for the project guide ──────────────────────────

  /** The documents handed over, as they stand now */
  async now(projectId: ProjectId): Promise<HandedDocument[]> {
    await this.load()
    return this.queue
      .snapshot(projectId)
      .documents.map(({ name, state, how, base }) => ({ name, state, how, base }))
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

  /** The person checked the changes of a document, whether they opened it or not */
  async confirmed(projectId: ProjectId, path: string): Promise<void> {
    await this.load()
    await this.board.seen(projectId, path)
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
    // also of projects in which no work is left
    for (const { id, relPath } of this.deps.bundles().roles.holdersOf(newPath)) {
      const from = guide.documentRelativePath(id, oldPath)
      if (from) await this.sources.moved(id, from, relPath)
    }
  }

  /** Files may have been deleted, renamed or moved outside the app */
  async filesChanged(): Promise<void> {
    await this.load()
    this.gone.look()
  }

  /**
   * A document may be free for its changes: one was saved or closed, or an AI in a window is
   * done. It may be told more often than that
   */
  documentFreed(): void {
    this.queue.documentFreed()
  }

  /** The project's tab read its documents */
  documentsRead(projectId: ProjectId, folder: ReadFolder): Promise<void> {
    return this.sources.look(projectId, folder)
  }

  /** The app is about to align a document, or to take that back (see `Sources.aligning`) */
  aligning(projectId: ProjectId, path: string): Promise<() => Promise<void>> {
    return this.sources.aligning(projectId, path)
  }

  /** Tabs were opened or closed, or the work in them is another now */
  tabsChanged(): void {
    if (this.notices.update()) this.deps.noticesChanged()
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
    await this.sources.forget(projectId)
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
    return Promise.all([this.queue.close(), this.rules.close()]).then(() => this.sources.idle())
  }

  // ────────────────────────── a document ──────────────────────────

  private siblingsOf({ projectId, id }: DocumentJob) {
    const order = this.board.find(projectId, id)?.order
    const others = new Set(order?.jobs.filter((job) => job.id !== id).map((job) => job.id))
    return this.queue.snapshot(projectId).documents.filter((document) => others.has(document.id))
  }
}

const isDone = ({ state }: StoredJob): boolean => state.kind === 'done'

/** A request for a format without a writer is refused; a record of a newer app may still hold one */
function withAll(
  writers: Partial<Record<WorkFormat, CreateWriter>>,
): Record<WorkFormat, CreateWriter> {
  const none: CreateWriter = () => {
    throw new BuildFailed('this format cannot be made')
  }
  return { ...{ hwpx: none, hwp: none, docx: none, xlsx: none, pptx: none, md: none }, ...writers }
}
