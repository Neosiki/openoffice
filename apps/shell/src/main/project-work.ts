/**
 * The shell's side of the work handed to the AI in a project (decision 0287, stage 2): what it
 * needs to know of windows, settings, the converters and Google Drive, and the events of the
 * app it has to hear. What is written when, and what may go where, is decided in
 * `projects/work/`.
 */
import { mkdtemp, rm } from 'node:fs/promises'
import { statSync } from 'node:fs'
import { freemem, tmpdir, totalmem } from 'node:os'
import { join } from 'node:path'
import { app, BrowserWindow, dialog, ipcMain, type WebContents } from 'electron'
import type { AiSettings } from '@genoffice/ai-provider'
import { sharedSubscriptionStatuses } from '@genoffice/ai-provider/subscription'
import { aiFeaturesOn } from '@genoffice/electron-utils/app-choice'
import type { Lang } from '@genoffice/i18n'
import type { ProjectChatRef, ProjectId } from '@genoffice/project-store'
import { runAiTurn } from '../../../docs/src/main/ai-turn'
import { onAiChanged } from '../../../docs/src/main/ai-changes'
import { AI_RUN_TEXTS, hwpCopy } from '../../../docs/src/main/docs-main'
import { atomicWriteFile } from './atomic-write'
import { detachedFilePaths, detachedWindows, findDetachedTabByPath } from './detached-windows'
import type { DriveService } from './drive/drive-ipc'
import type { KbRunScopes, ScopeOwner } from './knowledge-base'
import type { CliRunner } from './mcp/cli-runner'
import type { BundleService } from './projects/bundle/service'
import type { ProjectChatStore } from './projects/chat-store'
import type { HandedDocument } from './projects/overview'
import type { NewDocumentPlacer } from './projects/new-documents'
import type { CachedFileLister, CloudOnlyResolver } from './projects/project-files'
import type { ProjectGuide } from './projects/project-guide'
import type { ProjectIpcController, ProjectWindow } from './projects/project-ipc'
import type { ProjectFolderTools } from './projects/project-tools'
import { installWorkClosing } from './projects/work/ask-before-closing'
import { createAttention, createStayAwake } from './projects/work/attention'
import { ProjectWork } from './projects/work'
import { registerProjectWorkIpc, type WorkIpcController } from './projects/work/ipc'
import { keepPcAwake, showSystemNotice } from './projects/work/system-signs'
import { createSlidesWriter } from './projects/work/writers/slides'
import { createTextWriter } from './projects/work/writers/text'
import { createWorkbookWriter } from './projects/work/writers/workbook'
import type { TabManager } from './tab-manager'
import { settingsWith } from '../shared/project-ai-pick'

export interface ShellWorkDeps {
  settingsPath(): string
  aiSettingsPath(): string
  readAiSettings(): AiSettings
  projects(): {
    guide: ProjectGuide
    chats: ProjectChatStore
    tools: ProjectFolderTools
    scopes: KbRunScopes
  }
  projectIpc(): ProjectIpcController | null
  bundles(): BundleService
  placer: NewDocumentPlacer
  files: CachedFileLister
  resolveCloudOnly: CloudOnlyResolver
  cli(): CliRunner
  docxFromMarkdown(markdown: string, signal: AbortSignal): Promise<Uint8Array>
  /** a file is new in a project: the recent list and the search index follow */
  documentWritten(path: string): void
  drive(): DriveService | null
  tabs(): TabManager | null
  shellWindow(): BrowserWindow | null
  revealShell(): void
  contentsOf(id: number): WebContents | null
  windowOf(sender: number): ProjectWindow | null
  openTab(projectId: ProjectId): number | null
  track(contents: WebContents): void
  send(target: number, channel: string, payload: unknown): boolean
  quitIsOff(): void
  language(): Lang
}

const MB = 1024 * 1024
const log = (message: string, error?: unknown): void => console.warn(message, error ?? '')

/** What programs can still get. A Mac counts pages it would give back at once as taken */
export function freeMemoryMB(platform = process.platform): number {
  if (platform !== 'darwin') return freemem() / MB
  const { free, fileBacked, purgeable } = process.getSystemMemoryInfo()
  return (free + fileBacked + purgeable) / 1024
}

/** A new folder for `make`. A converter that was just ended may hold it for a moment longer */
async function withTempDir<T>(make: (dir: string) => Promise<T>): Promise<T> {
  const dir = await mkdtemp(join(tmpdir(), 'ieumoffice-work-'))
  try {
    return await make(dir)
  } finally {
    await rm(dir, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 }).catch(
      (error: unknown) => log('[work] a temporary folder is left', error),
    )
  }
}

/** One after another, whoever asks */
function createAlone(): <T>(make: () => Promise<T>) => Promise<T> {
  let last: Promise<unknown> = Promise.resolve()
  return (make) => {
    const turn = last.then(make, make)
    last = turn.catch(() => undefined)
    return turn
  }
}

