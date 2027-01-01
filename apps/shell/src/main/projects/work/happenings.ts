import { join } from 'node:path'
import type { ProjectId } from '@genoffice/project-store'
import type { WorkNote, WorkStop } from '@genoffice/project-store/work-api'
import type { ProjectGuide } from '../project-guide'
import { alwaysAsks } from './ai'
import type { ClosingJob, ClosingOutcome } from './closing'
import type { WorkConversation } from './conversation'
import type { DriveMarks } from './drive-marks'
import type { WorkEvent } from './events'
import type { WorkQueue } from './queue'
import type { WorkTasks } from './tasks'

/** What follows from the work: lines in the chat it came from, a chat for each document, the closing answer */

export interface HappeningsDeps {
  guide: Pick<ProjectGuide, 'projectRoot'>
  conversation: Pick<WorkConversation, 'note' | 'answer' | 'ofDocument' | 'isThere'>
  marks: Pick<DriveMarks, 'markChat'>
  tasks: Pick<WorkTasks, 'open' | 'close' | 'holdsDrive'>
  queue(): Pick<WorkQueue, 'beside'>
  closing(
    job: ClosingJob,
    report: { read(path: string): Promise<void> },
    signal: AbortSignal,
  ): Promise<ClosingOutcome>
  newId(): string
  log(message: string, error?: unknown): void
}

type Of<K extends WorkEvent['kind']> = Extract<WorkEvent, { kind: K }>

/** The person did it, or closed the app: no line has to tell them */
const isOwnDoing = ({ why }: WorkStop) =>
  why === 'person' || why === 'app-closed' || why === 'ai-off'

export class WorkHappenings {
  /** What follows from the events of a project follows in their order */
  private readonly turns = new Map<ProjectId, Promise<void>>()

  constructor(private readonly deps: HappeningsDeps) {}

  /** Never throws, and nothing waits for it */
  happened(event: WorkEvent): void {
    const { projectId } = event
    const before = this.turns.get(projectId) ?? Promise.resolve()
    const turn = before
      .then(() => this.follow(event))
      .catch((error: unknown) => this.deps.log('[work] what follows from work failed', error))
    this.turns.set(projectId, turn)
    void turn.then(() => {
      if (this.turns.get(projectId) === turn) this.turns.delete(projectId)
    })
  }

  private async follow(event: WorkEvent): Promise<void> {
    const { conversation } = this.deps
    switch (event.kind) {
      case 'started': {
        const { count, changed } = event
        return conversation.note(event, { note: 'started', count, ...(changed && { changed }) })
      }
      case 'made':
        return this.made(event)
      case 'waits': {
        const { id, name } = event
        return conversation.note(event, { note: 'waits', id, name, for: event.for })
      }
      case 'asking': {
        const { id, name, count } = event
        return conversation.note(event, { note: 'asking', id, name, count })
      }
      case 'stopped': {
        const { stop, ids } = event
        if (isOwnDoing(stop)) return
        return conversation.note(event, { note: 'stopped', count: ids.length, stop })
      }
      case 'finished': {
        const count = event.made.length
        const { changed } = event
        if (count > 1) {
          await conversation.note(event, {
            ...{ note: 'all-made', count },
            ...(changed !== undefined && { changed }),
          })
        }
        if (count > 0 && event.answer !== undefined) this.close(event, event.answer)
      }
    }
  }

  private async made(event: Of<'made'>): Promise<void> {
    const { projectId, job, path, said, drive, asHwpx, changed } = event
    const { conversation, guide, log, marks } = this.deps
    const root = guide.projectRoot(projectId)
    const { id } = job
    const note: WorkNote & { path: string } = changed
      ? { note: 'changed', id, path, ...changed }
      : { note: 'made', id, path, ...(asHwpx && { asHwpx }) }
    if (root !== null) {
      try {
        const chat = await conversation.ofDocument(
          { projectId, note },
          {
            format: asHwpx ? 'hwpx' : job.format,
            docPath: join(root, ...path.split('/')),
            asked: job.said,
            said,
          },
        )
        if (drive) await marks.markChat(chat)
      } catch (error) {
        log('[work] a document has no conversation of its own', error)
      }
    }
    await conversation.note(event, note)
  }

  /** Does not hold up the lines behind it */
  private close(event: Of<'finished'>, answer: string): void {
    const { ai, projectId } = event
    // an agent program answers only while the person is there (decisions 0192, 0267)
    if (!ai || alwaysAsks(ai)) return
    const id = this.deps.newId()
    const run = async (signal: AbortSignal) => {
      const { conversation, closing, marks, tasks } = this.deps
      if (!(await conversation.isThere(event))) return
      tasks.open(id, event.drive)
      try {
        const { said, made } = event
        const job: ClosingJob = { ...{ id, projectId, ai, said, answer }, documents: made }
        const outcome = await closing(job, { read: () => Promise.resolve() }, signal)
        if (signal.aborted) return
        if (outcome.kind === 'said') {
          // its text comes from what it read, and stays in the chat
          if (tasks.holdsDrive(id)) await marks.markChat(event)
          await conversation.answer(event, outcome.text)
        } else if (!isOwnDoing(outcome.stop)) {
          await conversation.note(event, { note: 'answer-failed' })
        }
      } catch (error) {
        this.deps.log('[work] the closing answer failed', error)
        if (!signal.aborted) await conversation.note(event, { note: 'answer-failed' })
      } finally {
        tasks.close(id)
      }
    }
    void this.deps
      .queue()
      .beside({ projectId, id, ai, run })
      .then((isBegun) => {
        // the connection is gone, or the person stopped the work while it waited
        if (!isBegun) this.deps.log('[work] no closing answer: its connection cannot be used')
      })
  }
}
