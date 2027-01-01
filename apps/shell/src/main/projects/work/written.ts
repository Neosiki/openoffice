import { join } from 'node:path'
import type { ProjectGuide } from '../project-guide'
import type { BundleService } from '../bundle/service'
import type { WorkBoard } from './board'
import type { DriveMarks } from './drive-marks'
import type { Sources } from './sources'
import type { DocumentJob } from './types'

/**
 * What the project keeps of a document once the work wrote it: that it is one the person makes,
 * what it was written from, and that Drive content is in it. All of it may be done again after
 * a crash.
 */

export interface WrittenDeps {
  board: Pick<WorkBoard, 'find' | 'holdsDrive'>
  marks: Pick<DriveMarks, 'markDocument'>
  sources: Pick<Sources, 'landed'>
  guide: Pick<ProjectGuide, 'projectRoot' | 'documentRelativePath'>
  bundles(): Pick<BundleService, 'documentMade' | 'documentChanged'>
  /** A file was written into a project: the recent files, the index and the lists follow */
  documentWritten(path: string): void
  log(message: string, error?: unknown): void
}

export class WrittenDocuments {
  constructor(private readonly deps: WrittenDeps) {}

  /** A new file. The mark comes first: without it the file could go where it must not */
  async made(job: DocumentJob, path: string): Promise<void> {
    const { bundles, documentWritten, guide, marks, sources } = this.deps
    const { projectId, base, how } = job
    if (this.holdsDrive(job)) await marks.markDocument(path)
    await this.guarded(async () => {
      documentWritten(path)
      const root = guide.projectRoot(projectId)
      const relPath = guide.documentRelativePath(projectId, path)
      if (root === null || relPath === null) return
      const copied = how === 'copy' && base !== undefined ? [base] : []
      const files = this.readFor(job, copied).map((source) => join(root, ...source.split('/')))
      await bundles().documentMade(path, files, true)
      // the pattern of a copy is about another occasion: that it changed says nothing of the copy
      await sources.landed(job, relPath, { without: copied, isNew: true })
    })
  }

  /** A document that existed. `isWritten`: something in it is different now */
  async changed(job: DocumentJob, relPath: string, isWritten: boolean): Promise<void> {
    const { bundles, documentWritten, guide, sources } = this.deps
    const { projectId } = job
    await this.guarded(async () => {
      const root = guide.projectRoot(projectId)
      if (isWritten && root !== null) documentWritten(join(root, ...relPath.split('/')))
      await bundles().documentChanged(projectId, relPath, this.readFor(job, []))
      await sources.landed(job, relPath, { without: [], isNew: false })
    })
  }

  holdsDrive({ projectId, id }: DocumentJob): boolean {
    const entry = this.deps.board.find(projectId, id)
    return entry !== null && this.deps.board.holdsDrive(entry)
  }

  private readFor({ projectId, id, from }: DocumentJob, more: readonly string[]): string[] {
    const read = this.deps.board.find(projectId, id)?.job.read ?? []
    return [...new Set([...from, ...read, ...more])]
  }

  private async guarded(keep: () => Promise<void>): Promise<void> {
    try {
      await keep()
    } catch (error) {
      this.deps.log('[work] the project did not take a written document in', error)
    }
  }
}