/** The AI settings are asked for with every step of the work: the file is read when it is another one */
function createSettingsReader(path: () => string, read: () => AiSettings): () => AiSettings {
  let last: { version: string; settings: AiSettings } | null = null
  return () => {
    let version: string
    try {
      const { ino, mtimeNs, size } = statSync(path(), { bigint: true })
      version = `${ino} ${mtimeNs} ${size}`
    } catch {
      return read()
    }
    if (last?.version !== version) last = { version, settings: read() }
    return last.settings
  }
}

export class ShellProjectWork {
  private made: ProjectWork | null = null
  private ipc: WorkIpcController | null = null
  private isStarted = false
  private isClosed = false
  private stopHearing = (): void => {}
  private readonly aiSettings: () => AiSettings
  private readonly attention: ReturnType<typeof createAttention>
  private readonly awake: ReturnType<typeof createStayAwake>

  constructor(private readonly deps: ShellWorkDeps) {
    this.aiSettings = createSettingsReader(deps.aiSettingsPath, deps.readAiSettings)
    const settings = (projectId: ProjectId) => this.work.service.settingsOf(projectId)
    this.attention = createAttention({
      isInFront: () => BrowserWindow.getFocusedWindow() !== null,
      lookedAt: () => (deps.shellWindow()?.isFocused() ? (deps.tabs()?.shownProjects() ?? []) : []),
      mark: (projectId, isOn) => deps.tabs()?.markProject(projectId, isOn),
      settings,
      projectName: async (projectId) =>
        (await deps.projects().guide.getProject(projectId))?.name ?? null,
      documentName: (projectId, id) => this.work.documentName(projectId, id),
      notify: showSystemNotice,
      show: (projectId, view, id) => this.ipc?.show(projectId, view, id),
      lang: deps.language,
      log,
    })
    this.awake = createStayAwake({
      writing: () => this.work.writing(),
      settings,
      keepAwake: keepPcAwake,
    })
  }

  /** Made on first use: it needs the final app data folder */
  get work(): ProjectWork {
    return (this.made ??= this.make())
  }

  private make(): ProjectWork {
    const { deps } = this
    const { guide, chats, tools } = deps.projects()
    return new ProjectWork({
      ...{ guide, chats, tools, log },
      userData: app.getPath('userData'),
      settingsPath: deps.settingsPath(),
      platform: process.platform,
      writeFile: atomicWriteFile,
      bundles: deps.bundles,
      placer: deps.placer,
      listFiles: deps.files,
      resolveCloudOnly: deps.resolveCloudOnly,
      runTurn: runAiTurn,
      texts: AI_RUN_TEXTS,
      ai: () => ({
        settings: this.aiSettings(),
        statuses: sharedSubscriptionStatuses(),
        isOn: aiFeaturesOn(),
      }),
      writers: {
        md: createTextWriter('md'),
        docx: createTextWriter('docx'),
        hwpx: createTextWriter('hwpx'),
        hwp: createTextWriter('hwp'),
        xlsx: createWorkbookWriter,
        pptx: createSlidesWriter,
      },
      make: {
        cli: { run: (args, options) => deps.cli().run(args, options) },
        docxFromMarkdown: deps.docxFromMarkdown,
        // the Word bytes only carry what was written in Markdown
        hangulFromDocx: async (docx, format, signal) =>
          (await hwpCopy.convert(docx, format, 'hangul', signal)).bytes,
        withTempDir,
        alone: createAlone(),
      },
      memory: () => ({ freeMB: freeMemoryMB(), totalMB: totalmem() / MB }),
      language: deps.language,
      isAnswering: (ref) => deps.projectIpc()?.isAnswering(ref) ?? false,
      chatsChanged: (projectId) => deps.projectIpc()?.chatsChanged(projectId),
      instructionsChanged: (projectId) => deps.projectIpc()?.instructionsChanged(projectId),
      changed: (projectId) => {
        this.ipc?.changed(projectId)
        this.awake.check()
      },
      happened: (event) => this.attention.happened(event),
      documentWritten: (path) => {
        deps.files.invalidate()
        deps.documentWritten(path)
      },
      isDriveCopy: (path) => deps.drive()?.isDriveCopy(path) ?? false,
      windowHoldsDrive: (window) => deps.drive()?.holdsMaterials(window) ?? false,
      markWindow: (window) => {
        const contents = deps.contentsOf(window)
        if (contents) deps.drive()?.mark(contents)
      },
    })
  }

  registerIpc(): void {
    const { deps } = this
    this.ipc = registerProjectWorkIpc({
      work: () => this.work,
      handle: (channel, handler) =>
        ipcMain.handle(channel, (event, args: unknown) => {
          deps.track(event.sender)
          return handler(event.sender.id, args)
        }),
      windowOf: deps.windowOf,
      send: deps.send,
      scopes: () => deps.projects().scopes,
      openTab: deps.openTab,
    })
  }

