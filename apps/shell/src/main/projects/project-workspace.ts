import { basename } from 'node:path'
import { isValidProjectId, type ProjectId } from '@genoffice/project-store'
import {
  PROJECT_BUNDLE_EVENTS,
  type BundleDone,
  type ShownView,
  type WorkspaceView,
} from '@genoffice/project-store/bundle-api'
import { canonicalPath, relativeInside } from './paths'

/**
 * Opening a project's tab, from wherever in the app: home, an editor's project
 * picker, a remembered split. Electron stays outside; tabs and sending arrive
 * as functions.
 *
 * A request may name the view to show (`onShowView`). The page has no way to
 * say that it subscribed, so its first request for the project (`open` of the
 * bundle bridge) stands for that: until then a view waits here, the latest only.
 */

export interface ProjectWorkspaceDeps {
  guide: {
    /** null: not in the project list */
    projectRoot(id: ProjectId): string | null
    getProject(id: ProjectId): Promise<{ name: string } | null>
  }
  /** opens or focuses the project's tab; its page's webContents id, or null without a page */
  openTab(projectId: ProjectId, title: string): number | null
  /** the projects that have a tab now */
  tabs(): readonly ProjectId[]
  setTitle(projectId: ProjectId, title: string): void
  /** sends one event; false when the page is gone */
  send(target: number, channel: string, payload: unknown): boolean
}

export interface ProjectWorkspace {
  /**
   * Opens or focuses the project's tab and has it show `view`. `missing` (and no
   * tab) when the project is not in the list; one whose folder is gone opens and
   * says so itself.
   */
  open(projectId: ProjectId, view?: WorkspaceView | ShownView): BundleDone
  /** Opens or focuses the project's tab; its page's webContents id, or null as `open` */
  openPage(projectId: ProjectId): number | null
  /** the tab's page asked for its project: from now on it hears `onShowView` */
  listens(sender: number): void
  /** the page loads again: what waits for it stays */
  reset(sender: number): void
  /** the page is gone */
  forget(sender: number): void
  /** reads the name of one project, or of every one with a tab, into the tab's title */
  refreshTitles(projectId?: ProjectId): Promise<void>
}

export function createProjectWorkspace(deps: ProjectWorkspaceDeps): ProjectWorkspace {
  const listening = new Set<number>()
  const waiting = new Map<number, { projectId: ProjectId } & ShownView>()

  const show = (target: number, event: { projectId: ProjectId } & ShownView): void => {
    if (!listening.has(target)) {
      waiting.set(target, event)
      return
    }
    if (!deps.send(target, PROJECT_BUNDLE_EVENTS.onShowView, event)) forget(target)
  }

  const reset = (sender: number): void => {
    listening.delete(sender)
  }

  const forget = (sender: number): void => {
    reset(sender)
    waiting.delete(sender)
  }

  const refreshTitles = async (projectId?: ProjectId): Promise<void> => {
    for (const id of deps.tabs()) {
      if (projectId !== undefined && id !== projectId) continue
      try {
        const project = await deps.guide.getProject(id)
        if (project) deps.setTitle(id, project.name)
      } catch {
        // the tab keeps the title it has
      }
    }
  }

  const openPage = (projectId: ProjectId): number | null => {
    const root = isValidProjectId(projectId) ? deps.guide.projectRoot(projectId) : null
    if (!root) return null
    // the name is in the folder, which may answer slowly: the tab does not wait for it
    const target = deps.openTab(projectId, basename(root))
    void refreshTitles(projectId)
    return target
  }

  return {
    openPage,
    open(projectId, view) {
      const target = openPage(projectId)
      if (target === null) return { status: 'missing' }
      if (view) show(target, { projectId, ...(typeof view === 'string' ? { view } : view) })
      return { status: 'ok' }
    },
    listens(sender) {
      listening.add(sender)
      const event = waiting.get(sender)
      if (!event) return
      waiting.delete(sender)
      show(sender, event)
    },
    reset,
    forget,
    refreshTitles,
  }
}

/** `path` is a file somewhere below the project folder, links resolved */
export function isInProjectFolder(
  root: string | null,
  path: string,
  platform: NodeJS.Platform = process.platform,
): boolean {
  return (
    root !== null && relativeInside(canonicalPath(root), canonicalPath(path), platform) !== null
  )
}
