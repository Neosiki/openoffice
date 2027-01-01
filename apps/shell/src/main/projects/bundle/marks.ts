import type { AlignMark } from '@genoffice/project-store/align-marks'
import type { ProjectId } from '@genoffice/project-store'
import { canonicalPath, relativeInside } from '../paths'
import type { AlignerDeps } from './aligner'
import type { StoredRun, TakenBack } from './copy-records'
import type { CopyStore } from './copies'
import { pathOnDisk } from './standing'

/**
 * The changed places of a document that nobody confirmed, for the yellow marks of its editor.
 * An editor knows the path of its document only, and a project folder may lie in another one:
 * every project that holds the document counts.
 */

export type MarksDeps = Pick<AlignerDeps, 'platform' | 'projects' | 'isCloudOnly' | 'log'> & {
  reader: Pick<AlignerDeps['reader'], 'hashOf'>
}

export interface DocumentRecords {
  /** Where the document is; null when it is gone or was renamed outside the app */
  path: string | null
  /** Newest first */
  runs: StoredRun[]
  takenBack: TakenBack | null
}

export class AlignMarks {
  private readonly listeners = new Set<(path: string) => void>()

  constructor(
    private readonly deps: MarksDeps,
    private readonly copies: CopyStore,
  ) {}

  onChanged(listener: (path: string) => void): () => void {
    this.listeners.add(listener)
    return () => void this.listeners.delete(listener)
  }

  changed(path: string): void {
    for (const listener of this.listeners) {
      try {
        listener(path)
      } catch (error) {
        this.deps.log('[bundle] a window did not take the changed places', error)
      }
    }
  }

  async of(path: string): Promise<AlignMark[]> {
    const marks: AlignMark[] = []
    for (const { projectId, root, relPath } of this.holdersOf(path)) {
      if (await this.copies.isUnsettled(projectId, relPath)) {
        await this.recordsOf(projectId, root, relPath)
      }
      const runs = await this.copies.runsOf(projectId, relPath)
      marks.push(...runs.flatMap(({ places }) => places.flatMap(({ mark }) => mark ?? [])))
    }
    return marks
  }

  /** The projects a document lies in, and its path in each */
  holdersOf(path: string): { projectId: ProjectId; root: string; relPath: string }[] {
    const real = canonicalPath(path)
    return this.deps.projects().flatMap(({ id, root }) => {
      const relPath = relativeInside(root, real, this.deps.platform)
      return relPath === null ? [] : [{ projectId: id, root, relPath }]
    })
  }

  /** The records of a document, after what a crash cut off is settled by what it holds now */
  async recordsOf(projectId: ProjectId, root: string, relPath: string): Promise<DocumentRecords> {
    const path = await pathOnDisk(root, relPath)
    // reading a file that is not on this PC would download it
    const isHere = path !== null && !(await this.deps.isCloudOnly(path))
    const hash = isHere ? await this.deps.reader.hashOf(path) : null
    await this.copies.settle(projectId, relPath, hash)
    return {
      path,
      runs: await this.copies.runsOf(projectId, relPath),
      takenBack: await this.copies.takenBackOf(projectId, relPath),
    }
  }
}
