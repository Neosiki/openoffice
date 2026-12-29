import type { ProjectId } from '@genoffice/project-store'
import type { WorkAi, WorkStop } from '@genoffice/project-store/work-api'
import type { Connection, Live, Where, WorkRuns } from './runs'

export interface Errand {
  projectId: ProjectId
  /** The task its turns belong to */
  id: string
  ai: WorkAi | null
  /** Ends every program it started before it resolves, also when it is aborted */
  run(signal: AbortSignal): Promise<void>
}

export interface ErrandsDeps {
  runs: Pick<WorkRuns, 'occupy' | 'placesTaken'>
  connectionOf(ai: WorkAi | null): Connection | null
  /** Nothing may go on with it */
  isLost(ai: WorkAi | null): boolean
  now(): number
  /** A place is free again */
  look(): void
}

interface Held {
  errand: Errand
  live: Live | null
  begun(isBegun: boolean): void
}

/** What is asked of the connections beside the documents: the closing answers */
export class WorkErrands {
  private readonly held = new Set<Held>()

  constructor(private readonly deps: ErrandsDeps) {}

  /** Resolves when it begins, or with false when it never will */
  add(errand: Errand): Promise<boolean> {
    return new Promise((begun) => {
      this.held.add({ errand, live: null, begun })
      this.begin()
    })
  }

  /** Begins what may begin now, and ends what has lost its connection */
  begin(): void {
    for (const held of [...this.held]) {
      if (held.live) {
        if (this.deps.isLost(held.errand.ai)) held.live.abort.abort()
        continue
      }
      const connection = this.deps.connectionOf(held.errand.ai)
      if (!connection) {
        this.held.delete(held)
        held.begun(false)
        continue
      }
      const isTaken = this.deps.runs
        .placesTaken()
        .some((live) => live.connection.key === connection.key)
      if (connection.single && isTaken) continue
      held.live = this.start(held, connection)
      held.begun(true)
    }
  }

  /**
   * Work is stopped where `where` says. A limit or a lost connection it meets by itself, but
   * nothing goes on with a program that was turned off
   */
  stop(stop: WorkStop, { projectId, key }: Where): void {
    const isMetByItself =
      stop.why === 'limit' || (stop.why === 'connection' && stop.kind !== 'off-in-app')
    if (isMetByItself) return
    for (const held of [...this.held]) {
      const { errand, live } = held
      if (projectId !== undefined && projectId !== errand.projectId) continue
      const own = live?.connection ?? this.deps.connectionOf(errand.ai)
      if (key !== undefined && key !== own?.key) continue
      if (live) live.abort.abort()
      else {
        this.held.delete(held)
        held.begun(false)
      }
    }
  }

  private start(held: Held, connection: Connection): Live {
    const { errand } = held
    const abort = new AbortController()
    const ended = errand
      .run(abort.signal)
      .catch(() => undefined)
      .then(() => {
        this.held.delete(held)
      })
    const live: Live = {
      ...{ projectId: errand.projectId, id: errand.id, connection, abort, ended },
      since: this.deps.now(),
      question: null,
      hasAsked: false,
      isLanding: false,
      wasHalted: false,
    }
    this.deps.runs.occupy(live)
    void ended.then(() => this.deps.look())
    return live
  }
}
