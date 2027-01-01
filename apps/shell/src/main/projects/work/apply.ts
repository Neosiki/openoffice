import type { ProjectId } from '@genoffice/project-store'
import type { Change } from '../bundle/revise/types'
import type { Landed, Revisions } from '../bundle/revisions'
import { GONE_LOOK_MS } from './gone'
import { failedStop } from './stops'
import type { ApplyChanges, DocumentJob } from './types'

/** Puts the changes a run gathered into the document they are for, through the bundle's landing */

export interface ApplyDeps {
  revisions(): Pick<Revisions, 'land'>
  /** The bytes the changes belong to; null when they are not kept any more */
  baseOf(job: DocumentJob): Promise<Uint8Array | null>
  /** Where the document is by now; null when the work was taken off */
  pathNow(job: DocumentJob): string | null
  /** Calls back once */
  after(ms: number, call: () => void): unknown
  /** The document is about to get text that Google Drive content went into */
  markDrive(projectId: ProjectId, path: string): Promise<void>
  /** Drive content went into this work */
  holdsDrive(job: DocumentJob): boolean
  /** The document has its changes, or needs none. What it does must not fail the document */
  landed(job: DocumentJob, path: string, isWritten: boolean): Promise<void>
}

export function changesIn(draft: unknown): Change[] {
  const changes = (draft as { changes?: unknown } | null | undefined)?.changes
  return Array.isArray(changes) ? (changes as Change[]) : []
}

const isGone = (landed: Landed) => landed.status === 'stop' && landed.stop.why === 'gone'

export function createApply(deps: ApplyDeps): ApplyChanges {
  /** Asks at the path of now, and again when the document got another one meanwhile */
  async function follow(
    job: DocumentJob,
    land: (path: string) => Promise<Landed>,
  ): Promise<Landed> {
    for (let path = job.base!; ;) {
      const landed = await land(path)
      if (!isGone(landed)) return landed
      let now = deps.pathNow(job)
      if (now === path) {
        // the app tells of a rename after the file has moved
        await new Promise<void>((resolve) => deps.after(GONE_LOOK_MS, resolve))
        now = deps.pathNow(job)
      }
      if (now === null || now === path) return landed
      path = now
    }
  }

  return async (job) => {
    const { projectId, id, base: path, summary = '' } = job
    if (path === undefined) return { status: 'stop', stop: { why: 'gone' } }
    const changes = changesIn(job.draft)
    if (changes.length === 0) {
      await deps.landed(job, path, false)
      return { status: 'done', path, made: 0, left: 0 }
    }
    const base = await deps.baseOf(job)
    const landed = await follow(job, (at) =>
      deps.revisions().land({
        ...{ projectId, path: at, workId: id, changes, summary },
        // without them only what was put in before can be told
        base: base ?? new Uint8Array(),
        ...(deps.holdsDrive(job) && { beforeWrite: () => deps.markDrive(projectId, at) }),
      }),
    )
    if (landed.status === 'wait') return landed
    if (landed.status === 'stop') {
      const isLost = base === null && landed.stop.why === 'cannot'
      return isLost
        ? { status: 'stop', stop: failedStop('build', 'what the changes belong to is not kept') }
        : landed
    }
    const { made, left, reopen } = landed
    const at = deps.pathNow(job) ?? landed.path
    await deps.landed(job, at, made > 0)
    return { status: 'done', path: at, made, left, ...(reopen && { reopen }) }
  }
}
