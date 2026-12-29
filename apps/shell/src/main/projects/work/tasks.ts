import type { WorkBoard } from './board'

/**
 * Which runs without a window hold Drive content: documents by their record, everything else
 * (a closing answer, a draft of the instructions) as long as the app runs.
 */
export class WorkTasks {
  private readonly others = new Map<string, boolean>()

  constructor(private readonly board: WorkBoard) {}

  /** A task that is no document */
  open(taskId: string, holdsDrive: boolean): void {
    this.others.set(taskId, holdsDrive || this.others.get(taskId) === true)
  }

  close(taskId: string): void {
    this.others.delete(taskId)
  }

  /** Nobody can say what a task holds that is not known here, so it counts as Drive content */
  holdsDrive(taskId: string): boolean {
    const own = this.others.get(taskId)
    if (own !== undefined) return own
    const entry = this.entryOf(taskId)
    return !entry || this.board.holdsDrive(entry)
  }

  /** Rejects when it could not be kept: the task must not get the content then */
  async markDrive(taskId: string): Promise<void> {
    const entry = this.others.has(taskId) ? undefined : this.entryOf(taskId)
    if (!entry) return void this.others.set(taskId, true)
    if (this.board.holdsDrive(entry)) return
    if (!(await this.board.markDrive(entry.projectId, taskId))) {
      throw new Error('the record of the document could not be written')
    }
  }

  private entryOf(taskId: string) {
    return this.board.entries().find(({ job }) => job.id === taskId)
  }
}
