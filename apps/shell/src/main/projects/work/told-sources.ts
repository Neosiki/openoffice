import { join } from 'node:path'
import type { ProjectId } from '@genoffice/project-store'
import type { SourceChanges } from './source-changes'
import type { Sources } from './sources'
import { failedStop } from './stops'
import type { DocumentJob, RunDocument } from './types'

/**
 * A run that knows its sources: what it is told and reads is kept as it is now, and whether
 * Google Drive content is among it is settled before the first call of a model.
 */

export interface ToldSourcesDeps {
  sources: Pick<Sources, 'begins' | 'read' | 'took'>
  changes: Pick<SourceChanges, 'now'>
  rootOf(projectId: ProjectId): string | null
  /** Text of these files goes to the run; when it rejects, it must not */
  noteGiven(id: string, paths: readonly string[]): Promise<void>
  /** Drive content goes to the run */
  markDrive(id: string): Promise<void>
  log(message: string, error?: unknown): void
}

export function withSources(run: RunDocument, deps: ToldSourcesDeps): RunDocument {
  const { sources, log } = deps

  async function told(job: DocumentJob): Promise<DocumentJob> {
    const { projectId, id, base, from } = job
    const root = deps.rootOf(projectId)
    await sources.begins(job)
    if (root === null || base === undefined) return job
    const { changes, drive } = await deps.changes.now(job)
    const paths = [base, ...from, ...changes.map(({ path }) => path)]
    await deps.noteGiven(
      id,
      paths.map((path) => join(root, ...path.split('/'))),
    )
    if (drive) await deps.markDrive(id)
    await sources.took(job, changes)
    const { sourceChanges: _before, ...rest } = job
    return { ...rest, ...(changes.length > 0 && { sourceChanges: changes }) }
  }

  return async (job, report, signal) => {
    let ready: DocumentJob
    try {
      ready = await told(job)
    } catch (error) {
      log('[work] the sources of a document could not be looked at', error)
      const detail = 'what goes into the document could not be recorded'
      return { kind: 'stopped', stop: failedStop('build', detail) }
    }
    const read = async (path: string): Promise<void> => {
      await report.read(path)
      if (path === job.base) return
      await sources.read(job, path).catch((error: unknown) => {
        log('[work] nobody will hear of changes of a file that was read', error)
      })
    }
    return run(ready, { ...report, read }, signal)
  }
}
