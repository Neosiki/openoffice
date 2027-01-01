/**
 * The shell's side of the projects' linked documents (decision 0287): what the service needs
 * to know of tabs, detached windows, recovery copies, the search index and the records of made
 * documents, and the events of the app it has to hear. What the documents hold and what may be
 * changed is decided in `projects/bundle/`.
 */
import { randomBytes } from 'node:crypto'
import { statSync } from 'node:fs'
import { join } from 'node:path'
import { app, dialog, ipcMain, type BrowserWindow, type WebContents } from 'electron'
import {
  RECOVERY_EDITOR_KINDS,
  withRecentFileDialogPolicy,
  withoutUnsavedFiles,
  fileHasUnsavedChanges,
} from '@genoffice/electron-utils'
import { aiRunningIn, onAiJobsChanged } from '@genoffice/electron-utils/ai-activity'
import { writeJsonAtomic } from '@genoffice/electron-utils/atomic-write'
import { onDocumentWritten } from '@genoffice/electron-utils/document-saved'
import type { Lang } from '@genoffice/i18n'
import type { ProjectId } from '@genoffice/project-store'
import type { BundleDone, WorkspaceView } from '@genoffice/project-store/bundle-api'
import { hwpMemoModalOpen } from '../../../hwp/src/main/hwp-main'
import { readProjectsSettings } from './app-settings'
import { atomicWriteFile } from './atomic-write'
import { detachedFilePaths, findDetachedTabByPath } from './detached-windows'
import type { DocumentLink } from './document-links'
import { documentLinks } from './document-links-shell'
import type { FileIndexStore } from './file-index/store'
import type { KbRunScopes } from './knowledge-base'
import type { OpenState } from './projects/bundle/aligner'
import type { BundleGuide } from './projects/bundle/documents'
import { registerProjectBundleIpc, type BundleIpcController } from './projects/bundle/ipc'
import { OnSave, type ShownDocument } from './projects/bundle/on-save'
import { readerOver } from './projects/bundle/reader'
import { reviserOver, type Reviser } from './projects/bundle/revise/reviser'
import type { RunSheet } from './projects/bundle/revise/sheet-ops'
import { createBundleService, type BundleService, type ReadFolder } from './projects/bundle/service'
import { STATE_FILE } from './projects/bundle/state'
import { WorkerPool } from './projects/bundle/worker-pool'
import bundleWorkerPath from './projects/bundle/worker?modulePath'
import type { CachedFileLister, CloudOnlyResolver } from './projects/project-files'
import type { ProjectWindow } from './projects/project-ipc'
import { shellRecoveryStore } from './recovery-shell'
import { SaveNotices, type NoticeSource } from './save-notices'
import { canonicalPath, type TabManager } from './tab-manager'

export interface ProjectBundlesDeps {
  guide(): BundleGuide
  scopes(): Pick<KbRunScopes, 'projectOf'>
  settingsPath(): string
  tabs(): TabManager | null
  files: CachedFileLister
  resolveCloudOnly: CloudOnlyResolver
  /** the search index, null while it cannot be had */
  index(): FileIndexStore | null
  /** a file changed: the index reads it again */
  refreshIndex(): void
  recentFiles(): readonly string[]
  saveFolder(): string
  language(): Lang
  windowOf(sender: number): ProjectWindow | null
  dialogParent(): BrowserWindow | null
  /** the page with the tab strip */
  shellPage(): WebContents | null
  /** opens a document in a tab; whether one shows it now */
  openDocument(path: string): Promise<boolean>
  openWorkspace(projectId: ProjectId, view?: WorkspaceView): BundleDone
  /** a project tab asked for its project */
  listens(sender: number): void
  /** follows the close and the reloads of a page that asked for something */
  track(contents: WebContents): void
  send(target: number, channel: string, payload: unknown): boolean
  alignMarksChanged(path: string): void
  /** something shown of the project, its shared content among it, may be another thing now */
  projectShownAnew?(projectId: ProjectId): void
  /** the person is done with checking what the app changed in a document (folder-relative) */
  changesConfirmed(projectId: ProjectId, path: string): void
  /** a project's tab asked for its documents, and they were read */
  documentsRead(projectId: ProjectId, folder: ReadFolder): void
  /** other shared values go into a document (see `AlignerDeps.aligning`) */
  aligning(projectId: ProjectId, relPath: string): Promise<() => Promise<void>>
  /** the lines above documents an AI changes for its project */
  aiNotices(): NoticeSource
  /** the bundled command, for the formulas, empty cells and rows of workbooks */
  runSheet: RunSheet
  /** an editor that has the file open all the time closes it, for another to take its place */
  letGoOfFile(path: string): void
}

