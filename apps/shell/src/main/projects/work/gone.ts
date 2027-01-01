import { readdir, stat } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import type { ProjectId } from '@genoffice/project-store'
import { PROJECT_FOLDER_NAMES } from '@genoffice/project-store/folder-api'
import type { ProjectGuide } from '../project-guide'
import type { WorkBoard } from './board'
import type { StoredJob } from './records'

/**
 * Documents whose file the person deleted, renamed or moved outside the app. Made ones nobody
 * can open any more, so they would stay new for good; work on one that existed stops.
 */

/**
 * A file that is missing is looked for once more after so long: programs that save and sync
 * take one away for a moment, and a rename inside the app is told after the file has moved
 * (tunable)
 */
export const GONE_LOOK_MS = 2_000

export interface GoneDeps {
  board: Pick<WorkBoard, 'ids' | 'record' | 'leave'>
  guide: Pick<ProjectGuide, 'projectRoot'>
  /** The document this work was to change is gone */
  stop(projectId: ProjectId, id: string): Promise<void>
  /** Calls back once */
  after(ms: number, call: () => void): unknown
  log(message: string, error?: unknown): void
}

const plain = (name: string) => name.normalize('NFC').toLowerCase()

/** false only when the system says that there is no such file */
async function isMissing(path: string): Promise<boolean> {
  try {
    await stat(path)
    return false
  } catch (error) {
    if (!isNotThere(error)) return false
  }
  try {
    // the record spells a name in one way, a disk may do so in another
    const names = await readdir(dirname(path))
    return !names.some((name) => plain(name) === plain(basename(path)))
  } catch (error) {
    return isNotThere(error)
  }
}

const isNotThere = (error: unknown) =>
  ['ENOENT', 'ENOTDIR'].includes((error as NodeJS.ErrnoException)?.code ?? '')

interface Looked {
  id: string
  path: string
  isMade: boolean
}

/** A stopped one is left alone: it hears of it when the person goes on with it */
function lookedAt({ id, how, base, state }: StoredJob): Looked[] {
  if (state.kind === 'done') return [{ id, path: state.path, isMade: true }]
  if (how !== 'edit' || base === undefined || state.kind === 'stopped') return []
  return [{ id, path: base, isMade: false }]
}

export class GoneDocuments {
  private readonly looking = new Set<ProjectId>()

  constructor(private readonly deps: GoneDeps) {}

  /** Looks in the background, once at a time for a project */
  look(): void {
    for (const projectId of this.deps.board.ids()) {
      if (this.looking.has(projectId)) continue
      this.looking.add(projectId)
      void this.lookIn(projectId)
        .catch((error: unknown) => {
          this.deps.log('[work] nobody can say whether a made document is there', error)
        })
        .finally(() => this.looking.delete(projectId))
    }
  }

  private async lookIn(projectId: ProjectId): Promise<void> {
    if ((await this.missing(projectId)).length === 0) return
    await new Promise<void>((resolve) => this.deps.after(GONE_LOOK_MS, resolve))
    const missing = await this.missing(projectId)
    // asked last: a drive that was just pulled out takes the files away first
    if (missing.length === 0 || !(await this.isFolderThere(projectId))) return
    const made = missing.filter(({ isMade }) => isMade).map(({ id }) => id)
    if (made.length > 0) await this.deps.board.leave(projectId, made)
    for (const { id, isMade } of missing) {
      if (!isMade) await this.deps.stop(projectId, id)
    }
  }

  private async missing(projectId: ProjectId): Promise<Looked[]> {
    const root = this.deps.guide.projectRoot(projectId)
    if (root === null) return []
    const missing: Looked[] = []
    const jobs = this.deps.board.record(projectId).orders.flatMap((order) => order.jobs)
    for (const one of jobs.flatMap(lookedAt)) {
      if (await isMissing(join(root, ...one.path.split('/')))) missing.push(one)
    }
    return missing
  }

  /** With what the app keeps in it: the place a drive is mounted at stays as an empty folder */
  private async isFolderThere(projectId: ProjectId): Promise<boolean> {
    const root = this.deps.guide.projectRoot(projectId)
    if (root === null) return false
    return stat(join(root, PROJECT_FOLDER_NAMES.dataDir)).then(
      (at) => at.isDirectory(),
      () => false,
    )
  }
}
