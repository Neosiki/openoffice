import type { ProjectId } from '@genoffice/project-store'
import type { BundleService } from '../bundle/service'
import type { WorkBoard, WorkEntry } from './board'
import { samePath } from './line'
import type { AskedDocument } from './records'

/**
 * Documents nobody had decided about. Having one changed makes it a document the person makes;
 * when that work is taken off before it wrote anything, it is undecided again.
 */

export interface TakenUpDeps {
  board: Pick<WorkBoard, 'entries' | 'edit' | 'save'>
  bundles(): Pick<BundleService, 'takeUp' | 'letGo'>
  log(message: string, error?: unknown): void
}

export class TakenUp {
  constructor(private readonly deps: TakenUpDeps) {}

  /** Before the work begins: the ids of those that were undecided. null when it cannot be kept */
  async start(
    projectId: ProjectId,
    documents: readonly AskedDocument[],
  ): Promise<ReadonlySet<string> | null> {
    const taken = new Set<string>()
    for (const { id, how, base } of documents) {
      if (how !== 'edit' || base === undefined) continue
      const { status, isNew } = await this.deps.bundles().takeUp(projectId, base)
      if (status !== 'ok') return null
      if (isNew) taken.add(id)
    }
    return taken
  }

  /** Those that are not over, as they are before `after` takes some of them off */
  waiting(projectId: ProjectId, isDropped = false): WorkEntry[] {
    return this.deps.board
      .entries()
      .filter(
        ({ projectId: own, job, dropped }) =>
          own === projectId && dropped === isDropped && job.takenUp && job.state.kind !== 'done',
      )
  }

  /** The person took work off: `before` is what `waiting` said until then */
  async takenOff(projectId: ProjectId, before: readonly WorkEntry[]): Promise<void> {
    const { board, bundles } = this.deps
    const left = board.entries().filter((one) => one.projectId === projectId && !one.dropped)
    for (const { job } of before) {
      const base = job.base!
      if (left.some((one) => one.job.id === job.id)) continue
      const other = left.find(
        ({ job: { how, base: own, state } }) =>
          how === 'edit' && own !== undefined && samePath(own, base) && state.kind !== 'done',
      )
      if (other) {
        board.edit(projectId, other.job.id, (one) => ({ ...one, takenUp: true }))
        await board.save(projectId)
      } else await bundles().letGo(projectId, base)
    }
  }

  /** The person brought it back */
  async back(projectId: ProjectId): Promise<void> {
    for (const { job } of this.waiting(projectId, true)) {
      await this.deps.bundles().takeUp(projectId, job.base!)
    }
  }
}