/** The folders of the projects are asked for many times in one reading */
const PROJECTS_KEPT_MS = 1_000
/** Old copies are looked for once the app has started, not while it does */
const CLEAN_UP_AFTER_MS = 10_000

const log = (message: string, error?: unknown): void => console.warn(message, error ?? '')

function isFolder(path: string): boolean {
  try {
    return statSync(path).isDirectory()
  } catch {
    return false
  }
}

export class ProjectBundles {
  private made: { service: BundleService; reviser: Reviser } | null = null
  private ipc: BundleIpcController | null = null
  private listed: { at: number; projects: { id: ProjectId; root: string }[] } | null = null
  private isStarted = false
  private isClosed = false
  private onSave: OnSave | null = null
  private areTabsRead = false
  /** Projects whose tab is in front, or in a pane */
  private inFront: ReadonlySet<string> = new Set()
  private stopHearing = (): void => {}
  /** The lines above documents in which a shared value was changed by hand */
  readonly saveNotices: SaveNotices

  constructor(private readonly deps: ProjectBundlesDeps) {
    this.saveNotices = new SaveNotices({
      // what the person has to decide goes before what is only told
      sources: () => [...(this.onSave ? [this.onSave] : []), deps.aiNotices()],
      tabs: deps.tabs,
      page: deps.shellPage,
    })
  }

  /** Made on first use: it needs the final app data folder */
  get service(): BundleService {
    return (this.made ??= this.make()).service
  }

  /** Changes documents in the threads that read them */
  get reviser(): Reviser {
    return (this.made ??= this.make()).reviser
  }

  private make(): { service: BundleService; reviser: Reviser } {
    const { deps } = this
    const userData = app.getPath('userData')
    const indexedText = (path: string, { mtimeMs, size }: { mtimeMs: number; size: number }) =>
      deps.index()?.textAsOf(path, mtimeMs, size) ?? null
    const guide = deps.guide()
    const threads = new WorkerPool(bundleWorkerPath)
    const reader = readerOver(threads, { indexedText, log })
    const reviser = reviserOver(threads, { log, runSheet: deps.runSheet })
    const service = createBundleService({
      ...{ guide, reader, reviser },
      documentsRead: deps.documentsRead,
      aligning: deps.aligning,
      dataDir: userData,
      statePath: join(userData, STATE_FILE),
      writeState: writeJsonAtomic,
      platform: process.platform,
      now: Date.now,
      newId: () => randomBytes(12).toString('base64url'),
      projects: () => this.projects(),
      files: deps.files,
      filesChanged: () => deps.files.invalidate(),
      fileWritten: (path) => {
        deps.refreshIndex()
        this.onSave?.writtenByApp(path)
      },
      resolveCloudOnly: deps.resolveCloudOnly,
      indexedText,
      sourcesOf: (path) => documentLinks()?.sourcesOf(path) ?? [],
      recentFiles: deps.recentFiles,
      isShown: (path) => (deps.tabs()?.webContentsIdsShowing(path).length ?? 0) > 0,
      areSaved: async (paths) =>
        (await withoutUnsavedFiles(paths, (path) => path)).length === paths.length &&
        !paths.some((path) => this.isHeld(path)),
      openStateOf: (path) => this.openStateOf(path),
      leftoverCopyOf: (path) => this.leftoverCopyOf(path),
      openPathsOf: (path) => this.openPathsOf(path),
      reopenFile: async (path) => (await deps.tabs()?.reopenFile(path)) ?? 'none',
      chooseExportPath: (name) => this.chooseExportPath(name),
      openDocument: deps.openDocument,
      openWorkspace: deps.openWorkspace,
      changesConfirmed: deps.changesConfirmed,
      language: deps.language,
      changed: (projectId) => {
        this.ipc?.changed(projectId)
        void this.onSave?.projectChanged(projectId)
        deps.projectShownAnew?.(projectId)
      },
      log,
      writeFile: (path, bytes, beforeReplace) =>
        atomicWriteFile(path, bytes, async () => {
          await beforeReplace?.()
          deps.letGoOfFile(path)
        }),
    })
    service.onMarksChanged(deps.alignMarksChanged)
    this.onSave = new OnSave({
      platform: process.platform,
      service,
      reader,
      guide,
      changed: () => this.saveNotices.update(),
      log,
    })
    return { service, reviser }
  }