  /** Once the app is ready: what was handed over before is shown as stopped, nothing begins */
  start(): void {
    this.isStarted = true
    const { deps } = this
    void this.work.load().then(() => this.tabsChanged())
    this.stopHearing = onAiChanged(() => {
      if (!this.isClosed) this.work.connectionsChanged()
    })
    installWorkClosing({
      remaining: () => this.remaining(),
      stopForClosing: () => this.work.stopForClosing(),
      windows: () => [deps.shellWindow(), ...detachedWindows()],
      ask: async (parent, options) => {
        const { response } = parent
          ? await dialog.showMessageBox(parent, options)
          : await dialog.showMessageBox(options)
        return response
      },
      lang: deps.language,
      reveal: deps.revealShell,
      quit: () => app.quit(),
      quitIsOff: deps.quitIsOff,
    })
  }

  // ────────────────────────── what the parts around it ask ──────────────────────────

  now(projectId: ProjectId): Promise<HandedDocument[]> {
    return this.work.now(projectId)
  }

  isFromDrive(path: string): boolean {
    return this.work.isFromDrive(path)
  }

  /** Holds at once; written to disk behind it */
  markFromDrive(path: string): void {
    void this.work.markFromDrive(path)
  }

  taskHoldsDrive(taskId: string): boolean {
    return this.work.taskHoldsDrive(taskId)
  }

  noteGiven(owner: ScopeOwner, paths: readonly string[]): Promise<void> {
    return this.work.noteGiven(owner, paths)
  }

  /** What the conversation in the project's tab asks with */
  talkSettings(projectId: ProjectId): AiSettings {
    return settingsWith(this.deps.readAiSettings(), this.work.service.settingsOf(projectId).talkAi)
  }

  remaining(): number {
    return this.made?.remaining() ?? 0
  }

  // ────────────────────────── what happens in the app ──────────────────────────

  /** A tab was opened, closed or came to the front, or a window of its own did */
  tabsChanged(): void {
    this.looked()
    if (!this.isStarted || this.isClosed) return
    const { deps, work } = this
    const tabs = deps.tabs()
    const open = [
      ...(tabs?.list() ?? []).flatMap(({ id, filePath }) =>
        filePath && !tabs!.isTabUnloaded(id) ? [filePath] : [],
      ),
      ...detachedFilePaths(),
    ]
    void work.shown(open).catch((error: unknown) => log('[work] an opened document', error))
    void work.load().then(() => {
      for (const path of open) {
        if (!work.isFromDrive(path)) continue
        const windows = [
          ...(deps.tabs()?.webContentsIdsShowing(path) ?? []),
          findDetachedTabByPath(path)?.webContents.id,
        ]
        for (const window of windows) {
          const contents = window === undefined ? null : deps.contentsOf(window)
          // what it holds stays Drive content when it is saved under another name
          if (contents) deps.drive()?.mark(contents)
        }
      }
    })
  }

  /** Another tab is shown, or the shell window got the focus */
  looked(): void {
    if (!this.isStarted) return
    this.attention.looked()
    this.filesChanged()
  }

  /** Files may be gone: the person deleted some, or comes back from another program */
  filesChanged(): void {
    if (this.isStarted && !this.isClosed) void this.work.filesChanged()
  }

  moved(oldPath: string, newPath: string): void {
    void this.work
      .moved(oldPath, newPath)
      .catch((error: unknown) => log('[work] a rename could not be followed', error))
  }

  runEnded(): void {
    this.made?.runEnded()
  }

  /** The documents of a project or its shared content were read anew */
  sharedChanged(projectId: ProjectId): void {
    this.made?.sharedChanged(projectId)
    this.filesChanged()
  }

  projectRemoved(projectId: ProjectId): void {
    void this.work
      .removed(projectId)
      .catch((error: unknown) => log('[work] a project could not be forgotten', error))
  }

  firstChat(projectId: ProjectId): Promise<ProjectId | null> {
    return this.work.load().then(() => this.work.service.firstChat(projectId))
  }

  chatWritten(window: number, ref: ProjectChatRef): Promise<void> {
    return this.work.chatWritten(window, ref)
  }

  chatShown(window: number, ref: ProjectChatRef): void {
    this.work.chatShown(window, ref)
  }

  aiOff(): void {
    void this.made?.aiOff()
  }

  /** The window closed, or loads its page anew */
  forget(sender: number): void {
    this.ipc?.forget(sender)
  }

  /** The app ends: every program of the work is told to end before this returns */
  close(): void {
    this.isClosed = true
    this.stopHearing()
    this.awake.end()
    void this.made?.close()
  }
}