  // ────────────────────────── what the windows say ──────────────────────────

  private projects(): { id: ProjectId; root: string }[] {
    const now = Date.now()
    if (!this.listed || now - this.listed.at >= PROJECTS_KEPT_MS) {
      const { list } = readProjectsSettings(this.deps.settingsPath())
      const projects = list.flatMap(({ id, path }) => (isFolder(path) ? [{ id, root: path }] : []))
      this.listed = { at: now, projects }
    }
    return this.listed.projects
  }

  private openPathsOf(path: string): string[] {
    const wanted = canonicalPath(path)
    const open = [...(this.deps.tabs()?.openFilePaths() ?? []), ...detachedFilePaths()]
    return open.filter((each) => canonicalPath(each) === wanted)
  }

  /** A close question is up, or a memo is being written: its text is in no document yet */
  private isHeld(path: string): boolean {
    const apart = findDetachedTabByPath(path)
    return (
      (this.deps.tabs()?.isFileHeld(path) ?? false) ||
      (apart?.kind === 'hwp' && hwpMemoModalOpen(apart.webContents.id))
    )
  }

  private async openStateOf(path: string): Promise<OpenState> {
    if (this.openPathsOf(path).length === 0) return 'closed'
    // Word's page has to be asked; everything that can be told at once is told after that
    const isUnsaved = await fileHasUnsavedChanges(path)
    if (findDetachedTabByPath(path)) return 'detached'
    if (isUnsaved || this.isHeld(path)) return 'dirty'
    const showing = this.deps.tabs()?.webContentsIdsShowing(path) ?? []
    if (showing.some(aiRunningIn)) return 'busy'
    return showing.length > 0 ? 'clean' : 'closed'
  }

  private leftoverCopyOf(path: string): boolean {
    try {
      const store = shellRecoveryStore()
      const wanted = canonicalPath(path)
      const isOf = ({ filePath }: { filePath: string | null }) =>
        filePath !== null && canonicalPath(filePath) === wanted
      if (store.listCopies().some(isOf)) return true
      // a copy an earlier version left has no path beside it, only a name made of the spelling
      return [path, ...this.openPathsOf(path)].some((filePath) =>
        RECOVERY_EDITOR_KINDS.some((kind) => store.copyInfo({ kind, filePath }) !== null),
      )
    } catch (error) {
      log('[bundle] nobody can say whether a recovery copy waits', error)
      return true
    }
  }

  private async chooseExportPath(name: string): Promise<string | null> {
    const options = withRecentFileDialogPolicy({ defaultPath: join(this.deps.saveFolder(), name) })
    const parent = this.deps.dialogParent()
    const { canceled, filePath } = parent
      ? await dialog.showSaveDialog(parent, options)
      : await dialog.showSaveDialog(options)
    return canceled || !filePath ? null : filePath
  }

  // ────────────────────────── what happens in the app ──────────────────────────

  /** A tab was opened, closed or came to the front, or a window of its own did */
  tabsChanged(): void {
    if (this.areTabsRead || !this.isStarted) return
    this.areTabsRead = true
    // a document that is renamed has its new path in the tabs before `moved` is called
    queueMicrotask(() => {
      this.areTabsRead = false
      if (!this.isClosed) this.projectsShown()
      const shown = this.shownDocuments()
      if (this.isClosed || (!this.made && shown.length === 0)) return
      this.service.freed.shown(shown.filter(({ isLoaded }) => isLoaded))
      this.onSave?.shown(shown)
      this.aiChanged()
    })
  }

  /** An AI began or ended its work in some window */
  aiChanged(): void {
    if (!this.made || this.isClosed) return
    const atWork = this.shownDocuments().filter(({ path, isLoaded }) => {
      if (!isLoaded) return false
      const apart = findDetachedTabByPath(path)
      const windows = this.deps.tabs()?.webContentsIdsShowing(path) ?? []
      return [...windows, ...(apart ? [apart.webContents.id] : [])].some(aiRunningIn)
    })
    this.service.freed.aiAtWorkIn(atWork.map(({ path }) => path))
  }

  /**
   * The shell window got the focus: files may have come or gone meanwhile. A project's page
   * hears of a focus of its own only, and the focus may stay on the tab strip
   */
  looked(): void {
    if (this.isStarted && !this.isClosed) this.projectsShown(true)
  }

  /** The pages of projects that came to the front, or of every one in front, ask again */
  private projectsShown(isEvery = false): void {
    const inFront = new Set(this.deps.tabs()?.shownProjects() ?? [])
    for (const projectId of inFront) {
      if (isEvery || !this.inFront.has(projectId)) this.ipc?.changed(projectId as ProjectId)
    }
    this.inFront = inFront
  }

  private shownDocuments(): ShownDocument[] {
    const tabs = this.deps.tabs()
    const inTabs = (tabs?.list() ?? []).flatMap(({ id, filePath, active }) =>
      filePath
        ? [{ path: filePath, tabId: id, isInFront: active, isLoaded: !tabs!.isTabUnloaded(id) }]
        : [],
    )
    const apart = detachedFilePaths().map((path) => {
      return { path, tabId: null, isInFront: true, isLoaded: true }
    })
    return [...inTabs, ...apart]
  }

  registerIpc(): void {
    this.saveNotices.registerIpc()
    const { deps } = this
    this.ipc = registerProjectBundleIpc({
      service: () => this.service,
      handle: (channel, handler) =>
        ipcMain.handle(channel, (event, args: unknown) => {
          deps.track(event.sender)
          return handler(event.sender.id, args)
        }),
      windowOf: deps.windowOf,
      send: deps.send,
      listens: deps.listens,
      scopes: deps.scopes,
    })
  }

  /** Once the app is ready and the records of made documents can be read */
  start(): void {
    const stopHearingJobs = onAiJobsChanged(() => this.aiChanged())
    const stopHearingSaves = onDocumentWritten(async ({ path, webContentsId, auto }) => {
      const tabId = this.deps.tabs()?.tabIdForWebContents(webContentsId) ?? null
      // it may join a project with this save
      await this.service.documentSaved(path)
      this.onSave?.written({ path, tabId, auto })
    })
    this.stopHearing = () => {
      stopHearingJobs()
      stopHearingSaves()
    }
    this.isStarted = true
    this.tabsChanged()
    const links = documentLinks()
    // a rename writes the same records under other paths: those were seen
    const keyOf = ({ createdAt, sources }: DocumentLink) => `${createdAt} ${sources.length}`
    const seen = new Set(links?.links().map(keyOf))
    links?.onChange(() => {
      for (const link of links.links()) {
        if (seen.has(keyOf(link))) continue
        seen.add(keyOf(link))
        void this.service.documentMade(link.derived, link.sources)
      }
    })
    setTimeout(() => {
      if (!this.isClosed) this.service.cleanUp().catch((error) => log('[bundle] cleaning', error))
    }, CLEAN_UP_AFTER_MS).unref()
  }

  /** A file or a folder has another path: once for a folder, not for each file in it */
  moved(oldPath: string, newPath: string): void {
    this.onSave?.moved(oldPath, newPath)
    void this.service.moved(oldPath, newPath)
  }

  /** The list of the projects, or where one of them is, changed */
  projectsChanged(): void {
    this.listed = null
  }

  /** The name of a project, or what an AI may see of it, changed */
  projectChanged(projectId: ProjectId): void {
    this.made?.service.projectChanged(projectId)
  }

  /** The window closed, or loads its page anew */
  forget(sender: number): void {
    this.ipc?.forget(sender)
  }

  close(): void {
    this.isClosed = true
    this.stopHearing()
    this.onSave?.close()
    this.made?.service.close()
  }
}
